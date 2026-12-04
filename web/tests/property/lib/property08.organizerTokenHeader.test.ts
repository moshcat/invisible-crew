// Feature: web, Property 8: Organizer token header presence matches the organizer flag
// **Validates: Requirements 3.8, 3.9, 9.5**
//
// `fetch` is stubbed so each run reads the exact headers the API_Client hands to
// the network, without a server round trip. `uploadProgram` is left out on
// purpose: multipart bodies hang under jsdom (covered by apiClient.multipart.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { apiRequest, type QueryValue, type ResponseType } from '../../../src/lib/api/apiClient.ts'
import type { ApiContext } from '../../../src/lib/api/contractApi.ts'
import * as api from '../../../src/lib/api/contractApi.ts'
import { saveToken } from '../../../src/lib/auth/tokenStore.ts'

const BASE = 'https://crew.test/api'

type Sent = { url: string; headers: Headers }

let sent: Sent[] = []

beforeEach(() => {
  sent = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ url: String(input), headers: new Headers(init?.headers) })
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

// A real header value: visible ASCII, no surrounding whitespace, never empty.
const token = fc.stringMatching(/^[\x21-\x7e]{1,64}$/)

const locale = fc.constantFrom('id' as const, 'en' as const)

const pathSegment = fc.string({ minLength: 1, maxLength: 12 }).map(encodeURIComponent)

const requestConfig = fc.record({
  locale,
  path: fc.array(pathSegment, { minLength: 1, maxLength: 4 }).map((parts) => `/${parts.join('/')}`),
  method: fc.constantFrom(undefined, 'GET' as const, 'POST' as const),
  query: fc.option(
    fc.dictionary(
      fc.string({ minLength: 1, maxLength: 8 }),
      fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null), fc.constant(undefined)) as fc.Arbitrary<QueryValue>,
      { maxKeys: 4 },
    ),
    { nil: undefined },
  ),
  json: fc.option(fc.jsonValue(), { nil: undefined }),
  responseType: fc.constantFrom<ResponseType | undefined>(undefined, 'json', 'text', 'blob'),
})

describe('Property 8: X-Organizer-Token presence', () => {
  it('apiRequest sends the header equal to the token if and only if the request is Organizer', async () => {
    await fc.assert(
      fc.asyncProperty(requestConfig, token, fc.boolean(), async (config, tok, isOrganizer) => {
        sent = []
        await apiRequest<unknown>({
          baseUrl: BASE,
          ...config,
          ...(isOrganizer ? { organizerToken: tok } : {}),
        })

        expect(sent).toHaveLength(1)
        const header = sent[0].headers.get('X-Organizer-Token')
        expect(header).toBe(isOrganizer ? tok : null)
      }),
      { numRuns: 200 },
    )
  })

  // Every wrapper except uploadProgram, with its Organizer/Public flag from docs/api.md.
  const wrappers: [string, boolean, (ctx: ApiContext, id: string) => Promise<unknown>][] = [
    ['getCrewConfig', false, (ctx) => api.getCrewConfig(ctx)],
    ['postSeries', true, (ctx) => api.postSeries(ctx, {} as never)],
    ['getSeries', false, (ctx, id) => api.getSeries(ctx, id)],
    ['postSeriesException', true, (ctx, id) =>
      api.postSeriesException(ctx, id, { date: '2027-02-13', action: 'skip', confirm: false })],
    ['getRoster', false, (ctx, id) => api.getRoster(ctx, id)],
    ['postRoster', true, (ctx, id) => api.postRoster(ctx, id, { role: 'mentor', members: [] })],
    ['postRosterSwap', true, (ctx, id) => api.postRosterSwap(ctx, id, { dates: ['2027-01-16', '2027-01-30'] })],
    ['postProgramCorrection', true, (ctx, id) => api.postProgramCorrection(ctx, id, { correction: 'x' })],
    ['postProgramConfirm', true, (ctx, id) => api.postProgramConfirm(ctx, id, { revision: 1 })],
    ['getHandover', true, (ctx, id) => api.getHandover(ctx, id)],
    ['getToday', false, (ctx, id) => api.getToday(ctx, id)],
    ['postDelayPreview', true, (ctx, id) => api.postDelayPreview(ctx, id, { minutes: 15 })],
    ['postDelayApply', true, (ctx, id) => api.postDelayApply(ctx, id, { plan: 'shift' })],
    ['getAnnouncements', false, (ctx, id) => api.getAnnouncements(ctx, id)],
    ['postAsk', false, (ctx, id) => api.postAsk(ctx, id, { q: 'x' })],
    ['getQuestion', false, (ctx, id) => api.getQuestion(ctx, id)],
    ['getEventQuestions', true, (ctx, id) => api.getEventQuestions(ctx, id)],
    ['postQuestionAnswer', true, (ctx, id) => api.postQuestionAnswer(ctx, id, { answer: 'a', add_to_faq: false })],
    ['getCheckinCode', true, (ctx, id) => api.getCheckinCode(ctx, id)],
    ['postCheckin', false, (ctx, id) => api.postCheckin(ctx, id, { name: 'n', code: 'c' })],
    ['getPromos', true, (ctx, id) => api.getPromos(ctx, id)],
    ['getPromoMedia', true, (ctx, id) => api.getPromoMedia(ctx, id)],
    ['postPromoApprove', true, (ctx, id) => api.postPromoApprove(ctx, id)],
    ['postPromoReject', true, (ctx, id) => api.postPromoReject(ctx, id)],
    ['getRecap', true, (ctx, id) => api.getRecap(ctx, id)],
    ['postLesson', true, (ctx, id) => api.postLesson(ctx, id, { text: 't' })],
  ]

  it('wrappers send the saved token only on Organizer endpoints, never on Public ones', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...wrappers),
        fc.string({ minLength: 1, maxLength: 16 }),
        fc.string({ minLength: 1, maxLength: 16 }),
        locale,
        token,
        fc.boolean(),
        async ([, isOrganizer, call], crew, id, loc, tok, tokenSaved) => {
          sent = []
          sessionStorage.clear()
          if (tokenSaved) saveToken(crew, tok)

          await call({ crew, baseUrl: BASE, locale: loc }, id)

          expect(sent).toHaveLength(1)
          const header = sent[0].headers.get('X-Organizer-Token')
          expect(header).toBe(isOrganizer && tokenSaved ? tok : null)
        },
      ),
      { numRuns: 300 },
    )
  })
})
