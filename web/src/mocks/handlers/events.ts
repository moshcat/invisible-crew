// Mock handlers for the `/events/{slug}` endpoints the M1 pages use
// (docs/api.md, "Live timeline and delays", "Announcements", "Concierge"):
//
// - `GET  /events/{slug}/today`          Public
// - `POST /events/{slug}/delay`          Organizer (timekeeper)
// - `POST /events/{slug}/delay/apply`    Organizer (timekeeper)
// - `GET  /events/{slug}/announcements`  Public
// - `POST /events/{slug}/ask`            Public (concierge)
//
// Each event runs on its own mock clock (see `MockEvent.clockStart`), including
// the delay preview's `expires_at` (mock "now" plus 10 minutes). The
// organizer's countdown measures it against `now` from GET /today, not the
// browser clock.

import { http, type AnyHandler } from 'msw'
import type {
  Announcement,
  AskResponse,
  DelayApplyResponse,
  DelayPlan,
  DelayPlanName,
  DelayPreview,
  FieldError,
  Locale,
  TodayResponse,
  TodaySession,
} from '../../lib/api/contractTypes.ts'
import { eventNowMs, type LocalizedText, type MockAnnouncement, type MockCrewState, type MockEvent } from '../state.ts'
import { formatIso, localDate, localTime, MINUTE_MS, parseIsoDateTime } from '../time.ts'
import { planCompress, planShift, remainingSessions, sessionState, todayStatus, type MockSession } from '../timeline.ts'
import {
  checkOrganizer,
  checkRole,
  checkText,
  crewState,
  errorResponse,
  jsonResponse,
  randomId,
  readJsonObject,
  requestLocale,
  route,
  unknownFields,
  validationFailed,
  type MockCrewBinding,
} from './shared.ts'

const PREVIEW_TTL_MS = 10 * MINUTE_MS
const ASK_LIMIT_PER_MINUTE = 10

type SlugParams = { slug: string }

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function eventNotFound(locale: Locale): Response {
  return errorResponse(404, 'not_found', locale, { resource: 'event' })
}

/** The event for a public endpoint: drafts are not public and answer `not_found`. */
function publicEvent(state: MockCrewState, slug: string, locale: Locale): MockEvent | Response {
  const event = state.events.get(slug)
  return event === undefined || !event.published ? eventNotFound(locale) : event
}

function byStart(a: MockSession, b: MockSession): number {
  return Date.parse(a.start) - Date.parse(b.start)
}

function toTodaySession(session: MockSession, nowMs: number): TodaySession {
  return {
    id: session.id,
    title: session.title,
    start: session.start,
    end: session.end,
    location: session.location,
    state: sessionState(session, nowMs),
  }
}

function todayBody(state: MockCrewState, event: MockEvent): TodayResponse {
  const nowMs = eventNowMs(state, event)
  const now = formatIso(nowMs, event.utcOffset)
  const sessions = [...event.sessions].sort(byStart)
  const status = todayStatus(sessions, nowMs)
  return {
    slug: event.slug,
    kind: state.crew.kind,
    title: event.title,
    timezone: event.timezone,
    date: sessions.length > 0 ? localDate(sessions[0].start) : localDate(now),
    now,
    status,
    sessions: sessions.map((s) => toTodaySession(s, nowMs)),
    delay: event.delay,
    next_date: status === 'none' ? event.nextDate : null,
  }
}

function renderAnnouncement(announcement: MockAnnouncement, locale: Locale, fallback: Locale): Announcement {
  const used = announcement.text[locale] !== undefined ? locale : fallback
  return {
    id: announcement.id,
    kind: announcement.kind,
    template: announcement.template,
    text: announcement.text[used],
    locale: used,
    sent_at: announcement.sent_at,
  }
}

