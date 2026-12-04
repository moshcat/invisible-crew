// Date and time helpers for the Mock_Layer.
//
// The sample events use a fixed UTC offset (`Asia/Makassar`, `+08:00`, no DST),
// so the mocks format datetimes with that fixed offset instead of a timezone
// database. Every value produced here matches the contract format
// `YYYY-MM-DDTHH:MM:SS+HH:MM`.

export const MINUTE_MS = 60_000

const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/

/** Parses an ISO 8601 datetime with an offset. Returns `null` when it is not one. */
export function parseIsoDateTime(value: string): number | null {
  if (!ISO_DATETIME.test(value)) return null
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? null : ms
}

function offsetMinutes(offset: string): number {
  const sign = offset.startsWith('-') ? -1 : 1
  const [hours, minutes] = offset.slice(1).split(':').map(Number)
  return sign * (hours * 60 + minutes)
}

/** Formats an instant as `YYYY-MM-DDTHH:MM:SS` plus `offset` (seconds precision). */
export function formatIso(ms: number, offset: string): string {
  const wholeSeconds = Math.floor(ms / 1000) * 1000
  const local = new Date(wholeSeconds + offsetMinutes(offset) * MINUTE_MS).toISOString()
  return `${local.slice(0, 19)}${offset}`
}

/** Adds whole minutes to a contract datetime and keeps its offset. */
export function addMinutes(iso: string, minutes: number, offset: string): string {
  return formatIso(Date.parse(iso) + minutes * MINUTE_MS, offset)
}

/** `YYYY-MM-DD` of a contract datetime, in the datetime's own offset. */
export function localDate(iso: string): string {
  return iso.slice(0, 10)
}

/** `HH:MM` of a contract datetime, in the datetime's own offset. */
export function localTime(iso: string): string {
  return iso.slice(11, 16)
}

// ---------------------------------------------------------------------------
// Calendar dates (`YYYY-MM-DD`), computed in UTC so no local timezone leaks in
// ---------------------------------------------------------------------------

export const DAY_MS = 24 * 60 * MINUTE_MS

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** True for a real calendar date written as `YYYY-MM-DD`. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = ISO_DATE.exec(value)
  if (match === null) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function dateMs(date: string): number {
  return Date.parse(`${date}T00:00:00Z`)
}

/** Adds whole days to a `YYYY-MM-DD` date. */
export function addDays(date: string, days: number): string {
  return new Date(dateMs(date) + days * DAY_MS).toISOString().slice(0, 10)
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((dateMs(to) - dateMs(from)) / DAY_MS)
}

/** Day of the week of a `YYYY-MM-DD` date, 0 for Sunday to 6 for Saturday. */
export function weekdayOf(date: string): number {
  return new Date(dateMs(date)).getUTCDay()
}

/** Number of days in a month (`month0` is 0 for January). */
export function daysInMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate()
}

// ---------------------------------------------------------------------------
// Timezones
// ---------------------------------------------------------------------------

const IANA_NAME = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/

/** True for an IANA timezone name the runtime knows, e.g. `Asia/Makassar`. */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !IANA_NAME.test(value)) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

/** UTC offset (`+HH:MM`) of `timeZone` at noon on `date`. */
export function timezoneOffset(timeZone: string, date: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(
      new Date(Date.parse(`${date}T12:00:00Z`)),
    )
    const name = parts.find((part) => part.type === 'timeZoneName')?.value ?? 'GMT'
    const match = /^GMT(?:([+-])(\d{1,2})(?::?(\d{2}))?)?$/.exec(name)
    if (match === null || match[1] === undefined) return '+00:00'
    return `${match[1]}${match[2].padStart(2, '0')}:${match[3] ?? '00'}`
  } catch {
    return '+00:00'
  }
}
