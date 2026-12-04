// Organizer auth failures (Requirement 9.7).
//
// Every Organizer query and mutation should carry `meta: organizerMeta(crew)`.
// The app's QueryCache and MutationCache call `handleOrganizerAuthError` on
// every failure; on `organizer_token_required` or `organizer_token_invalid` it
// clears the crew's saved token and tells the mounted `TokenGate`, which then
// shows the "organizer link is invalid" screen.
//
// Only Organizer endpoints return these two codes, so a query that forgot its
// meta is still handled: the crew then comes from the first query-key segment
// (every query key in this app starts with the crew name), and when no crew is
// known the listening `TokenGate` clears its own crew's token.
//
// Nothing here logs, stores or forwards the token itself (Requirement 9.6).

import { isApiError } from '../api/apiClient.ts'
import { clearToken } from './tokenStore.ts'

/** Contract codes that mean the saved organizer token cannot be used. */
export const ORGANIZER_AUTH_CODES: readonly string[] = [
  'organizer_token_required',
  'organizer_token_invalid',
]

/** `meta` of an Organizer query or mutation. Holds the crew name, never the token. */
export type OrganizerMeta = {
  organizer: true
  crew: string
}

/** Tags a React Query query or mutation as an Organizer request of `crew`. */
export function organizerMeta(crew: string): OrganizerMeta {
  return { organizer: true, crew }
}

/** True when `meta` was built by `organizerMeta`. */
export function isOrganizerMeta(meta: unknown): meta is OrganizerMeta {
  if (typeof meta !== 'object' || meta === null) return false
  const record = meta as Record<string, unknown>
  return record.organizer === true && typeof record.crew === 'string'
}

/** True for `organizer_token_required` and `organizer_token_invalid`. */
export function isOrganizerAuthError(error: unknown): boolean {
  return isApiError(error) && ORGANIZER_AUTH_CODES.includes(error.code)
}

/** Listener of auth failures. `crew` is `null` when the failing request named no crew. */
export type OrganizerAuthListener = (crew: string | null) => void

const listeners = new Set<OrganizerAuthListener>()

/** Subscribes to organizer auth failures. Returns the unsubscribe function. */
export function subscribeOrganizerAuthError(listener: OrganizerAuthListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function crewFrom(meta: unknown, key: unknown): string | null {
  if (isOrganizerMeta(meta)) return meta.crew
  if (Array.isArray(key) && typeof key[0] === 'string' && key[0] !== '') return key[0]
  return null
}

/**
 * Global `onError` of the QueryCache and MutationCache. Does nothing for any
 * other error. On an auth failure it clears the crew's token and notifies
 * every listener.
 */
export function handleOrganizerAuthError(error: unknown, meta: unknown, key: unknown): void {
  if (!isOrganizerAuthError(error)) return
  const crew = crewFrom(meta, key)
  if (crew !== null) clearToken(crew)
  for (const listener of [...listeners]) listener(crew)
}
