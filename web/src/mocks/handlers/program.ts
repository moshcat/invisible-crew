// Mock handlers for programs (docs/api.md, "Programs"):
//
// - `POST /programs`                Organizer, multipart upload, 201 draft revision 1
// - `POST /programs/{slug}/draft`   Organizer, free-text correction, 200 next revision
// - `POST /programs/{slug}/confirm` Organizer, confirms the shown revision
//
// The contract has no endpoint that reads a draft back; the client keeps the
// draft returned by upload and correction. A draft gets an unpublished
// timeline under `/events/{slug}` (public endpoints answer `not_found`);
// confirm publishes it.
//
// The agent is a stand-in. An upload always "reads" the crew's sample draft
// (`MockProgramAgent`), and fails with `parse_failed` when every file is
// empty. A correction is understood when it names a session title and one
// time range such as "10:00–11:00"; any other text fails with
// `parse_failed` (`stage: "correction"`), and the draft is left unchanged.

import { http, type AnyHandler } from 'msw'
import type {
  DraftWarning,
  FieldError,
  Locale,
  Program,
  ProgramConfirmResponse,
  ProgramFileType,
  ProgramSession,
} from '../../lib/api/contractTypes.ts'
import { addMockEvent, crewNowMs, type MockCrewState, type MockProgramAgent } from '../state.ts'
import { timezoneLabel } from '../templates.ts'
import { formatIso, isTimeZone, localDate, timezoneOffset } from '../time.ts'
import { normalizeQuestion } from './events.ts'
import {
  checkKind,
  checkOrganizer,
  checkSlug,
  checkText,
  crewState,
  errorResponse,
  jsonResponse,
  readJsonObject,
  requestLocale,
  route,
  slugInUse,
  unknownFields,
  validationFailed,
  type MockCrewBinding,
} from './shared.ts'

type SlugParams = { slug: string }

const ACCEPTED_TYPES: readonly ProgramFileType[] = [
  'image/jpeg',
  'image/png',
  'application/pdf',
  'text/plain',
  'text/markdown',
]

/** Used when the browser sends no type, as it often does for `.md` files. */
const TYPE_BY_EXTENSION: Record<string, ProgramFileType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
}

const MAX_FILES = 5
const MAX_FILE_BYTES = 10 * 1024 * 1024
const MAX_TOTAL_BYTES = 25 * 1024 * 1024
const UPLOAD_FIELDS = ['slug', 'title', 'timezone'] as const

/** One time range, e.g. `10:00–11:00`, `10.00 - 11.00` or `10:00 sampai 11:00`. */
const TIME_RANGE =
  /(?<!\d)(\d{1,2})[.:](\d{2})\s*(?:[-–—]|s\.?\s?d\.?|sampai|hingga|to|until)\s*(\d{1,2})[.:](\d{2})(?!\d)/i

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function programNotFound(locale: Locale): Response {
  return errorResponse(404, 'not_found', locale, { resource: 'program' })
}

/** MIME type of an upload part, falling back to the file extension when the type is missing. */
function partType(file: File): string {
  const type = file.type.split(';')[0].trim().toLowerCase()
  if (type !== '' && type !== 'application/octet-stream') return type
  const extension = file.name.includes('.') ? (file.name.split('.').pop() ?? '').toLowerCase() : ''
  return Object.hasOwn(TYPE_BY_EXTENSION, extension) ? TYPE_BY_EXTENSION[extension] : type
}

function byStart(a: ProgramSession, b: ProgramSession): number {
  return Date.parse(a.start) - Date.parse(b.start)
}

function allSessions(program: Program): ProgramSession[] {
  return program.phases.flatMap((phase) => phase.sessions)
}

/** Draft revision 1 as the agent reads it from `fileCount` files. */
function draftFromAgent(
  state: MockCrewState,
  agent: MockProgramAgent,
  input: { slug: string; title?: string; timezone?: string },
  fileCount: number,
): Program {
  const warnings: DraftWarning[] = agent.warnings.map((w) => ({ ...w }))
  if (fileCount > 1) warnings.push(...agent.mergeWarnings.map((w) => ({ ...w })))
  // Session times are read in the crew timezone when the upload names none.
  if (input.timezone === undefined) warnings.push({ code: 'timezone_defaulted', path: 'phases[*].sessions[*]' })
  return {
    slug: input.slug,
    title: input.title ?? agent.title,
    timezone: input.timezone ?? state.timezone,
    status: 'draft',
    revision: 1,
    phases: structuredClone(agent.phases),
    warnings,
  }
}

/**
 * Applies a correction that names a session and one time range. Returns the
 * next revision, or `null` when the text is not understood or the result
 * would not validate (end before start, overlapping sessions).
 */
