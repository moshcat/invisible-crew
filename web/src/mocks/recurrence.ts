// Pure series logic for the Mock_Layer (docs/api.md, "Series"): recurrence
// expansion, occurrences after exceptions, and today's agenda sessions.

import type { Occurrence, Recurrence, ResolvedAgendaItem, SeriesException, Weekday } from '../lib/api/contractTypes.ts'
import { addDays, addMinutes, daysInMonth, formatIso, localDate, timezoneOffset, weekdayOf } from './time.ts'
import type { MockSession } from './timeline.ts'

/** Highest `count` the contract allows. An `until` rule may not expand to more. */
export const MAX_OCCURRENCES = 520

/** Monday-first order, used to walk a week. */
const WEEK_ORDER: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

/** Guard against rules that never produce a date (e.g. 29 Feb every 12 months forever). */
const MAX_STEPS = 20_000

/**
 * Dates of a recurrence before exceptions, in order. Expansion stops at
 * `count`, after `until`, or after `limit` dates, whichever comes first.
 * Call with `limit = MAX_OCCURRENCES + 1` to detect an `until` rule that is too long.
 */
export function expandRecurrence(recurrence: Recurrence, limit: number = MAX_OCCURRENCES + 1): string[] {
  const dates: string[] = []
  const max = Math.min(recurrence.count ?? limit, limit)
  const { start_date: start, until, interval } = recurrence
  if (max <= 0 || interval < 1) return dates

  /** Adds a date. Returns false when expansion must stop. */
  const push = (date: string): boolean => {
    if (until !== null && date > until) return false
    dates.push(date)
    return dates.length < max
  }

  if (recurrence.freq === 'daily') {
    for (let step = 0; step < MAX_STEPS; step += 1) {
      if (!push(addDays(start, step * interval))) break
    }
  } else if (recurrence.freq === 'weekly') {
    const days = new Set(recurrence.weekdays ?? [])
    if (days.size === 0) return dates
    const monday = addDays(start, -((weekdayOf(start) + 6) % 7))
    weeks: for (let step = 0; step < MAX_STEPS; step += 1) {
      for (const [offset, day] of WEEK_ORDER.entries()) {
        if (!days.has(day)) continue
        const date = addDays(monday, step * interval * 7 + offset)
        if (date < start) continue
        if (!push(date)) break weeks
      }
    }
  } else {
    // Monthly on the day of month of `start_date`, skipping months that lack it.
    const [year, month, day] = start.split('-').map(Number)
    for (let step = 0; step < MAX_STEPS; step += 1) {
      const index = month - 1 + step * interval
      const y = year + Math.floor(index / 12)
      const m0 = index % 12
      if (day > daysInMonth(y, m0)) continue
      const date = `${String(y).padStart(4, '0')}-${String(m0 + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      if (!push(date)) break
    }
  }
  return dates
}

/** The parts of a series that decide its occurrences. */
export type SeriesSchedule = {
  timezone: string
  recurrence: Recurrence
  start_time: string
  agenda: readonly Pick<ResolvedAgendaItem, 'minutes'>[]
  exceptions: readonly SeriesException[]
}

export function agendaMinutes(agenda: readonly Pick<ResolvedAgendaItem, 'minutes'>[]): number {
  return agenda.reduce((total, item) => total + item.minutes, 0)
}

/** An occurrence that starts at `start` (any offset), shown in the series timezone. */
export function occurrenceAt(schedule: SeriesSchedule, start: string, movedFrom: string | null): Occurrence {
  const offset = timezoneOffset(schedule.timezone, localDate(start))
  const localStart = formatIso(Date.parse(start), offset)
  return {
    date: localDate(localStart),
    start: localStart,
    end: addMinutes(localStart, agendaMinutes(schedule.agenda), offset),
    moved_from: movedFrom,
  }
}

/** The regular occurrence of a recurrence date, before exceptions. */
export function regularOccurrence(schedule: SeriesSchedule, date: string): Occurrence {
  const offset = timezoneOffset(schedule.timezone, date)
  return occurrenceAt(schedule, `${date}T${schedule.start_time}:00${offset}`, null)
}

/**
 * Occurrences after exceptions, ordered by start: skipped dates are left out
 * and a moved occurrence appears once at its new time with `moved_from` set.
 */
export function buildOccurrences(schedule: SeriesSchedule): Occurrence[] {
  const exceptions = new Map(schedule.exceptions.map((e) => [e.date, e]))
  const occurrences: Occurrence[] = []
  for (const date of expandRecurrence(schedule.recurrence)) {
    const exception = exceptions.get(date)
    if (exception?.action === 'skip') continue
    if (exception?.action === 'move' && typeof exception.to === 'string') {
      occurrences.push(occurrenceAt(schedule, exception.to, date))
    } else {
      occurrences.push(regularOccurrence(schedule, date))
    }
  }
  return occurrences.sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
}

/** Agenda items of one occurrence as timeline sessions, with ids `a_0`, `a_1`, … */
export function occurrenceSessions(
  occurrence: Occurrence,
  agenda: readonly ResolvedAgendaItem[],
  location: string,
): MockSession[] {
  const offset = occurrence.start.slice(19)
  let start = occurrence.start
  return agenda.map((item, index) => {
    const end = addMinutes(start, item.minutes, offset)
    const session: MockSession = { id: `a_${index}`, title: item.title, start, end, location, min_minutes: item.min_minutes }
    start = end
    return session
  })
}
