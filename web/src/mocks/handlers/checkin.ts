// Mock handlers for check-in (docs/api.md, "Check-in"):
//
// - `GET /events/{slug}/checkin-code`  Organizer
//
// Task 17.2 appends `POST /events/{slug}/checkin` (Public) to `checkinHandlers`
// and reuses `checkinWindow` and `checkinCodeFor`.

import { http, type AnyHandler } from 'msw'
import type { CheckinCodeResponse, CheckinResponse, FieldError } from '../../lib/api/contractTypes.ts'
import { eventNowMs, type MockCrewState, type MockEvent } from '../state.ts'
import { formatIso, localDate, MINUTE_MS } from '../time.ts'
import {
  checkOrganizer,
  crewState,
  errorResponse,
  checkText,
  jsonResponse,
  randomId,
  readJsonObject,
  requestLocale,
  route,
  unknownFields,
  validationFailed,
  type MockCrewBinding,
} from './shared.ts'

type SlugParams = { slug: string }

/** `A–Z` and `2–9` without `I`, `O`, `0`, `1`. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const OPEN_BEFORE_MS = 60 * MINUTE_MS

/** A 4-character code that is stable for one event and date. */
export function checkinCodeFor(slug: string, date: string): string {
  let hash = 2166136261
  for (const char of `${slug}|${date}`) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0
  }
  let out = ''
  for (let i = 0; i < 4; i += 1) {
    out += CODE_ALPHABET[hash % CODE_ALPHABET.length]
    hash = Math.imul(hash ^ (hash >>> 15), 2246822519) >>> 0
  }
  return out
}

/** Today's check-in date and window, or `null` when the event has no session today. */
export function checkinWindow(state: MockCrewState, event: MockEvent): CheckinCodeResponse | null {
  const nowMs = eventNowMs(state, event)
  const date = localDate(formatIso(nowMs, event.utcOffset))
  const today = event.sessions.filter((session) => localDate(session.start) === date)
  if (today.length === 0) return null
  const first = Math.min(...today.map((session) => Date.parse(session.start)))
  const last = Math.max(...today.map((session) => Date.parse(session.end)))
  return {
    date,
    code: checkinCodeFor(event.slug, date),
    opens_at: formatIso(first - OPEN_BEFORE_MS, event.utcOffset),
    closes_at: formatIso(last, event.utcOffset),
  }
}

type AttendeeRecord = { dates: Map<string, string> }

/** attendee id -> date -> first `checked_in_at`, per `crew|slug`. Lives as long as the page. */
const attendees = new Map<string, Map<string, AttendeeRecord>>()

export function checkinHandlers(binding: MockCrewBinding): AnyHandler[] {
  return [
    http.post<SlugParams>(route(binding, '/events/:slug/checkin'), async ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const body = await readJsonObject(request, locale)
      if (body instanceof Response) return body

      // Name length counts code points, so it is checked here instead of with `checkText`.
      const nameLength = typeof body.name === 'string' ? Array.from(body.name).length : 0
      const nameError: FieldError | null =
        body.name === undefined
          ? { path: 'name', code: 'required' }
          : typeof body.name !== 'string'
            ? { path: 'name', code: 'invalid' }
            : nameLength < 1
              ? { path: 'name', code: 'too_short' }
              : nameLength > 80
                ? { path: 'name', code: 'too_long' }
                : null
      const fields = [
        ...unknownFields(body, ['name', 'code', 'attendee_id']),
        ...[nameError, checkText(body, 'code', 1, 16), checkText(body, 'attendee_id', 1, 64, false)].filter(
          (field): field is FieldError => field !== null,
        ),
      ]
      if (fields.length > 0) return validationFailed(fields, locale)

      const event = state.events.get(params.slug)
      if (event === undefined || !event.published) return errorResponse(404, 'not_found', locale, { resource: 'event' })

      const window = checkinWindow(state, event)
      if (window === null) {
        const details = event.nextDate === null ? undefined : { next_date: event.nextDate }
        return errorResponse(409, 'no_event_today', locale, details)
      }
      const nowMs = eventNowMs(state, event)
      if (nowMs < Date.parse(window.opens_at) || nowMs > Date.parse(window.closes_at)) {
        return errorResponse(409, 'checkin_closed', locale, { opens_at: window.opens_at })
      }
      if ((body.code as string).trim().toUpperCase() !== window.code) {
        return errorResponse(403, 'checkin_code_invalid', locale)
      }

      const key = `${binding.crewName}|${event.slug}`
      let store = attendees.get(key)
      if (store === undefined) {
        store = new Map()
        attendees.set(key, store)
      }
      const sent = typeof body.attendee_id === 'string' ? body.attendee_id : null
      const id = sent !== null && store.has(sent) ? sent : `att_${randomId(6, 'abcdef0123456789')}`
      const record = store.get(id) ?? { dates: new Map<string, string>() }
      store.set(id, record)

      const alreadyCheckedIn = record.dates.has(window.date)
      const checkedInAt = record.dates.get(window.date) ?? formatIso(nowMs, event.utcOffset)
      record.dates.set(window.date, checkedInAt)

      const allDates = new Set<string>([window.date])
      for (const other of store.values()) for (const date of other.dates.keys()) allDates.add(date)
      const response: CheckinResponse = {
        attendee_id: id,
        date: window.date,
        checked_in_at: checkedInAt,
        already_checked_in: alreadyCheckedIn,
        attendance: { attended: record.dates.size, total: allDates.size },
      }
      return jsonResponse(response, locale, { noStore: true })
    }),

    http.get<SlugParams>(route(binding, '/events/:slug/checkin-code'), ({ request, params }) => {
      const state = crewState(binding)
      const locale = requestLocale(request, state.crew)
      const denied = checkOrganizer(request, locale)
      if (denied !== null) return denied

      const event = state.events.get(params.slug)
      if (event === undefined) return errorResponse(404, 'not_found', locale, { resource: 'event' })
      if (!event.published) return errorResponse(409, 'program_not_confirmed', locale)

      const window = checkinWindow(state, event)
      if (window === null) {
        const details = event.nextDate === null ? undefined : { next_date: event.nextDate }
        return errorResponse(409, 'no_event_today', locale, details)
      }
      return jsonResponse(window, locale, { noStore: true })
    }),
  ]
}
