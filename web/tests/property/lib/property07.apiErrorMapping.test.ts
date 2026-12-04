// Feature: web, Property 7: API error responses map faithfully to typed errors
// **Validates: Requirements 3.3, 3.4, 3.5**
import { afterEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { ApiError, apiRequest } from '../../../src/lib/api/apiClient.ts'

// `fetch` is stubbed per run: each case needs one exact Response (status, raw body),
// and the network case needs `fetch` itself to reject with an arbitrary reason.
afterEach(() => {
  vi.unstubAllGlobals()
})

const BASE_URL = 'https://crew.example.test/api'

function stubFetch(impl: () => Promise<Response>): void {
  vi.stubGlobal('fetch', vi.fn(impl))
}

async function captureError(): Promise<unknown> {
  try {
    await apiRequest({ baseUrl: BASE_URL, path: '/events/e/today', locale: 'id' })
  } catch (error) {
    return error
  }
  throw new Error('apiRequest resolved on a non-2xx response')
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// Non-2xx statuses that may carry a body (304 is a null-body status in the Fetch spec).
const statusWithBody = fc.oneof(
  fc.integer({ min: 300, max: 399 }).filter((s) => s !== 304),
  fc.integer({ min: 400, max: 599 }),
)
const anyNon2xxStatus = fc.oneof(statusWithBody, fc.constant(304))

// Known contract codes mixed with arbitrary non-empty strings (unknown future codes).
const errorCode = fc.oneof(
  fc.constantFrom(
    'validation_failed',
    'organizer_token_required',
    'organizer_token_invalid',
    'not_found',
    'revision_mismatch',
    'file_too_large',
    'agent_unavailable',
    // No Retry-After header is sent here, so `details` must come back unchanged.
    'rate_limited',
    'internal_error',
  ),
  fc.string({ minLength: 1 }),
  fc.string({ unit: 'binary', minLength: 1 }),
)

// `details` absent, or any JSON value (including null, arrays, nested objects).
const details = fc.option(fc.jsonValue(), { nil: undefined })

// Bodies with no readable `error.code`.
const invalidJsonText = fc.string().filter((text) => {
  if (text === '') return false
  try {
    JSON.parse(text)
    return false
  } catch {
    return true
  }
})
const jsonWithoutStringCode = fc.oneof(
  // Any JSON document that happens not to have a string `error.code`.
  fc.jsonValue().filter(
    (v) => !(isPlainObject(v) && isPlainObject(v.error) && typeof v.error.code === 'string'),
  ),
  // `error` present but not an object.
  fc.jsonValue().filter((e) => !isPlainObject(e)).map((error) => ({ error })),
  // `error.code` present but not a string.
  fc
    .tuple(fc.jsonValue().filter((c) => typeof c !== 'string'), details)
    .map(([code, d]) => ({ error: d === undefined ? { code } : { code, details: d } })),
)
const unreadableBody = fc.oneof(
  invalidJsonText.map((text) => ({ kind: 'invalid-json' as const, text })),
  jsonWithoutStringCode.map((value) => ({ kind: 'no-code' as const, text: JSON.stringify(value) })),
  fc.constant({ kind: 'no-body' as const, text: null }),
)

describe('Property 7: apiRequest error mapping', () => {
  it('maps {error: {code, details?}} to an ApiError with the same code, status and details', async () => {
    await fc.assert(
      fc.asyncProperty(statusWithBody, errorCode, details, async (status, code, d) => {
        const body = { error: d === undefined ? { code } : { code, details: d } }
        stubFetch(async () =>
          new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }),
        )

        const error = await captureError()

        expect(error).toBeInstanceOf(ApiError)
        const apiError = error as ApiError
        expect(apiError.code).toBe(code)
        expect(apiError.status).toBe(status)
        // Compare against the JSON round-trip of the generated value (what the server sent).
        expect(apiError.details).toEqual(d === undefined ? undefined : JSON.parse(JSON.stringify(d)))
      }),
      { numRuns: 200 },
    )
  })

  it('maps a non-2xx response without a readable error.code to internal_error with the status', async () => {
    await fc.assert(
      fc.asyncProperty(anyNon2xxStatus, unreadableBody, async (rawStatus, body) => {
        // A null-body status can only be paired with no body.
        const status = body.text !== null && rawStatus === 304 ? 500 : rawStatus
        stubFetch(async () => new Response(body.text, { status }))

        const error = await captureError()

        expect(error).toBeInstanceOf(ApiError)
        const apiError = error as ApiError
        expect(apiError.code).toBe('internal_error')
        expect(apiError.status).toBe(status)
      }),
      { numRuns: 200 },
    )
  })

  it('maps any fetch rejection to network_error with status null', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.string().map((message) => new TypeError(message)),
          fc.string().map((message) => new DOMException(message, 'AbortError')),
          fc.anything(),
        ),
        async (reason) => {
          stubFetch(() => Promise.reject(reason))

          const error = await captureError()

          expect(error).toBeInstanceOf(ApiError)
          const apiError = error as ApiError
          expect(apiError.code).toBe('network_error')
          expect(apiError.status).toBeNull()
          expect(apiError.details).toBeUndefined()
        },
      ),
      { numRuns: 200 },
    )
  })
})
