/**
 * Pure client-side validators for the Series_Panel forms (Req 12.3, 12.11).
 *
 * Rules follow docs/api.md (`POST /series`, `POST /series/{slug}/exceptions`)
 * and the reminder definition in docs/crew.schema.json. Each validator returns
 * a map from the Contract's field path (e.g. `recurrence.weekdays`,
 * `agenda[0].min_minutes`) to a field error code. An empty map means valid.
 * Messages are translated by the panel from these codes.
 */
import type {
  AgendaItem,
  ExceptionAction,
  FieldErrorCode,
  Recurrence,
  ReminderSpec,
} from '../api/contractTypes'

export type FieldErrorMap = Record<string, FieldErrorCode>

/** Series form values: the `POST /series` body without `confirm`. */
export type SeriesFormValues = {
  slug: string
  title: string
  timezone: string
  location: string
  recurrence: Recurrence
  start_time: string
  agenda: AgendaItem[]
  /** Omitted: crew defaults. Empty list: no reminders. */
  reminders?: ReminderSpec[]
}

/** Exception form values: the `POST /series/{slug}/exceptions` body without `confirm`. */
export type ExceptionFormValues = {
  date: string
  action: ExceptionAction | ''
  to?: string | null
}

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const SLUG_MAX_LENGTH = 64
export const COUNT_MIN = 1
export const COUNT_MAX = 520
export const OCCURRENCE_MINUTES_MIN = 1
export const OCCURRENCE_MINUTES_MAX = 1440
export const REMINDER_TEMPLATE_PATTERN = /^[a-z0-9]+(?:_[a-z0-9]+)*$/
export const REMINDER_BEFORE_MINUTES_MAX = 20160

const FREQS = ['daily', 'weekly', 'monthly'] as const
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const WALL_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/
const DATETIME_PATTERN =
  /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '')
}

/** `YYYY-MM-DD` that names a real calendar date. */
export function isValidDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1) return false
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return day <= daysInMonth
}

/** `HH:MM`, 24 h. */
export function isValidWallTime(value: string): boolean {
  return WALL_TIME_PATTERN.test(value)
}

/** ISO 8601 datetime with an offset, e.g. `2027-02-07T09:00:00+08:00`. */
export function isValidDateTime(value: string): boolean {
  const match = DATETIME_PATTERN.exec(value)
  return match !== null && isValidDate(match[1])
}