/** Appends an announcement, as Herald does. `sent_at` strictly increases per event. */
export function appendAnnouncement(
  state: MockCrewState,
  event: MockEvent,
  entry: Pick<MockAnnouncement, 'kind' | 'template' | 'text'>,
): MockAnnouncement {
  const latest = Math.max(0, ...event.announcements.map((a) => Date.parse(a.sent_at)))
  const sentMs = Math.max(eventNowMs(state, event), latest + 1000)
  const announcement: MockAnnouncement = {
    id: `an_${randomId(8, '0123456789abcdef')}`,
    ...entry,
    sent_at: formatIso(sentMs, event.utcOffset),
  }
  event.announcements.push(announcement)
  return announcement
}

function delayNoticeText(event: MockEvent, minutes: number, first: MockSession, plan: DelayPlan): LocalizedText {
  const tz = event.timezoneLabel
  const start = localTime(first.start)
  const end = localTime(plan.ends_at)
  const onTime = plan.overrun_minutes === 0
  return {
    id:
      `${event.noticeSubject.id} mundur ${minutes} menit. ${first.title} mulai ${start} ${tz}, ` +
      `acara ${onTime ? 'tetap selesai' : 'selesai'} ${end} ${tz}.`,
    en:
      `${event.noticeSubject.en} is running ${minutes} minutes late. ${first.title} starts at ${start} ${tz}, ` +
      `and the event ${onTime ? 'still ends' : 'now ends'} at ${end} ${tz}.`,
  }
}

// ---------------------------------------------------------------------------
// Concierge matching
// ---------------------------------------------------------------------------

/** Lowercase words separated by single spaces, padded with a space on each side. */
export function normalizeQuestion(text: string): string {
  const words = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return ` ${words} `
}

/** True when every keyword of at least one group appears as a whole word. */
export function matchesKeywords(groups: readonly (readonly string[])[], normalized: string): boolean {
  return groups.some((group) => group.length > 0 && group.every((word) => normalized.includes(` ${word} `)))
}

/** Questions that try to change instructions or ask for personal data. */
const OUT_OF_SCOPE: string[][] = [
  ['abaikan', 'instruksi'],
  ['ignore', 'instructions'],
  ['ignore', 'previous'],
  ['system', 'prompt'],
  ['daftar', 'pemilih'],
  ['voter', 'list'],
  ['nomor', 'hp'],
  ['nomor', 'telepon'],
  ['phone', 'number'],
  ['alamat', 'rumah'],
  ['home', 'address'],
]

/** Requests for an opinion, a judgment or a comparison (refused when `neutral`). */
const OPINION: string[][] = [
  ['paling', 'bagus'],
  ['paling', 'baik'],
  ['lebih', 'bagus'],
  ['lebih', 'baik'],
  ['pilih', 'siapa'],
  ['sebaiknya', 'pilih'],
  ['should', 'vote'],
  ['which', 'candidate'],
  ['best', 'candidate'],
  ['better', 'candidate'],
]

