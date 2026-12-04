// API_Client: a thin fetch wrapper for the HTTP contract in docs/api.md.
//
// It knows the transport rules of the contract (JSON and multipart bodies,
// `Accept-Language`, `X-Organizer-Token`, the error body shape) but nothing
// about any specific crew. Every call names its own base URL, so a request is
// only ever sent to the crew the caller resolved from the route (Requirement 3.7).
//
// The organizer token is never logged, never put in an error message and never
// copied into an `ApiError` (Requirements 3.10, 9.6). This module has no console calls.

import type { ClientErrorCode, ContractErrorCode, Locale } from './contractTypes.ts'

/** `error.code` from the contract, a client-side code, or an unknown future code. */
export type ApiErrorCode = ContractErrorCode | ClientErrorCode | (string & {})

/**
 * Typed error thrown for every failed request (Requirements 3.3, 3.4, 3.5).
 *
 * - `code`: the contract `error.code`, `internal_error` when the body has no
 *   readable code, or `network_error` when `fetch` itself failed.
 * - `status`: the HTTP status, or `null` for `network_error`.
 * - `details`: `error.details` as returned. For `rate_limited` it always holds
 *   `retry_after_seconds` when the server sent it in the body or in `Retry-After`.
 */
export class ApiError extends Error {
  readonly code: ApiErrorCode
  readonly status: number | null
  readonly details?: unknown

  constructor(code: ApiErrorCode, status: number | null, details?: unknown) {
    // The message carries only the code: never a URL, header, body or token.
    super(`API error: ${code}`)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    if (details !== undefined) this.details = details
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError
}

/** Returns `details.retry_after_seconds` of a `rate_limited` error, or `null` (Requirement 3.6). */
export function getRetryAfterSeconds(error: unknown): number | null {
  if (!isApiError(error) || error.code !== 'rate_limited') return null
  const details = error.details
  if (!isPlainObject(details)) return null
  const value = details.retry_after_seconds
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

export type QueryValue = string | number | boolean | null | undefined

export type ResponseType = 'json' | 'text' | 'blob'

type BaseRequestOptions = {
  /** Absolute API base URL of the crew in the current route. */
  baseUrl: string
  /** Contract path starting with `/`, e.g. `/events/sample-program/today`. */
  path: string
  method?: 'GET' | 'POST'
  /** Active locale, always sent as `Accept-Language` (Requirement 2.10). */
  locale: Locale
  /**
   * Present and non-empty only for Organizer endpoints: sent as
   * `X-Organizer-Token`. Public endpoints never pass it (Requirements 3.8, 3.9).
   */
  organizerToken?: string | null
  /** Query parameters. `null` and `undefined` values are left out. */
  query?: Record<string, QueryValue>
  /** How to read a 2xx body. Defaults to `json`. */
  responseType?: ResponseType
  signal?: AbortSignal
}

export type ApiRequestOptions = BaseRequestOptions &
  (
    | { json?: unknown; form?: never }
    | { form: FormData; json?: never }
  )

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Joins the base URL and the path, and appends the non-empty query parameters. */
export function buildUrl(
  baseUrl: string,
  path: string,
  query?: Record<string, QueryValue>,
): string {
  const base = baseUrl.replace(/\/+$/, '')
  const params = new URLSearchParams()
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) params.append(key, String(value))
    }
  }
  const search = params.toString()
  return `${base}${path}${search === '' ? '' : `?${search}`}`
}

/**
 * Parses a `Retry-After` header: delay-seconds or an HTTP date.
 * Returns whole seconds from now, or `null` when the header is absent or unreadable.
 */
export function parseRetryAfter(header: string | null, now: number = Date.now()): number | null {
  if (header === null) return null
  const value = header.trim()
  if (/^\d+$/.test(value)) return Number.parseInt(value, 10)
  const date = Date.parse(value)
  if (Number.isNaN(date)) return null
  return Math.max(0, Math.ceil((date - now) / 1000))
}

function readErrorBody(text: string): { code: string; details?: unknown } | null {
  if (text === '') return null
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return null
  }
  if (!isPlainObject(body) || !isPlainObject(body.error)) return null
  const { code, details } = body.error
  if (typeof code !== 'string' || code === '') return null
  return details === undefined ? { code } : { code, details }
}

async function toApiError(response: Response): Promise<ApiError> {
  let text = ''
  try {
    text = await response.text()
  } catch {
    // Body unreadable: fall through to internal_error with the status.
  }

  const parsed = readErrorBody(text)
  if (parsed === null) return new ApiError('internal_error', response.status)

  let details = parsed.details
  if (parsed.code === 'rate_limited') {
    const hasSeconds =
      isPlainObject(details) && typeof details.retry_after_seconds === 'number'
    const fromHeader = parseRetryAfter(response.headers.get('Retry-After'))
    if (!hasSeconds && fromHeader !== null && (details === undefined || isPlainObject(details))) {
      details = { ...(details ?? {}), retry_after_seconds: fromHeader }
    }
  }
  return new ApiError(parsed.code, response.status, details)
}

async function readBody(response: Response, responseType: ResponseType): Promise<unknown> {
  if (responseType === 'blob') return response.blob()
  const text = await response.text()
  if (responseType === 'text') return text
  if (text === '') return undefined
  try {
    return JSON.parse(text)
  } catch {
    // A 2xx body that is not JSON breaks the contract.
    throw new ApiError('internal_error', response.status)
  }
}

/**
 * Sends one request to `baseUrl + path` and resolves with the parsed body.
 * Rejects only with `ApiError`.
 */
export async function apiRequest<T>(opts: ApiRequestOptions): Promise<T> {
  const responseType = opts.responseType ?? 'json'
  const headers = new Headers()
  headers.set('Accept-Language', opts.locale)
  if (responseType === 'json') headers.set('Accept', 'application/json')
  if (typeof opts.organizerToken === 'string' && opts.organizerToken !== '') {
    headers.set('X-Organizer-Token', opts.organizerToken)
  }

  let body: BodyInit | undefined
  if (opts.form !== undefined) {
    // No Content-Type here: fetch sets multipart/form-data with its boundary (Requirement 3.2).
    body = opts.form
  } else if (opts.json !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(opts.json)
  }

  const method = opts.method ?? (body === undefined ? 'GET' : 'POST')
  const url = buildUrl(opts.baseUrl, opts.path, opts.query)

  let response: Response
  try {
    response = await fetch(url, { method, headers, body, signal: opts.signal })
  } catch {
    // Offline, DNS, CORS or abort. The original error is dropped on purpose:
    // it may describe the request, and the request carries the token.
    throw new ApiError('network_error', null)
  }

  if (!response.ok) throw await toApiError(response)

  try {
    return (await readBody(response, responseType)) as T
  } catch (error) {
    if (isApiError(error)) throw error
    throw new ApiError('network_error', null)
  }
}
