// Helpers shared by the mock handlers: responses in the contract's shape,
// locale negotiation, organizer token checks and body validation.

import type { CrewConfig, CrewKind, FieldError, Locale } from '../../lib/api/contractTypes.ts'
import { getMockCrew, type MockCrewState } from '../state.ts'

/**
 * The fixed demo token the Mock_Layer accepts as `X-Organizer-Token`
 * (Requirement 4.9). Demo organizer link: `/:crew/o/:slug?t=demo-organizer-token`.
 * It is not a secret: it only unlocks the in-memory mocks.
 */
export const MOCK_ORGANIZER_TOKEN = 'demo-organizer-token'

/** Where one crew's handlers are mounted and which mock state they serve. */
export type MockCrewBinding = {
  /** Absolute base URL without a trailing slash. */
  baseUrl: string
  /** Crew name from the seed data, used only to look up the state. */
  crewName: string
}

export function crewState(binding: MockCrewBinding): MockCrewState {
  return getMockCrew(binding.crewName)
}

/** Builds the absolute URL pattern for a contract path, e.g. `/events/:slug/today`. */
export function route(binding: MockCrewBinding, path: string): string {
  return `${binding.baseUrl}${path}`
}

/** Picks the first supported locale in `Accept-Language`, else the crew's `default_locale`. */
export function requestLocale(request: Request, crew: CrewConfig): Locale {
  const header = request.headers.get('Accept-Language') ?? ''
  for (const part of header.split(',')) {
    const tag = part.split(';')[0].trim().toLowerCase().split('-')[0]
    const match = crew.locales.find((locale) => locale === tag)
    if (match !== undefined) return match
  }
  return crew.default_locale
}

type ResponseOptions = {
  status?: number
  /** Adds `Cache-Control: no-store`, as `today` and `announcements` do. */
  noStore?: boolean
  headers?: Record<string, string>
}

/** A JSON response with `Content-Language`, as every contract response carries. */
export function jsonResponse(body: unknown, locale: Locale, options: ResponseOptions = {}): Response {
  const headers = new Headers(options.headers)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  headers.set('Content-Language', locale)
  if (options.noStore) headers.set('Cache-Control', 'no-store')
  return new Response(JSON.stringify(body), { status: options.status ?? 200, headers })
}

/** A contract error body `{error: {code, details?}}`. Never contains prose. */
export function errorResponse(
  status: number,
  code: string,
  locale: Locale,
  details?: Record<string, unknown>,
  headers?: Record<string, string>,
): Response {
  const error = details === undefined ? { code } : { code, details }
  return jsonResponse({ error }, locale, { status, headers })
}

export function validationFailed(fields: FieldError[], locale: Locale): Response {
  return errorResponse(422, 'validation_failed', locale, { fields })
}

/**
 * Organizer auth (Requirements 4.8, 4.9): `401 organizer_token_required` when
 * the header is missing, `403 organizer_token_invalid` when it is not the demo
 * token. Returns `null` when the request may proceed.
 */
export function checkOrganizer(request: Request, locale: Locale): Response | null {
  const token = request.headers.get('X-Organizer-Token')
  if (token === null || token === '') return errorResponse(401, 'organizer_token_required', locale)
  if (token !== MOCK_ORGANIZER_TOKEN) return errorResponse(403, 'organizer_token_invalid', locale)
  return null
}

/** `/series` endpoints exist only for `kind: series`, `/programs` only for `kind: program`. */
export function checkKind(state: MockCrewState, kind: CrewKind, locale: Locale): Response | null {
  return state.crew.kind === kind ? null : errorResponse(409, 'kind_not_supported', locale, { kind: state.crew.kind })
}

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Checks a slug: `^[a-z0-9]+(?:-[a-z0-9]+)*$`, at most 64 characters. */
export function checkSlug(value: unknown, path: string): FieldError | null {
  if (value === undefined) return { path, code: 'required' }
  if (typeof value !== 'string') return { path, code: 'invalid' }
  if (value.length > 64) return { path, code: 'too_long' }
  return SLUG_PATTERN.test(value) ? null : { path, code: 'invalid' }
}

/** True when a series, program or event of the crew already uses `slug` (one namespace). */
export function slugInUse(state: MockCrewState, slug: string): boolean {
  return state.series.has(slug) || state.programs.has(slug) || state.events.has(slug)
}

/** Endpoints of a role the crew does not enable answer `404 not_found`. */
export function checkRole(state: MockCrewState, role: string, locale: Locale): Response | null {
  return state.crew.roles.includes(role) ? null : errorResponse(404, 'not_found', locale)
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Reads a JSON object body. Returns the object, or a `validation_failed`
 * response when the body is not a JSON object.
 */
export async function readJsonObject(
  request: Request,
  locale: Locale,
): Promise<Record<string, unknown> | Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return validationFailed([{ path: 'body', code: 'invalid' }], locale)
  }
  if (!isPlainObject(body)) return validationFailed([{ path: 'body', code: 'invalid' }], locale)
  return body
}

/** `unknown_field` errors for every key not in `allowed`. */
export function unknownFields(body: Record<string, unknown>, allowed: readonly string[]): FieldError[] {
  return Object.keys(body)
    .filter((key) => !allowed.includes(key))
    .map((key) => ({ path: key, code: 'unknown_field' as const }))
}

/** Checks a string field against a length range. */
export function checkText(
  body: Record<string, unknown>,
  field: string,
  min: number,
  max: number,
  required = true,
): FieldError | null {
  const value = body[field]
  if (value === undefined) return required ? { path: field, code: 'required' } : null
  if (typeof value !== 'string') return { path: field, code: 'invalid' }
  if (value.length < min) return { path: field, code: 'too_short' }
  if (value.length > max) return { path: field, code: 'too_long' }
  return null
}

const RANDOM_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

/** Random id suffix from `alphabet`, using `crypto.getRandomValues`. */
export function randomId(length: number, alphabet: string = RANDOM_ALPHABET): string {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  let out = ''
  for (const byte of bytes) out += alphabet[byte % alphabet.length]
  return out
}