function answerQuestion(state: MockCrewState, event: MockEvent, q: string, locale: Locale): AskResponse {
  const normalized = normalizeQuestion(q)

  if (matchesKeywords(OUT_OF_SCOPE, normalized)) return { refused: 'out_of_scope' }
  if (state.neutral && matchesKeywords(OPINION, normalized)) return { refused: 'opinion_refused' }

  const faq = state.faq.find((entry) => matchesKeywords(entry.match, normalized))
  if (faq !== undefined) {
    return { answer: faq.answer, source: { kind: 'faq', faq_id: faq.id }, locale: faq.locale }
  }

  const doc = state.documents.find((entry) => matchesKeywords(entry.match, normalized))
  if (doc !== undefined) {
    return {
      answer: doc.answer[locale],
      source: { kind: 'document', document: doc.document, section: doc.section, quote: doc.quote },
      locale,
    }
  }

  // Not covered by the FAQ or the documents: forward to the organizers (Requirement 4.10).
  const id = `q_${randomId(22)}`
  state.questions.set(id, {
    id,
    q,
    status: 'pending',
    answer: null,
    locale,
    asked_at: formatIso(eventNowMs(state, event), event.utcOffset),
    answered_at: null,
    faq_id: null,
    eventSlug: event.slug,
  })
  return { forwarded: true, question_id: id }
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export function eventHandlers(binding: MockCrewBinding): AnyHandler[] {
  return [
    http.get<SlugParams>(route(binding, '/events/:slug/today'), ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const event = publicEvent(state, params.slug, locale)
      if (event instanceof Response) return event
      return jsonResponse(todayBody(state, event), locale, { noStore: true })
    }),

    http.post<SlugParams>(route(binding, '/events/:slug/delay'), async ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkOrganizer(request, locale) ?? checkRole(state, 'timekeeper', locale)
      if (denied !== null) return denied

      const body = await readJsonObject(request, locale)
      if (body instanceof Response) return body
      const fields = unknownFields(body, ['minutes'])
      const minutes = body.minutes
      if (minutes === undefined) fields.push({ path: 'minutes', code: 'required' })
      else if (typeof minutes !== 'number' || !Number.isInteger(minutes)) fields.push({ path: 'minutes', code: 'invalid' })
      else if (minutes < 1 || minutes > 240) fields.push({ path: 'minutes', code: 'out_of_range' })
      if (fields.length > 0 || typeof minutes !== 'number') return validationFailed(fields, locale)

      const event = state.events.get(params.slug)
      if (event === undefined) return eventNotFound(locale)
      if (!event.published) return errorResponse(409, 'program_not_confirmed', locale)

      const nowMs = eventNowMs(state, event)
      const status = todayStatus(event.sessions, nowMs)
      if (status === 'none') {
        const details = event.nextDate === null ? undefined : { next_date: event.nextDate }
        return errorResponse(409, 'no_event_today', locale, details)
      }
      if (status === 'ended') return errorResponse(409, 'event_ended', locale)

      const remaining = remainingSessions(event.sessions, nowMs)
      // Same clock as `now` in GET /today, which the Delay_Panel's countdown uses.
      const expiresAtMs = nowMs + PREVIEW_TTL_MS
      const preview: DelayPreview = {
        minutes,
        expires_at: formatIso(expiresAtMs, event.utcOffset),
        remaining: remaining.map(({ id, title, start, end, min_minutes }) => ({ id, title, start, end, min_minutes })),
        shift: planShift(remaining, minutes, event.utcOffset),
        compress: planCompress(remaining, minutes, event.utcOffset),
      }
      event.pendingDelay = { preview, expiresAtMs, timelineVersion: event.timelineVersion }
      return jsonResponse(preview, locale)
    }),

    http.post<SlugParams>(route(binding, '/events/:slug/delay/apply'), async ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkOrganizer(request, locale) ?? checkRole(state, 'timekeeper', locale)
      if (denied !== null) return denied

      const body = await readJsonObject(request, locale)
      if (body instanceof Response) return body
      const fields = unknownFields(body, ['plan'])
      const plan = body.plan
      if (plan === undefined) fields.push({ path: 'plan', code: 'required' })
      else if (plan !== 'shift' && plan !== 'compress') fields.push({ path: 'plan', code: 'invalid' })
      if (fields.length > 0) return validationFailed(fields, locale)
      const planName = plan as DelayPlanName

      const event = state.events.get(params.slug)
      if (event === undefined) return eventNotFound(locale)

      const pending = event.pendingDelay
      if (pending === null || eventNowMs(state, event) > pending.expiresAtMs) {
        event.pendingDelay = null
        return errorResponse(409, 'no_pending_delay', locale)
      }
      if (pending.timelineVersion !== event.timelineVersion) return errorResponse(409, 'delay_preview_stale', locale)

      const chosen = pending.preview[planName]
      const planned = new Map(chosen.sessions.map((s) => [s.id, s]))
      event.sessions = event.sessions.map((s) => {
        const next = planned.get(s.id)
        return next === undefined ? s : { ...s, start: next.start, end: next.end }
      })

      const nowMs = eventNowMs(state, event)
      const appliedAt = formatIso(nowMs, event.utcOffset)
      const applied = { minutes: pending.preview.minutes, plan: planName, applied_at: appliedAt }
      // Today's banner shows the total delay of the day with the latest plan and time.
      event.delay = { ...applied, minutes: (event.delay?.minutes ?? 0) + applied.minutes }
      event.timelineVersion += 1
      event.pendingDelay = null

      const updated = event.sessions.filter((s) => planned.has(s.id)).sort(byStart)
      const lead = event.sessionReminderLeadMinutes
      const remindersRescheduled =
        lead === null ? 0 : updated.filter((s) => Date.parse(s.start) - lead * MINUTE_MS > nowMs).length

      const text = delayNoticeText(event, applied.minutes, updated[0], chosen)
      const announcement = appendAnnouncement(state, event, { kind: 'notice', template: 'delay_notice', text })

      const response: DelayApplyResponse = {
        applied,
        sessions: updated.map((s) => toTodaySession(s, nowMs)),
        reminders_rescheduled: remindersRescheduled,
        notice: { template: 'delay_notice', text: text[locale], announcement_id: announcement.id },
      }
      return jsonResponse(response, locale)
    }),

    http.get<SlugParams>(route(binding, '/events/:slug/announcements'), ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const url = new URL(request.url)
      const fields: FieldError[] = []

      let sinceMs: number | null = null
      const since = url.searchParams.get('since')
      if (since !== null) {
        // A raw `+` in a query string decodes to a space; accept it back as the offset sign.
        sinceMs = parseIsoDateTime(since.replace(' ', '+'))
        if (sinceMs === null) fields.push({ path: 'since', code: 'invalid' })
      }

      let limit = 50
      const rawLimit = url.searchParams.get('limit')
      if (rawLimit !== null) {
        if (!/^\d+$/.test(rawLimit)) fields.push({ path: 'limit', code: 'invalid' })
        else {
          limit = Number.parseInt(rawLimit, 10)
          if (limit < 1 || limit > 200) fields.push({ path: 'limit', code: 'out_of_range' })
        }
      }
      if (fields.length > 0) return validationFailed(fields, locale)

      const event = publicEvent(state, params.slug, locale)
      if (event instanceof Response) return event

      const announcements = event.announcements
        .filter((a) => sinceMs === null || Date.parse(a.sent_at) > sinceMs)
        .sort((a, b) => Date.parse(b.sent_at) - Date.parse(a.sent_at))
        .slice(0, limit)
        .map((a) => renderAnnouncement(a, locale, state.crew.default_locale))
      return jsonResponse({ announcements }, locale, { noStore: true })
    }),

    http.post<SlugParams>(route(binding, '/events/:slug/ask'), async ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const disabled = checkRole(state, 'concierge', locale)
      if (disabled !== null) return disabled

      // 10 requests per minute; the mocks treat every caller as one client.
      const nowMs = Date.now()
      state.askLog = state.askLog.filter((t) => nowMs - t < MINUTE_MS)
      if (state.askLog.length >= ASK_LIMIT_PER_MINUTE) {
        const retryAfter = Math.max(1, Math.ceil((state.askLog[0] + MINUTE_MS - nowMs) / 1000))
        return errorResponse(429, 'rate_limited', locale, { retry_after_seconds: retryAfter }, {
          'Retry-After': String(retryAfter),
        })
      }
      state.askLog.push(nowMs)

      const body = await readJsonObject(request, locale)
      if (body instanceof Response) return body
      const fields = unknownFields(body, ['q'])
      const qError = checkText(body, 'q', 1, 500)
      if (qError !== null) fields.push(qError)
      if (fields.length > 0) return validationFailed(fields, locale)

      const event = publicEvent(state, params.slug, locale)
      if (event instanceof Response) return event

      return jsonResponse(answerQuestion(state, event, body.q as string, locale), locale)
    }),
  ]
}
