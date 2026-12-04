// Mock handlers for series and roster (docs/api.md, "Series", "Roster"):
//
// - `POST /series`                    Organizer, preview (200) or confirm (201)
// - `GET  /series/{slug}`             Public
// - `POST /series/{slug}/exceptions`  Organizer, preview (200) or confirm (201)
// - `GET  /series/{slug}/roster`      Public (roster)
// - `POST /series/{slug}/roster`      Organizer (roster)
// - `POST /series/{slug}/roster/swap` Organizer (roster)
//
// A preview never changes state. A confirmed series gets a live timeline
// under `/events/{slug}`. A confirmed exception updates the occurrences,
// today's timeline, the roster from today on, and appends its notice to the
// announcements. "Today" and "future" follow the crew's mock clock; an
// occurrence dated today still counts as future, as in the contract examples.

import { http, type AnyHandler } from 'msw'
import type {
  CreateSeriesConfirmedResponse,
  CreateSeriesPreviewResponse,
  FieldError,
  Locale,
  Occurrence,
  Recurrence,
  RecurrenceFreq,
  ReminderSpec,
  RenderedReminder,
  ResolvedAgendaItem,
  RosterAssignment,
  RosterMember,
  RosterResponse,
  RosterSwapResponse,
  Series,
  SeriesException,
  SeriesExceptionResponse,
  Weekday,
} from '../../lib/api/contractTypes.ts'
import {
  buildOccurrences,
  expandRecurrence,
  MAX_OCCURRENCES,
  occurrenceAt,
  occurrenceSessions,
  regularOccurrence,
  type SeriesSchedule,
} from '../recurrence.ts'
import { isBalanced, rosterCounts, rotateAssignments } from '../roster.ts'
import { addMockEvent, crewNowMs, type LocalizedText, type MockCrewState } from '../state.ts'
import {
  isSeriesReminderTemplate,
  renderMovedNotice,
  renderSeriesReminder,
  renderSkippedNotice,
  timezoneLabel,
  type OccurrenceText,
} from '../templates.ts'
import {
  addDays,
  daysBetween,
  formatIso,
  isIsoDate,
  isTimeZone,
  localDate,
  MINUTE_MS,
  parseIsoDateTime,
  timezoneOffset,
} from '../time.ts'
import { appendAnnouncement } from './events.ts'
import {
  checkKind,
  checkOrganizer,
  checkRole,
  checkSlug,
  checkText,
  crewState,
  errorResponse,
  isPlainObject,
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

const FREQS: readonly RecurrenceFreq[] = ['daily', 'weekly', 'monthly']
const WEEKDAYS: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const WALL_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const DEFAULT_WINDOW_DAYS = 90
const MAX_WINDOW_DAYS = 366
const PREVIEW_OCCURRENCES = 10
const MAX_AGENDA_MINUTES = 1440
const MAX_MEMBERS = 100
const MAX_UNAVAILABLE = 366

// ---------------------------------------------------------------------------
// Small validation helpers
// ---------------------------------------------------------------------------

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

/** Prefixes the path of a field error, e.g. `title` to `agenda[0].title`. */
function at(prefix: string, error: FieldError | null): FieldError | null {
  return error === null ? null : { path: `${prefix}.${error.path}`, code: error.code }
}

function nestedUnknown(prefix: string, value: Record<string, unknown>, allowed: readonly string[]): FieldError[] {
  return unknownFields(value, allowed).map((e) => ({ path: `${prefix}.${e.path}`, code: e.code }))
}

/** Integer field: `required`, `invalid` or `out_of_range` for values outside `min`..`max`. */
function checkInteger(value: unknown, path: string, min: number, max: number = Infinity): FieldError | null {
  if (value === undefined) return { path, code: 'required' }
  if (!isInteger(value)) return { path, code: 'invalid' }
  return value < min || value > max ? { path, code: 'out_of_range' } : null
}

function checkBoolean(value: unknown, path: string): FieldError | null {
  if (value === undefined) return { path, code: 'required' }
  return typeof value === 'boolean' ? null : { path, code: 'invalid' }
}

function checkDate(value: unknown, path: string): FieldError | null {
  if (value === undefined) return { path, code: 'required' }
  return isIsoDate(value) ? null : { path, code: 'invalid' }
}

class Fields {
  readonly list: FieldError[] = []
  add(...errors: (FieldError | null)[]): void {
    for (const error of errors) if (error !== null) this.list.push(error)
  }
  /** Adds one error and returns `null`, for early returns of a parser. */
  fail(path: string, code: FieldError['code']): null {
    this.list.push({ path, code })
    return null
  }
  get count(): number {
    return this.list.length
  }
}

// ---------------------------------------------------------------------------
// Series helpers
// ---------------------------------------------------------------------------

function seriesNotFound(locale: Locale): Response {
  return errorResponse(404, 'not_found', locale, { resource: 'series' })
}

function scheduleOf(series: Series): SeriesSchedule {
  return {
    timezone: series.timezone,
    recurrence: series.recurrence,
    start_time: series.start_time,
    agenda: series.agenda,
    exceptions: series.exceptions,
  }
}

/** Today's date in `timeZone` on the crew's mock clock. */
function crewToday(state: MockCrewState, timeZone: string): string {
  const nowMs = crewNowMs(state)
  const offset = timezoneOffset(timeZone, new Date(nowMs).toISOString().slice(0, 10))
  return localDate(formatIso(nowMs, offset))
}

function occurrenceText(series: Series, occurrence: Occurrence): OccurrenceText {
  return {
    title: series.title,
    location: series.location,
    date: occurrence.date,
    start: occurrence.start,
    end: occurrence.end,
    tz: timezoneLabel(series.timezone, occurrence.start.slice(19)),
  }
}

/** Instant a reminder fires for an occurrence. */
function sendAtMs(occurrence: Occurrence, reminder: ReminderSpec): number {
  return Date.parse(occurrence.start) - reminder.before_minutes * MINUTE_MS
}

function renderedReminders(
  series: Series,
  reminders: readonly ReminderSpec[],
  occurrence: Occurrence,
  locale: Locale,
): RenderedReminder[] {
  const offset = occurrence.start.slice(19)
  const rendered: RenderedReminder[] = []
  for (const reminder of reminders) {
    const text = renderSeriesReminder(reminder.template, occurrenceText(series, occurrence))
    if (text === null) continue
    rendered.push({
      template: reminder.template,
      send_at: formatIso(sendAtMs(occurrence, reminder), offset),
      occurrence_date: occurrence.date,
      text: text[locale],
    })
  }
  return rendered.sort((a, b) => Date.parse(a.send_at) - Date.parse(b.send_at))
}

/**
 * Keeps `/events/{slug}` in step with the series. Today's sessions are rebuilt
 * only when today's occurrence changed (`todayBefore` is the occurrence of
 * today before the change), so an applied delay survives unrelated edits.
 */
function syncSeriesEvent(state: MockCrewState, series: Series, todayBefore: Occurrence | undefined): void {
  const today = crewToday(state, series.timezone)
  const todayAfter = series.occurrences.find((o) => o.date === today)
  const nextDate = series.occurrences.find((o) => o.date > today)?.date ?? null
  const sessions = todayAfter === undefined ? [] : occurrenceSessions(todayAfter, series.agenda, series.location)

  const event = state.events.get(series.slug)
  if (event === undefined) {
    const offset = timezoneOffset(series.timezone, today)
    addMockEvent(state, {
      slug: series.slug,
      title: series.title,
      timezone: series.timezone,
      utcOffset: offset,
      timezoneLabel: timezoneLabel(series.timezone, offset),
      noticeSubject: { id: series.title, en: series.title },
      published: true,
      sessions,
      nextDate,
      sessionReminderLeadMinutes: null,
    })
    return
  }

  event.nextDate = nextDate
  if (todayBefore?.start !== todayAfter?.start) {
    event.sessions = sessions
    event.delay = null
    event.pendingDelay = null
    event.timelineVersion += 1
  }
}

// ---------------------------------------------------------------------------
// Roster helpers
// ---------------------------------------------------------------------------

/** The crew's roster label from the `roster` plugin config, used before members are set. */
function defaultRole(state: MockCrewState): string {
  const role = state.crew.plugins.find((p) => p.id === 'roster')?.config.role
  return typeof role === 'string' ? role : ''
}

/** The stored roster of a series, created empty on first use. */
function rosterOf(state: MockCrewState, slug: string): RosterResponse {
  let roster = state.rosters.get(slug)
  if (roster === undefined) {
    roster = { role: defaultRole(state), members: [], assignments: [], counts: {}, balanced: true }
    state.rosters.set(slug, roster)
  }
  return roster
}

/** Recomputes assignments from today on, after the members or the occurrences changed. */
function recomputeRoster(state: MockCrewState, series: Series, roster: RosterResponse): void {
  const today = crewToday(state, series.timezone)
  roster.assignments = rotateAssignments(
    roster.members,
    series.occurrences.map((o) => o.date),
    today,
    roster.assignments,
  )
  roster.counts = rosterCounts(roster.members, roster.assignments)
  roster.balanced = isBalanced(roster.counts)
}

function copyAssignment(a: RosterAssignment): RosterAssignment {
  return { date: a.date, member_id: a.member_id, swapped: a.swapped }
}

function rosterBody(roster: RosterResponse, window: DateWindow): RosterResponse {
  return {
    role: roster.role,
    members: roster.members.map((m) => ({ id: m.id, name: m.name, unavailable: [...m.unavailable] })),
    assignments: roster.assignments.filter((a) => a.date >= window.from && a.date <= window.to).map(copyAssignment),
    counts: { ...roster.counts },
    balanced: roster.balanced,
  }
}

// ---------------------------------------------------------------------------
// Request parsing
// ---------------------------------------------------------------------------

type DateWindow = { from: string; to: string }

/** `from` defaults to today, `to` to `from` + 90 days, and `to` may be at most 366 days after `from`. */
function readWindow(url: URL, today: string): DateWindow | FieldError[] {
  const fields = new Fields()
  const rawFrom = url.searchParams.get('from')
  const rawTo = url.searchParams.get('to')
  if (rawFrom !== null && !isIsoDate(rawFrom)) fields.add({ path: 'from', code: 'invalid' })
  if (rawTo !== null && !isIsoDate(rawTo)) fields.add({ path: 'to', code: 'invalid' })
  if (fields.count > 0) return fields.list

  const from = rawFrom ?? today
  const to = rawTo ?? addDays(from, DEFAULT_WINDOW_DAYS)
  const span = daysBetween(from, to)
  if (span < 0 || span > MAX_WINDOW_DAYS) return [{ path: 'to', code: 'out_of_range' }]
  return { from, to }
}

function parseRecurrence(value: unknown, fields: Fields): Recurrence | null {
  const p = 'recurrence'
  if (value === undefined) return fields.fail(p, 'required')
  if (!isPlainObject(value)) return fields.fail(p, 'invalid')
  const before = fields.count
  fields.add(...nestedUnknown(p, value, ['freq', 'interval', 'weekdays', 'start_date', 'until', 'count']))

  const freq = value.freq
  if (freq === undefined) fields.add({ path: `${p}.freq`, code: 'required' })
  else if (!FREQS.includes(freq as RecurrenceFreq)) fields.add({ path: `${p}.freq`, code: 'invalid' })

  fields.add(checkInteger(value.interval, `${p}.interval`, 1))

  const weekdays = value.weekdays ?? null
  let days: Weekday[] = []
  if (freq === 'weekly') {
    if (weekdays === null) fields.add({ path: `${p}.weekdays`, code: 'required' })
    else if (!Array.isArray(weekdays)) fields.add({ path: `${p}.weekdays`, code: 'invalid' })
    else if (weekdays.length === 0) fields.add({ path: `${p}.weekdays`, code: 'too_short' })
    else {
      weekdays.forEach((day: unknown, i) => {
        if (!WEEKDAYS.includes(day as Weekday)) fields.add({ path: `${p}.weekdays[${i}]`, code: 'invalid' })
      })
      days = WEEKDAYS.filter((day) => weekdays.includes(day))
    }
  } else if (weekdays !== null && FREQS.includes(freq as RecurrenceFreq)) {
    // Forbidden for `daily` and `monthly`.
    fields.add({ path: `${p}.weekdays`, code: 'invalid' })
  }

  fields.add(checkDate(value.start_date, `${p}.start_date`))

  const until = value.until ?? null
  const count = value.count ?? null
  if (until === null && count === null) fields.add({ path: `${p}.count`, code: 'required' })
  else if (until !== null && count !== null) fields.add({ path: `${p}.until`, code: 'invalid' })
  else if (until !== null) {
    if (!isIsoDate(until)) fields.add({ path: `${p}.until`, code: 'invalid' })
    else if (isIsoDate(value.start_date) && until < value.start_date) {
      fields.add({ path: `${p}.until`, code: 'out_of_range' })
    }
  } else fields.add(checkInteger(count, `${p}.count`, 1, MAX_OCCURRENCES))

  if (fields.count > before) return null
  const recurrence: Recurrence = {
    freq: freq as RecurrenceFreq,
    interval: value.interval as number,
    start_date: value.start_date as string,
    until: until as string | null,
    count: count as number | null,
  }
  if (freq === 'weekly') recurrence.weekdays = days
  return recurrence
}

function parseAgenda(value: unknown, state: MockCrewState, fields: Fields): ResolvedAgendaItem[] | null {
  if (value === undefined) return fields.fail('agenda', 'required')
  if (!Array.isArray(value)) return fields.fail('agenda', 'invalid')
  if (value.length === 0) return fields.fail('agenda', 'too_short')

  const before = fields.count
  const { unit, compressMin } = state.timeline
  const items: ResolvedAgendaItem[] = []
  value.forEach((item: unknown, i) => {
    const p = `agenda[${i}]`
    if (!isPlainObject(item)) return fields.add({ path: p, code: 'invalid' })
    fields.add(...nestedUnknown(p, item, ['title', 'minutes', 'min_minutes']))
    fields.add(at(p, checkText(item, 'title', 1, Infinity)))
    const minutesError = checkInteger(item.minutes, `${p}.minutes`, 1, MAX_AGENDA_MINUTES)
    fields.add(minutesError)
    if (minutesError !== null) return
    const minutes = item.minutes as number
    if (item.min_minutes !== undefined) {
      fields.add(checkInteger(item.min_minutes, `${p}.min_minutes`, 0, minutes))
    }
    // An omitted floor is `minutes × compress_min`, rounded up to `unit`, capped at `minutes`.
    const derived = Math.min(minutes, Math.ceil((minutes * compressMin) / unit) * unit)
    const minMinutes = isInteger(item.min_minutes) ? item.min_minutes : derived
    items.push({ title: item.title as string, minutes, min_minutes: minMinutes })
  })
  if (fields.count > before) return null

  const total = items.reduce((sum, item) => sum + item.minutes, 0)
  if (total < 1 || total > MAX_AGENDA_MINUTES) return fields.fail('agenda', 'out_of_range')
  return items
}

function parseReminders(value: unknown, state: MockCrewState, fields: Fields): ReminderSpec[] | null {
  if (value === undefined) return state.defaultReminders.map((r) => ({ ...r }))
  if (!Array.isArray(value)) return fields.fail('reminders', 'invalid')
  const before = fields.count
  const reminders: ReminderSpec[] = []
  value.forEach((item: unknown, i) => {
    const p = `reminders[${i}]`
    if (!isPlainObject(item)) return fields.add({ path: p, code: 'invalid' })
    fields.add(...nestedUnknown(p, item, ['template', 'before_minutes']))
    const template = item.template
    if (template === undefined) fields.add({ path: `${p}.template`, code: 'required' })
    else if (typeof template !== 'string' || !state.templates.includes(template) || !isSeriesReminderTemplate(template)) {
      fields.add({ path: `${p}.template`, code: 'invalid' })
    }
    fields.add(checkInteger(item.before_minutes, `${p}.before_minutes`, 0))
    reminders.push({ template: template as string, before_minutes: item.before_minutes as number })
  })
  return fields.count > before ? null : reminders
}

type SeriesInput = {
  series: Series
  reminders: ReminderSpec[]
  confirm: boolean
}

function parseCreateSeries(body: Record<string, unknown>, state: MockCrewState): SeriesInput | FieldError[] {
  const fields = new Fields()
  fields.add(
    ...unknownFields(body, [
      'slug',
      'title',
      'timezone',
      'location',
      'recurrence',
      'start_time',
      'agenda',
      'reminders',
      'confirm',
    ]),
  )
  fields.add(checkSlug(body.slug, 'slug'), checkText(body, 'title', 1, Infinity))
  if (body.timezone === undefined) fields.add({ path: 'timezone', code: 'required' })
  else if (!isTimeZone(body.timezone)) fields.add({ path: 'timezone', code: 'invalid' })
  fields.add(checkText(body, 'location', 1, Infinity))
  const recurrence = parseRecurrence(body.recurrence, fields)
  if (body.start_time === undefined) fields.add({ path: 'start_time', code: 'required' })
  else if (typeof body.start_time !== 'string' || !WALL_TIME.test(body.start_time)) {
    fields.add({ path: 'start_time', code: 'invalid' })
  }
  const agenda = parseAgenda(body.agenda, state, fields)
  const reminders = parseReminders(body.reminders, state, fields)
  fields.add(checkBoolean(body.confirm, 'confirm'))
  if (fields.count > 0 || recurrence === null || agenda === null || reminders === null) return fields.list

  // An `until` rule may not expand to more occurrences than `count` allows.
  if (recurrence.until !== null && expandRecurrence(recurrence).length > MAX_OCCURRENCES) {
    return [{ path: 'recurrence.until', code: 'out_of_range' }]
  }

  const schedule: SeriesSchedule = {
    timezone: body.timezone as string,
    recurrence,
    start_time: body.start_time as string,
    agenda,
    exceptions: [],
  }
  const occurrences = buildOccurrences(schedule)
  return {
    series: {
      slug: body.slug as string,
      title: body.title as string,
      timezone: schedule.timezone,
      location: body.location as string,
      recurrence,
      start_time: schedule.start_time,
      agenda,
      exceptions: [],
      occurrences,
      occurrence_count: occurrences.length,
    },
    reminders,
    confirm: body.confirm as boolean,
  }
}

type ExceptionInput = { date: string; action: 'skip' | 'move'; to: string | null; confirm: boolean }

function parseException(body: Record<string, unknown>): ExceptionInput | FieldError[] {
  const fields = new Fields()
  fields.add(...unknownFields(body, ['date', 'action', 'to', 'confirm']))
  fields.add(checkDate(body.date, 'date'))
  const action = body.action
  if (action === undefined) fields.add({ path: 'action', code: 'required' })
  else if (action !== 'skip' && action !== 'move') fields.add({ path: 'action', code: 'invalid' })
  const to = body.to ?? null
  if (action === 'move') {
    if (to === null) fields.add({ path: 'to', code: 'required' })
    else if (typeof to !== 'string' || parseIsoDateTime(to) === null) fields.add({ path: 'to', code: 'invalid' })
  } else if (action === 'skip' && to !== null) {
    // `to` is forbidden for `skip`.
    fields.add({ path: 'to', code: 'invalid' })
  }
  fields.add(checkBoolean(body.confirm, 'confirm'))
  if (fields.count > 0) return fields.list
  return { date: body.date as string, action: action as 'skip' | 'move', to: to as string | null, confirm: body.confirm as boolean }
}

function parseMembers(body: Record<string, unknown>): { role: string; members: RosterMember[] } | FieldError[] {
  const fields = new Fields()
  fields.add(...unknownFields(body, ['role', 'members']), checkText(body, 'role', 1, 40))
  const value = body.members
  const members: RosterMember[] = []
  if (value === undefined) fields.add({ path: 'members', code: 'required' })
  else if (!Array.isArray(value)) fields.add({ path: 'members', code: 'invalid' })
  else if (value.length === 0) fields.add({ path: 'members', code: 'too_short' })
  else if (value.length > MAX_MEMBERS) fields.add({ path: 'members', code: 'too_long' })
  else {
    const seen = new Set<string>()
    value.forEach((item: unknown, i) => {
      const p = `members[${i}]`
      if (!isPlainObject(item)) return fields.add({ path: p, code: 'invalid' })
      fields.add(...nestedUnknown(p, item, ['id', 'name', 'unavailable']))
      const idError = checkSlug(item.id, `${p}.id`)
      if (idError === null && seen.has(item.id as string)) fields.add({ path: `${p}.id`, code: 'invalid' })
      fields.add(idError, at(p, checkText(item, 'name', 1, 80)))
      seen.add(item.id as string)

      const unavailable = item.unavailable ?? []
      let dates: string[] = []
      if (!Array.isArray(unavailable)) fields.add({ path: `${p}.unavailable`, code: 'invalid' })
      else {
        unavailable.forEach((date: unknown, j) => {
          if (!isIsoDate(date)) fields.add({ path: `${p}.unavailable[${j}]`, code: 'invalid' })
        })
        dates = [...new Set(unavailable.filter(isIsoDate))].sort()
        if (dates.length > MAX_UNAVAILABLE) fields.add({ path: `${p}.unavailable`, code: 'too_long' })
      }
      members.push({ id: item.id as string, name: item.name as string, unavailable: dates })
    })
  }
  if (fields.count > 0) return fields.list
  return { role: body.role as string, members }
}

function parseSwapDates(body: Record<string, unknown>): { dates: [string, string] } | FieldError[] {
  const fields = new Fields()
  fields.add(...unknownFields(body, ['dates']))
  const dates = body.dates
  if (dates === undefined) fields.add({ path: 'dates', code: 'required' })
  else if (!Array.isArray(dates) || dates.length !== 2) fields.add({ path: 'dates', code: 'invalid' })
  else {
    dates.forEach((date: unknown, i) => {
      if (!isIsoDate(date)) fields.add({ path: `dates[${i}]`, code: 'invalid' })
    })
  }
  if (fields.count > 0) return fields.list
  const [first, second] = dates as string[]
  return { dates: [first, second] }
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export function seriesHandlers(binding: MockCrewBinding): AnyHandler[] {
  return [
    http.post(route(binding, '/series'), async ({ request }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkOrganizer(request, locale) ?? checkKind(state, 'series', locale)
      if (denied !== null) return denied

      const body = await readJsonObject(request, locale)
      if (body instanceof Response) return body
      const input = parseCreateSeries(body, state)
      if (Array.isArray(input)) return validationFailed(input, locale)
      const { series, reminders } = input
      if (slugInUse(state, series.slug)) return errorResponse(409, 'slug_taken', locale, { slug: series.slug })

      const reminderCount = series.occurrence_count * reminders.length
      if (!input.confirm) {
        const first = series.occurrences[0]
        const preview: CreateSeriesPreviewResponse = {
          confirmed: false,
          series: { ...series, occurrences: series.occurrences.slice(0, PREVIEW_OCCURRENCES) },
          reminders: first === undefined ? [] : renderedReminders(series, reminders, first, locale),
          reminder_count: reminderCount,
        }
        return jsonResponse(preview, locale)
      }

      state.series.set(series.slug, series)
      state.seriesReminders.set(series.slug, reminders)
      syncSeriesEvent(state, series, undefined)
      const confirmed: CreateSeriesConfirmedResponse = { confirmed: true, series, reminder_count: reminderCount }
      return jsonResponse(confirmed, locale, { status: 201 })
    }),

    http.get<SlugParams>(route(binding, '/series/:slug'), ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkKind(state, 'series', locale)
      if (denied !== null) return denied

      const series = state.series.get(params.slug)
      const window = readWindow(new URL(request.url), crewToday(state, series?.timezone ?? state.timezone))
      if (Array.isArray(window)) return validationFailed(window, locale)
      if (series === undefined) return seriesNotFound(locale)

      const body: Series = {
        ...series,
        occurrences: series.occurrences.filter((o) => o.date >= window.from && o.date <= window.to),
      }
      return jsonResponse(body, locale)
    }),

    http.post<SlugParams>(route(binding, '/series/:slug/exceptions'), async ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkOrganizer(request, locale) ?? checkKind(state, 'series', locale)
      if (denied !== null) return denied

      const body = await readJsonObject(request, locale)
      if (body instanceof Response) return body
      const input = parseException(body)
      if (Array.isArray(input)) return validationFailed(input, locale)

      const series = state.series.get(params.slug)
      if (series === undefined) return seriesNotFound(locale)
      const { date } = input

      // `date` must be an occurrence of the recurrence before exceptions, with no exception yet.
      if (!expandRecurrence(series.recurrence).includes(date)) {
        return errorResponse(422, 'not_an_occurrence', locale, { date })
      }
      if (series.exceptions.some((e) => e.date === date)) {
        return errorResponse(409, 'exception_conflict', locale, { date })
      }

      const schedule = scheduleOf(series)
      const original = regularOccurrence(schedule, date)
      const moved = input.action === 'move' && input.to !== null ? occurrenceAt(schedule, input.to, date) : null
      if (moved !== null && moved.date !== date && series.occurrences.some((o) => o.date === moved.date)) {
        return errorResponse(409, 'exception_conflict', locale, { date, conflicts_with: moved.date })
      }

      const reminders = state.seriesReminders.get(series.slug) ?? state.defaultReminders
      const nowMs = crewNowMs(state)
      const pending = (occurrence: Occurrence) => reminders.filter((r) => sendAtMs(occurrence, r) > nowMs).length

      const template = moved === null ? 'occurrence_skipped' : 'occurrence_moved'
      let text: LocalizedText | null = null
      if (state.templates.includes(template)) {
        text = moved === null ? renderSkippedNotice(date) : renderMovedNotice(date, occurrenceText(series, moved))
      }

      const exception: SeriesException =
        moved === null ? { date, action: 'skip', to: null } : { date, action: 'move', to: moved.start }
      const response: SeriesExceptionResponse = {
        confirmed: input.confirm,
        exception,
        occurrence: moved,
        reminders_cancelled: pending(original),
        reminders_scheduled: moved === null ? 0 : pending(moved),
        notice: text === null ? null : { template, text: text[locale], announcement_id: null },
      }
      if (!input.confirm) return jsonResponse(response, locale)

      const today = crewToday(state, series.timezone)
      const todayBefore = series.occurrences.find((o) => o.date === today)
      series.exceptions = [...series.exceptions, exception].sort((a, b) => (a.date < b.date ? -1 : 1))
      series.occurrences = buildOccurrences(scheduleOf(series))
      series.occurrence_count = series.occurrences.length
      syncSeriesEvent(state, series, todayBefore)
      const roster = state.rosters.get(series.slug)
      if (roster !== undefined && roster.members.length > 0) recomputeRoster(state, series, roster)

      const event = state.events.get(series.slug)
      if (text !== null && event !== undefined && response.notice !== null) {
        const announcement = appendAnnouncement(state, event, { kind: 'notice', template, text })
        response.notice.announcement_id = announcement.id
      }
      return jsonResponse(response, locale, { status: 201 })
    }),

    http.get<SlugParams>(route(binding, '/series/:slug/roster'), ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkKind(state, 'series', locale) ?? checkRole(state, 'roster', locale)
      if (denied !== null) return denied

      const series = state.series.get(params.slug)
      const window = readWindow(new URL(request.url), crewToday(state, series?.timezone ?? state.timezone))
      if (Array.isArray(window)) return validationFailed(window, locale)
      if (series === undefined) return seriesNotFound(locale)
      return jsonResponse(rosterBody(rosterOf(state, series.slug), window), locale)
    }),

    http.post<SlugParams>(route(binding, '/series/:slug/roster'), async ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied =
        checkOrganizer(request, locale) ?? checkKind(state, 'series', locale) ?? checkRole(state, 'roster', locale)
      if (denied !== null) return denied

      const body = await readJsonObject(request, locale)
      if (body instanceof Response) return body
      const input = parseMembers(body)
      if (Array.isArray(input)) return validationFailed(input, locale)

      const series = state.series.get(params.slug)
      if (series === undefined) return seriesNotFound(locale)
      const roster = rosterOf(state, series.slug)
      roster.role = input.role
      roster.members = input.members
      recomputeRoster(state, series, roster)

      const today = crewToday(state, series.timezone)
      return jsonResponse(rosterBody(roster, { from: today, to: addDays(today, DEFAULT_WINDOW_DAYS) }), locale)
    }),

    http.post<SlugParams>(route(binding, '/series/:slug/roster/swap'), async ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied =
        checkOrganizer(request, locale) ?? checkKind(state, 'series', locale) ?? checkRole(state, 'roster', locale)
      if (denied !== null) return denied

      const body = await readJsonObject(request, locale)
      if (body instanceof Response) return body
      const input = parseSwapDates(body)
      if (Array.isArray(input)) return validationFailed(input, locale)

      const series = state.series.get(params.slug)
      if (series === undefined) return seriesNotFound(locale)
      const roster = rosterOf(state, series.slug)
      if (roster.members.length === 0) return errorResponse(409, 'roster_empty', locale)

      const [firstDate, secondDate] = input.dates
      const today = crewToday(state, series.timezone)
      const first = roster.assignments.find((a) => a.date === firstDate)
      const second = roster.assignments.find((a) => a.date === secondDate)
      if (
        first === undefined ||
        second === undefined ||
        first.member_id === null ||
        second.member_id === null ||
        firstDate === secondDate ||
        firstDate < today ||
        secondDate < today
      ) {
        return errorResponse(422, 'swap_invalid', locale, { dates: [firstDate, secondDate] })
      }

      // Each member must be available on the other date. Report the earlier date when both are not.
      const unavailableOn = (memberId: string, date: string) =>
        roster.members.find((m) => m.id === memberId)?.unavailable.includes(date) ?? false
      const conflicts = [
        { member_id: first.member_id, date: secondDate },
        { member_id: second.member_id, date: firstDate },
      ]
        .filter((c) => unavailableOn(c.member_id, c.date))
        .sort((a, b) => (a.date < b.date ? -1 : 1))
      if (conflicts.length > 0) return errorResponse(422, 'member_unavailable', locale, conflicts[0])

      const firstMember = first.member_id
      first.member_id = second.member_id
      second.member_id = firstMember
      first.swapped = true
      second.swapped = true
      roster.counts = rosterCounts(roster.members, roster.assignments)
      roster.balanced = isBalanced(roster.counts)

      const response: RosterSwapResponse = {
        assignments: [first, second].sort((a, b) => (a.date < b.date ? -1 : 1)).map(copyAssignment),
        counts: { ...roster.counts },
        balanced: roster.balanced,
      }
      return jsonResponse(response, locale)
    }),
  ]
}