export function applyCorrection(program: Program, correction: string): Program | null {
  const range = TIME_RANGE.exec(correction)
  if (range === null) return null
  const [startHour, startMinute, endHour, endMinute] = range.slice(1, 5).map(Number)
  if (startHour > 23 || endHour > 23 || startMinute > 59 || endMinute > 59) return null

  // The longest session title that appears as whole words in the correction.
  const text = normalizeQuestion(correction)
  let target: { phase: number; session: number; length: number } | null = null
  for (const [p, phase] of program.phases.entries()) {
    for (const [s, session] of phase.sessions.entries()) {
      const title = normalizeQuestion(session.title)
      if (title.trim() === '' || !text.includes(title)) continue
      if (target === null || title.length > target.length) target = { phase: p, session: s, length: title.length }
    }
  }
  if (target === null) return null
  const { phase: phaseIndex, session: sessionIndex } = target

  const next = structuredClone(program)
  const phase = next.phases[phaseIndex]
  const session = phase.sessions[sessionIndex]
  const date = localDate(session.start)
  const offset = session.start.slice(19)
  const pad = (n: number) => String(n).padStart(2, '0')
  const start = `${date}T${pad(startHour)}:${pad(startMinute)}:00${offset}`
  const end = `${date}T${pad(endHour)}:${pad(endMinute)}:00${offset}`
  const minutes = (Date.parse(end) - Date.parse(start)) / 60_000
  if (minutes <= 0) return null

  session.start = start
  session.end = end
  session.min_minutes = Math.min(session.min_minutes, minutes)
  phase.sessions.sort(byStart)
  for (let i = 1; i < phase.sessions.length; i += 1) {
    if (Date.parse(phase.sessions[i].start) < Date.parse(phase.sessions[i - 1].end)) return null
  }
  next.revision = program.revision + 1
  return next
}

/**
 * Keeps `/events/{slug}` in step with a program: today's sessions on the
 * crew's mock clock, the next session date, and `published` for a confirmed program.
 */