/** IANA timezone name accepted by the runtime's Intl implementation. */
export function isValidTimezone(value: string): boolean {
  if (value.trim() === '' || value !== value.trim()) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

function set(errors: FieldErrorMap, path: string, code: FieldErrorCode): void {
  if (!(path in errors)) errors[path] = code
}

function validateRecurrence(recurrence: Recurrence | undefined, errors: FieldErrorMap): void {
  if (!recurrence) {
    set(errors, 'recurrence', 'required')
    return
  }

  const freq = recurrence.freq as string | undefined
  if (isBlank(freq)) set(errors, 'recurrence.freq', 'required')
  else if (!(FREQS as readonly string[]).includes(freq as string)) set(errors, 'recurrence.freq', 'invalid')

  const interval = recurrence.interval as unknown
  if (interval === undefined || interval === null || (typeof interval === 'number' && Number.isNaN(interval))) {
    set(errors, 'recurrence.interval', 'required')
  } else if (!isInteger(interval)) {
    set(errors, 'recurrence.interval', 'invalid')
  } else if (interval < 1) {
    set(errors, 'recurrence.interval', 'out_of_range')
  }

  const weekdays = recurrence.weekdays
  const hasWeekdays = Array.isArray(weekdays) && weekdays.length > 0
  if (freq === 'weekly') {
    if (!hasWeekdays) {
      set(errors, 'recurrence.weekdays', 'required')
    } else if (
      weekdays.some((day) => !(WEEKDAYS as readonly string[]).includes(day)) ||
      new Set(weekdays).size !== weekdays.length
    ) {
      set(errors, 'recurrence.weekdays', 'invalid')
    }
  } else if (hasWeekdays) {
    // Forbidden for `daily` and `monthly`.
    set(errors, 'recurrence.weekdays', 'invalid')
  }

  const startDate = recurrence.start_date
  const startValid = !isBlank(startDate) && isValidDate(startDate)
  if (isBlank(startDate)) set(errors, 'recurrence.start_date', 'required')
  else if (!startValid) set(errors, 'recurrence.start_date', 'invalid')

  const until = recurrence.until
  const count = recurrence.count as unknown
  const hasUntil = !isBlank(until)
  const hasCount = !(count === undefined || count === null || (typeof count === 'number' && Number.isNaN(count)))

  if (hasUntil && hasCount) {
    // Exactly one of the two may be set.
    set(errors, 'recurrence.until', 'invalid')
    set(errors, 'recurrence.count', 'invalid')
    return
  }
  if (!hasUntil && !hasCount) {
    set(errors, 'recurrence.until', 'required')
    set(errors, 'recurrence.count', 'required')
    return
  }
  if (hasUntil) {
    if (!isValidDate(until as string)) set(errors, 'recurrence.until', 'invalid')
    else if (startValid && (until as string) < startDate) set(errors, 'recurrence.until', 'out_of_range')
  } else if (!isInteger(count)) {
    set(errors, 'recurrence.count', 'invalid')
  } else if (count < COUNT_MIN || count > COUNT_MAX) {
    set(errors, 'recurrence.count', 'out_of_range')
  }
}

function validateAgenda(agenda: AgendaItem[] | undefined, errors: FieldErrorMap): void {
  if (!Array.isArray(agenda) || agenda.length === 0) {
    set(errors, 'agenda', 'required')
    return
  }

  let total = 0
  let allMinutesValid = true
  agenda.forEach((item, index) => {
    const base = `agenda[${index}]`
    if (isBlank(item.title)) set(errors, `${base}.title`, 'required')

    const minutes = item.minutes as unknown
    let minutesValid = false
    if (minutes === undefined || minutes === null || (typeof minutes === 'number' && Number.isNaN(minutes))) {
      set(errors, `${base}.minutes`, 'required')
    } else if (!isInteger(minutes)) {
      set(errors, `${base}.minutes`, 'invalid')
    } else if (minutes < 1) {
      set(errors, `${base}.minutes`, 'out_of_range')
    } else {
      minutesValid = true
      total += minutes
    }
    if (!minutesValid) allMinutesValid = false

    const minMinutes = item.min_minutes as unknown
    if (minMinutes === undefined || minMinutes === null || (typeof minMinutes === 'number' && Number.isNaN(minMinutes))) {
      return // optional: backend derives it from crew.yaml
    }
    if (!isInteger(minMinutes)) {
      set(errors, `${base}.min_minutes`, 'invalid')
    } else if (minMinutes < 0 || (minutesValid && minMinutes > (minutes as number))) {
      set(errors, `${base}.min_minutes`, 'out_of_range')
    }
  })

  if (allMinutesValid && (total < OCCURRENCE_MINUTES_MIN || total > OCCURRENCE_MINUTES_MAX)) {
    set(errors, 'agenda', 'out_of_range')
  }
}

function validateReminders(reminders: ReminderSpec[] | undefined, errors: FieldErrorMap): void {
  if (reminders === undefined) return // crew defaults
  if (!Array.isArray(reminders)) {
    set(errors, 'reminders', 'invalid')
    return
  }
  reminders.forEach((reminder, index) => {
    const base = `reminders[${index}]`
    if (isBlank(reminder.template)) set(errors, `${base}.template`, 'required')
    else if (!REMINDER_TEMPLATE_PATTERN.test(reminder.template)) set(errors, `${base}.template`, 'invalid')

    const before = reminder.before_minutes as unknown
    if (before === undefined || before === null || (typeof before === 'number' && Number.isNaN(before))) {
      set(errors, `${base}.before_minutes`, 'required')
    } else if (!isInteger(before)) {
      set(errors, `${base}.before_minutes`, 'invalid')
    } else if (before < 0 || before > REMINDER_BEFORE_MINUTES_MAX) {
      set(errors, `${base}.before_minutes`, 'out_of_range')
    }
  })
}

/** Validates the series form against the `POST /series` Contract rules. */
export function validateSeriesForm(values: SeriesFormValues): FieldErrorMap {
  const errors: FieldErrorMap = {}

  if (isBlank(values.slug)) set(errors, 'slug', 'required')
  else if (values.slug.length > SLUG_MAX_LENGTH) set(errors, 'slug', 'too_long')
  else if (!SLUG_PATTERN.test(values.slug)) set(errors, 'slug', 'invalid')

  if (isBlank(values.title)) set(errors, 'title', 'required')

  if (isBlank(values.timezone)) set(errors, 'timezone', 'required')
  else if (!isValidTimezone(values.timezone)) set(errors, 'timezone', 'invalid')

  if (isBlank(values.location)) set(errors, 'location', 'required')

  validateRecurrence(values.recurrence, errors)

  if (isBlank(values.start_time)) set(errors, 'start_time', 'required')
  else if (!isValidWallTime(values.start_time)) set(errors, 'start_time', 'invalid')

  validateAgenda(values.agenda, errors)
  validateReminders(values.reminders, errors)

  return errors
}

/** Validates the exception form against the `POST /series/{slug}/exceptions` Contract rules. */
export function validateExceptionForm(values: ExceptionFormValues): FieldErrorMap {
  const errors: FieldErrorMap = {}

  if (isBlank(values.date)) set(errors, 'date', 'required')
  else if (!isValidDate(values.date)) set(errors, 'date', 'invalid')

  const hasTo = !isBlank(values.to)
  if (isBlank(values.action)) {
    set(errors, 'action', 'required')
  } else if (values.action === 'move') {
    if (!hasTo) set(errors, 'to', 'required')
    else if (!isValidDateTime(values.to as string)) set(errors, 'to', 'invalid')
  } else if (values.action === 'skip') {
    // `to` is forbidden for `skip`.
    if (hasTo) set(errors, 'to', 'invalid')
  } else {
    set(errors, 'action', 'invalid')
  }

  return errors
}

export function hasFieldErrors(errors: FieldErrorMap): boolean {
  return Object.keys(errors).length > 0
}
