import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { server } from '../../../support/server.ts'
import {
  ApiError,
  apiRequest,
  buildUrl,
  getRetryAfterSeconds,
  parseRetryAfter,
} from '../../../../src/lib/api/apiClient.ts'

const BASE = 'https://crew-a.test/api'

async function catchError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError)
    return error as ApiError
  }
  throw new Error('expected the request to fail')
}

describe('apiRequest: requests', () => {
  it('sends JSON with Content-Type, Accept-Language and no token on public calls', async () => {
    let seen: Request | undefined
    let body: unknown
    server.use(
      http.post(`${BASE}/events/pemira-2026/ask`, async ({ request }) => {
        seen = request
        body = await request.json()
        return HttpResponse.json({ refused: 'out_of_scope' })
      }),
    )

    const result = await apiRequest({
      baseUrl: BASE,
      path: '/events/pemira-2026/ask',
      method: 'POST',
      locale: 'en',
      json: { q: 'Halo?' },
    })

    expect(result).toEqual({ refused: 'out_of_scope' })
    expect(body).toEqual({ q: 'Halo?' })
    expect(seen?.headers.get('Content-Type')).toBe('application/json')
    expect(seen?.headers.get('Accept-Language')).toBe('en')
    expect(seen?.headers.has('X-Organizer-Token')).toBe(false)
  })

  it('sends X-Organizer-Token only when a token is passed', async () => {
    const tokens: (string | null)[] = []
    server.use(
      http.get(`${BASE}/events/e1/questions`, ({ request }) => {
        tokens.push(request.headers.get('X-Organizer-Token'))
        return HttpResponse.json({ questions: [] })
      }),
    )

    await apiRequest({ baseUrl: BASE, path: '/events/e1/questions', locale: 'id', organizerToken: 'tok-1' })
    await apiRequest({ baseUrl: BASE, path: '/events/e1/questions', locale: 'id', organizerToken: null })
    await apiRequest({ baseUrl: BASE, path: '/events/e1/questions', locale: 'id', organizerToken: '' })

    expect(tokens).toEqual(['tok-1', null, null])
  })
})

describe('apiRequest: errors', () => {
  it('maps a contract error body to ApiError with code, status and details', async () => {
    server.use(
      http.post(`${BASE}/series`, () =>
        HttpResponse.json(
          { error: { code: 'slug_taken', details: { slug: 'kelas-web-dasar' } } },
          { status: 409 },
        ),
      ),
    )

    const error = await catchError(
      apiRequest({ baseUrl: BASE, path: '/series', method: 'POST', locale: 'id', json: {} }),
    )
    expect(error.code).toBe('slug_taken')
    expect(error.status).toBe(409)
    expect(error.details).toEqual({ slug: 'kelas-web-dasar' })
  })

  it('uses internal_error when the body has no readable error.code', async () => {
    server.use(
      http.get(`${BASE}/plain`, () => new HttpResponse('Bad Gateway', { status: 502 })),
      http.get(`${BASE}/shape`, () => HttpResponse.json({ detail: 'x' }, { status: 422 })),
      http.get(`${BASE}/empty`, () => new HttpResponse(null, { status: 500 })),
    )

    for (const [path, status] of [['/plain', 502], ['/shape', 422], ['/empty', 500]] as const) {
      const error = await catchError(apiRequest({ baseUrl: BASE, path, locale: 'id' }))
      expect(error.code).toBe('internal_error')
      expect(error.status).toBe(status)
    }
  })

  it('uses network_error with a null status when fetch rejects', async () => {
    server.use(http.get(`${BASE}/crew`, () => HttpResponse.error()))

    const error = await catchError(apiRequest({ baseUrl: BASE, path: '/crew', locale: 'id' }))
    expect(error.code).toBe('network_error')
    expect(error.status).toBeNull()
  })

  it('exposes retry_after_seconds from details, falling back to Retry-After', async () => {
    server.use(
      http.post(`${BASE}/body`, () =>
        HttpResponse.json(
          { error: { code: 'rate_limited', details: { retry_after_seconds: 42 } } },
          { status: 429, headers: { 'Retry-After': '7' } },
        ),
      ),
      http.post(`${BASE}/header`, () =>
        HttpResponse.json(
          { error: { code: 'rate_limited' } },
          { status: 429, headers: { 'Retry-After': '30' } },
        ),
      ),
    )

    const fromBody = await catchError(
      apiRequest({ baseUrl: BASE, path: '/body', method: 'POST', locale: 'id', json: { q: 'x' } }),
    )
    expect(getRetryAfterSeconds(fromBody)).toBe(42)

    const fromHeader = await catchError(
      apiRequest({ baseUrl: BASE, path: '/header', method: 'POST', locale: 'id', json: { q: 'x' } }),
    )
    expect(fromHeader.details).toEqual({ retry_after_seconds: 30 })
    expect(getRetryAfterSeconds(fromHeader)).toBe(30)
  })

  it('never puts the token in the error or the console', async () => {
    const token = 'secret-token-123'
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    )
    server.use(
      http.get(`${BASE}/events/e1/recap`, () =>
        HttpResponse.json({ error: { code: 'organizer_token_invalid' } }, { status: 403 }),
      ),
      http.get(`${BASE}/events/e1/promos`, () => HttpResponse.error()),
    )

    const errors = [
      await catchError(apiRequest({ baseUrl: BASE, path: '/events/e1/recap', locale: 'id', organizerToken: token })),
      await catchError(apiRequest({ baseUrl: BASE, path: '/events/e1/promos', locale: 'id', organizerToken: token })),
    ]

    expect(errors.map((e) => e.code)).toEqual(['organizer_token_invalid', 'network_error'])
    for (const error of errors) {
      expect(JSON.stringify({ ...error, message: error.message, stack: error.stack })).not.toContain(token)
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })
})

describe('helpers', () => {
  it('buildUrl joins base and path and skips empty query values', () => {
    expect(buildUrl('https://x.test/api/', '/series/a', { from: '2027-01-01', to: undefined, n: null }))
      .toBe('https://x.test/api/series/a?from=2027-01-01')
    expect(buildUrl('https://x.test', '/crew')).toBe('https://x.test/crew')
  })

  it('parseRetryAfter reads seconds and HTTP dates', () => {
    const now = Date.parse('2027-01-09T09:00:00Z')
    expect(parseRetryAfter('12', now)).toBe(12)
    expect(parseRetryAfter('Sat, 09 Jan 2027 09:00:30 GMT', now)).toBe(30)
    expect(parseRetryAfter('soon', now)).toBeNull()
    expect(parseRetryAfter(null, now)).toBeNull()
  })
})
