// Token_Store: keeps the organizer token in sessionStorage, one entry per crew.
// The token is never written to localStorage, the console, or any error message (Requirement 9.6).

const KEY_PREFIX = 'organizer_token:'

/** Name of the Organizer_Link query parameter that carries the token. */
export const TOKEN_PARAM = 't'

function keyFor(crew: string): string {
  return KEY_PREFIX + crew
}

/** Saves the organizer token for `crew` in sessionStorage (Requirement 9.1). */
export function saveToken(crew: string, token: string): void {
  try {
    sessionStorage.setItem(keyFor(crew), token)
  } catch {
    // Storage unavailable (privacy mode, quota). Fail silently: never surface the token.
  }
}

/** Returns the saved organizer token for `crew`, or null when none is saved. */
export function getToken(crew: string): string | null {
  try {
    const token = sessionStorage.getItem(keyFor(crew))
    return token === null || token === '' ? null : token
  } catch {
    return null
  }
}

/** Removes the saved organizer token for `crew`. */
export function clearToken(crew: string): void {
  try {
    sessionStorage.removeItem(keyFor(crew))
  } catch {
    // Nothing to clear if storage is unavailable.
  }
}

function decodeKey(rawKey: string): string {
  try {
    return decodeURIComponent(rawKey.replace(/\+/g, ' '))
  } catch {
    return rawKey
  }
}

/**
 * Removes every `t` parameter from a query string and keeps all other parameters
 * byte-for-byte, in their original order (Requirements 9.2, 9.10).
 *
 * Accepts the string with or without a leading `?`. The result has a leading `?`
 * when the input had one and at least one parameter remains; otherwise it is `''`
 * when nothing remains. Keys are compared after URL decoding, matching how
 * `URLSearchParams.get('t')` reads the token, so `%74=...` is stripped too.
 */
export function stripTokenParam(search: string): string {
  const hasQuestionMark = search.startsWith('?')
  const body = hasQuestionMark ? search.slice(1) : search
  if (body === '') return ''

  const kept = body.split('&').filter((segment) => {
    if (segment === '') return false
    const eq = segment.indexOf('=')
    const rawKey = eq === -1 ? segment : segment.slice(0, eq)
    return decodeKey(rawKey) !== TOKEN_PARAM
  })

  if (kept.length === 0) return ''
  return (hasQuestionMark ? '?' : '') + kept.join('&')
}
