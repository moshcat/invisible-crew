/**
 * Crew_Registry: parses `VITE_CREWS` (a JSON map `{crewName: apiBaseUrl}`) and
 * resolves a crew name from the URL to its API base URL.
 *
 * Pure functions only. `App.tsx` calls `parseCrewMap` once at startup and
 * shares the result through a React context, so tests can supply their own map.
 */

export type CrewMap = Record<string, string>

export type CrewConfigErrorReason = 'missing' | 'invalid_json' | 'not_object' | 'invalid_url'

/** Thrown by `parseCrewMap` when `VITE_CREWS` cannot be used. */
export class CrewConfigError extends Error {
  readonly reason: CrewConfigErrorReason

  constructor(reason: CrewConfigErrorReason, message: string) {
    super(message)
    this.name = 'CrewConfigError'
    this.reason = reason
  }
}

function isAbsoluteHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value === '' || value.trim() !== value) return false
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Parses the raw `VITE_CREWS` value. Throws `CrewConfigError` when it is
 * missing, is not valid JSON, is not a plain object, or holds any value that
 * is not an absolute `http`/`https` URL. Values are returned unchanged.
 */
export function parseCrewMap(raw: string | undefined): CrewMap {
  if (raw === undefined || raw.trim() === '') {
    throw new CrewConfigError('missing', 'VITE_CREWS is not set')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new CrewConfigError('invalid_json', 'VITE_CREWS is not valid JSON')
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new CrewConfigError('not_object', 'VITE_CREWS must be a JSON object')
  }

  const entries = Object.entries(parsed)
  for (const [name, value] of entries) {
    if (!isAbsoluteHttpUrl(value)) {
      throw new CrewConfigError(
        'invalid_url',
        `VITE_CREWS value for "${name}" is not an absolute http(s) URL`,
      )
    }
  }

  // Object.fromEntries defines own data properties, so a key such as
  // "__proto__" stays a normal key instead of changing the prototype.
  return Object.fromEntries(entries) as CrewMap
}

/** Returns the base URL for `crew`, or `null` when `crew` is not a key of the map. */
export function resolveCrewBaseUrl(map: CrewMap, crew: string): string | null {
  return Object.hasOwn(map, crew) ? map[crew] : null
}

/** Returns every crew name in the map, in insertion order. */
export function listCrewNames(map: CrewMap): string[] {
  return Object.keys(map)
}