function syncProgramEvent(state: MockCrewState, program: Program): void {
  const sessions = allSessions(program)
  const nowMs = crewNowMs(state)
  const offset = sessions[0]?.start.slice(19) ?? timezoneOffset(program.timezone, new Date(nowMs).toISOString().slice(0, 10))
  const today = localDate(formatIso(nowMs, offset))
  const todays = sessions.filter((s) => localDate(s.start) === today).sort(byStart).map((s) => ({ ...s }))
  const nextDate = sessions.map((s) => localDate(s.start)).filter((d) => d > today).sort()[0] ?? null
  const published = program.status === 'confirmed'

  const event = state.events.get(program.slug)
  if (event === undefined) {
    const phase = program.phases.find((p) => p.start_date <= today && today <= p.end_date && p.sessions.length > 0)
    const subject = phase?.title ?? program.title
    addMockEvent(state, {
      slug: program.slug,
      title: program.title,
      timezone: program.timezone,
      utcOffset: offset,
      timezoneLabel: timezoneLabel(program.timezone, offset),
      noticeSubject: { id: subject, en: subject },
      published,
      sessions: todays,
      nextDate,
      sessionReminderLeadMinutes:
        state.defaultReminders.find((r) => r.template === 'reminder_session_start')?.before_minutes ?? null,
    })
    return
  }

  event.title = program.title
  event.sessions = todays
  event.nextDate = nextDate
  event.published = published
  event.pendingDelay = null
  event.timelineVersion += 1
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export function programHandlers(binding: MockCrewBinding): AnyHandler[] {
  return [
    http.post(route(binding, '/programs'), async ({ request }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkOrganizer(request, locale) ?? checkKind(state, 'program', locale)
      if (denied !== null) return denied

      let form: FormData
      try {
        form = await request.formData()
      } catch {
        return validationFailed([{ path: 'body', code: 'invalid' }], locale)
      }

      const fields: FieldError[] = []
      const files: File[] = []
      const values: Partial<Record<(typeof UPLOAD_FIELDS)[number], string>> = {}
      for (const [name, value] of form.entries()) {
        if (name === 'file') {
          if (typeof value === 'string') fields.push({ path: 'file', code: 'invalid' })
          else files.push(value)
        } else if (!(UPLOAD_FIELDS as readonly string[]).includes(name)) {
          fields.push({ path: name, code: 'unknown_field' })
        } else if (typeof value !== 'string') {
          fields.push({ path: name, code: 'invalid' })
        } else {
          const key = name as (typeof UPLOAD_FIELDS)[number]
          values[key] ??= value
        }
      }
      const slugError = checkSlug(values.slug, 'slug')
      if (slugError !== null) fields.push(slugError)
      const titleError = values.title === undefined ? null : checkText(values, 'title', 1, Infinity)
      if (titleError !== null) fields.push(titleError)
      if (values.timezone !== undefined && !isTimeZone(values.timezone)) fields.push({ path: 'timezone', code: 'invalid' })
      if (fields.length > 0) return validationFailed(fields, locale)

      if (files.length === 0) return errorResponse(422, 'file_required', locale)
      if (files.length > MAX_FILES) return errorResponse(422, 'too_many_files', locale, { max: MAX_FILES })
      const unsupported = files.findIndex((file) => !(ACCEPTED_TYPES as readonly string[]).includes(partType(file)))
      if (unsupported !== -1) {
        return errorResponse(415, 'file_type_unsupported', locale, {
          part_index: unsupported,
          accepted: [...ACCEPTED_TYPES],
        })
      }
      const tooLarge = files.findIndex((file) => file.size > MAX_FILE_BYTES)
      if (tooLarge !== -1) {
        return errorResponse(413, 'file_too_large', locale, { part_index: tooLarge, max_bytes: MAX_FILE_BYTES })
      }
      if (files.reduce((total, file) => total + file.size, 0) > MAX_TOTAL_BYTES) {
        return errorResponse(413, 'file_too_large', locale, { max_bytes: MAX_TOTAL_BYTES })
      }

      const slug = values.slug as string
      if (slugInUse(state, slug)) return errorResponse(409, 'slug_taken', locale, { slug })
      const agent = state.programAgent
      if (agent === null) return errorResponse(503, 'agent_unavailable', locale)
      if (files.every((file) => file.size === 0)) return errorResponse(422, 'parse_failed', locale, { stage: 'plan' })

      const program = draftFromAgent(state, agent, { slug, title: values.title, timezone: values.timezone }, files.length)
      state.programs.set(slug, program)
      syncProgramEvent(state, program)
      return jsonResponse(program, locale, { status: 201 })
    }),

    http.post<SlugParams>(route(binding, '/programs/:slug/draft'), async ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkOrganizer(request, locale) ?? checkKind(state, 'program', locale)
      if (denied !== null) return denied

      const body = await readJsonObject(request, locale)
      if (body instanceof Response) return body
      const fields = unknownFields(body, ['correction'])
      const correctionError = checkText(body, 'correction', 1, 2000)
      if (correctionError !== null) fields.push(correctionError)
      if (fields.length > 0) return validationFailed(fields, locale)

      const program = state.programs.get(params.slug)
      if (program === undefined) return programNotFound(locale)
      if (program.status === 'confirmed') return errorResponse(409, 'program_already_confirmed', locale)
      if (state.programAgent === null) return errorResponse(503, 'agent_unavailable', locale)

      const next = applyCorrection(program, body.correction as string)
      if (next === null) return errorResponse(422, 'parse_failed', locale, { stage: 'correction' })
      state.programs.set(next.slug, next)
      syncProgramEvent(state, next)
      return jsonResponse(next, locale)
    }),

    http.post<SlugParams>(route(binding, '/programs/:slug/confirm'), async ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkOrganizer(request, locale) ?? checkKind(state, 'program', locale)
      if (denied !== null) return denied

      const body = await readJsonObject(request, locale)
      if (body instanceof Response) return body
      const fields = unknownFields(body, ['revision'])
      const revision = body.revision
      if (revision === undefined) fields.push({ path: 'revision', code: 'required' })
      else if (typeof revision !== 'number' || !Number.isInteger(revision)) fields.push({ path: 'revision', code: 'invalid' })
      else if (revision < 1) fields.push({ path: 'revision', code: 'out_of_range' })
      if (fields.length > 0) return validationFailed(fields, locale)

      const program = state.programs.get(params.slug)
      if (program === undefined) return programNotFound(locale)
      if (program.status === 'confirmed') return errorResponse(409, 'program_already_confirmed', locale)
      if (revision !== program.revision) {
        return errorResponse(409, 'revision_mismatch', locale, { current_revision: program.revision })
      }

      program.status = 'confirmed'
      syncProgramEvent(state, program)
      // The public timeline goes live once the program is confirmed.
      const event = state.events.get(program.slug)
      if (event !== undefined) event.published = true

      const response: ProgramConfirmResponse = {
        slug: program.slug,
        status: 'confirmed',
        revision: program.revision,
        reminders_scheduled: allSessions(program).length * state.defaultReminders.length,
      }
      return jsonResponse(response, locale)
    }),
  ]
}
