import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { server } from '../../../support/server.ts'
import type { ApiContext } from '../../../../src/lib/api/contractApi.ts'
import * as api from '../../../../src/lib/api/contractApi.ts'
import { saveToken } from '../../../../src/lib/auth/tokenStore.ts'

const BASE = 'https://crew-a.test/api'
const OTHER_BASE = 'https://crew-b.test'
const ctx: ApiContext = { crew: 'crew-a', baseUrl: BASE, locale: 'id' }

type Seen = { method: string; url: string; token: string | null; lang: string | null; body: string }

function recordAll(): Seen[] {
  const seen: Seen[] = []
  server.use(
    http.all(`${BASE}/*`, async ({ request }) => {
      seen.push({
        method: request.method,
        url: request.url,
        token: request.headers.get('X-Organizer-Token'),
        lang: request.headers.get('Accept-Language'),
        body: request.method === 'GET' ? '' : await request.text(),
      })
      return HttpResponse.json({})
    }),
  )
  return seen
}

const cases: [string, 'GET' | 'POST', string, boolean, () => Promise<unknown>][] = [
  ['getCrewConfig', 'GET', '/crew', false, () => api.getCrewConfig(ctx)],
  ['postSeries', 'POST', '/series', true, () => api.postSeries(ctx, {} as never)],
  ['getSeries', 'GET', '/series/s1?from=2027-01-01', false, () => api.getSeries(ctx, 's1', { from: '2027-01-01' })],
  ['postSeriesException', 'POST', '/series/s1/exceptions', true, () =>
    api.postSeriesException(ctx, 's1', { date: '2027-02-13', action: 'skip', confirm: false })],
  ['getRoster', 'GET', '/series/s1/roster', false, () => api.getRoster(ctx, 's1')],
  ['postRoster', 'POST', '/series/s1/roster', true, () => api.postRoster(ctx, 's1', { role: 'mentor', members: [] })],
  ['postRosterSwap', 'POST', '/series/s1/roster/swap', true, () =>
    api.postRosterSwap(ctx, 's1', { dates: ['2027-01-16', '2027-01-30'] })],
  ['postProgramCorrection', 'POST', '/programs/p1/draft', true, () =>
    api.postProgramCorrection(ctx, 'p1', { correction: 'x' })],
  ['postProgramConfirm', 'POST', '/programs/p1/confirm', true, () => api.postProgramConfirm(ctx, 'p1', { revision: 2 })],
  ['getHandover', 'GET', '/programs/p1/handover', true, () => api.getHandover(ctx, 'p1')],
  ['getToday', 'GET', '/events/e1/today', false, () => api.getToday(ctx, 'e1')],
  ['postDelayPreview', 'POST', '/events/e1/delay', true, () => api.postDelayPreview(ctx, 'e1', { minutes: 15 })],
  ['postDelayApply', 'POST', '/events/e1/delay/apply', true, () => api.postDelayApply(ctx, 'e1', { plan: 'shift' })],
  ['getAnnouncements', 'GET', '/events/e1/announcements?since=2027-01-09T09%3A00%3A00%2B08%3A00', false, () =>
    api.getAnnouncements(ctx, 'e1', { since: '2027-01-09T09:00:00+08:00' })],
  ['postAsk', 'POST', '/events/e1/ask', false, () => api.postAsk(ctx, 'e1', { q: 'x' })],
  ['getQuestion', 'GET', '/questions/q_1', false, () => api.getQuestion(ctx, 'q_1')],
  ['getEventQuestions', 'GET', '/events/e1/questions?status=pending', true, () =>
    api.getEventQuestions(ctx, 'e1', { status: 'pending' })],
  ['postQuestionAnswer', 'POST', '/questions/q_1/answer', true, () =>
    api.postQuestionAnswer(ctx, 'q_1', { answer: 'a', add_to_faq: false })],
  ['getCheckinCode', 'GET', '/events/e1/checkin-code', true, () => api.getCheckinCode(ctx, 'e1')],
  ['postCheckin', 'POST', '/events/e1/checkin', false, () => api.postCheckin(ctx, 'e1', { name: 'n', code: 'c' })],
  ['getPromos', 'GET', '/events/e1/promos', true, () => api.getPromos(ctx, 'e1')],
  ['getPromoMedia', 'GET', '/promos/pr_1/media', true, () => api.getPromoMedia(ctx, 'pr_1')],
  ['postPromoApprove', 'POST', '/promos/pr_1/approve', true, () => api.postPromoApprove(ctx, 'pr_1')],
  ['postPromoReject', 'POST', '/promos/pr_1/reject', true, () => api.postPromoReject(ctx, 'pr_1', { reason: 'r' })],
  ['getRecap', 'GET', '/events/e1/recap', true, () => api.getRecap(ctx, 'e1')],
  ['postLesson', 'POST', '/events/e1/lessons', true, () => api.postLesson(ctx, 'e1', { text: 't' })],
]

describe('contract endpoint wrappers', () => {
  beforeEach(() => {
    saveToken('crew-a', 'tok-a')
    saveToken('crew-b', 'tok-b')
  })

  it.each(cases)('%s sends %s %s with the right token rule', async (_name, method, path, isOrganizer, call) => {
    const seen = recordAll()
    await call()

    expect(seen).toHaveLength(1)
    expect(seen[0].method).toBe(method)
    expect(seen[0].url).toBe(`${BASE}${path}`)
    expect(seen[0].lang).toBe('id')
    expect(seen[0].token).toBe(isOrganizer ? 'tok-a' : null)
  })

  it('sends an empty object for promo approve and encodes path segments', async () => {
    const seen = recordAll()
    await api.postPromoApprove(ctx, 'pr 1/x')
    expect(seen[0].url).toBe(`${BASE}/promos/pr%201%2Fx/approve`)
    expect(seen[0].body).toBe('{}')
  })

  it('sends organizer calls without a token header when none is saved', async () => {
    const seen = recordAll()
    await api.getRecap({ ...ctx, crew: 'crew-without-token' }, 'e1')
    expect(seen[0].token).toBeNull()
  })

  it('sends a request only to the base URL of the given crew', async () => {
    let otherHits = 0
    server.use(
      http.get(`${OTHER_BASE}/crew`, ({ request }) => {
        otherHits += 1
        return HttpResponse.json({ token: request.headers.get('X-Organizer-Token') })
      }),
    )
    const seen = recordAll()

    await api.getCrewConfig(ctx)
    expect(seen).toHaveLength(1)
    expect(otherHits).toBe(0)

    await api.getCrewConfig({ crew: 'crew-b', baseUrl: OTHER_BASE, locale: 'en' })
    expect(seen).toHaveLength(1)
    expect(otherHits).toBe(1)
  })

  it('calendarUrl builds the subscribe link with lang', () => {
    expect(api.calendarUrl(ctx, 'kelas-web-dasar', 'en')).toBe(
      `${BASE}/events/kelas-web-dasar/calendar.ics?lang=en`,
    )
  })
})
