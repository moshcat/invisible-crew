// Pure helpers of the public check-in form (Requirement 16.3 to 16.8).
// The attendee id of a previous check-in is kept in
// `localStorage['attendee:<crew>:<eventSlug>']` as a plain string.

export const CHECKIN_NAME_MIN = 1
export const CHECKIN_NAME_MAX = 80

/** Name length in Unicode code points. */
export function checkinNameLength(name: string): number {
  return Array.from(name).length
}

/** `true` when `name` has 1 to 80 characters. */
export function isCheckinNameValid(name: string): boolean {
  const length = checkinNameLength(name)
  return length >= CHECKIN_NAME_MIN && length <= CHECKIN_NAME_MAX
}

export type AttendeeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function attendeeStorageKey(crew: string, slug: string): string {
  return `attendee:${crew}:${slug}`
}

function defaultStorage(): AttendeeStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** Saved attendee id, or `null` when missing, empty or unreadable. */
export function loadAttendeeId(
  crew: string,
  slug: string,
  storage: AttendeeStorage | null = defaultStorage(),
): string | null {
  if (storage === null) return null
  try {
    const value = storage.getItem(attendeeStorageKey(crew, slug))
    return value === null || value === '' ? null : value
  } catch {
    return null
  }
}

/** Saves the attendee id. Storage failures are ignored. */
export function saveAttendeeId(
  crew: string,
  slug: string,
  id: string,
  storage: AttendeeStorage | null = defaultStorage(),
): void {
  if (storage === null) return
  try {
    storage.setItem(attendeeStorageKey(crew, slug), id)
  } catch {
    // Storage disabled or full: the next check-in simply creates a new attendee.
  }
}
