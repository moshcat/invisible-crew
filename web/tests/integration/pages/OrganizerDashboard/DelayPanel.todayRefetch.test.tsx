// Regression: the Delay_Panel reads `now` from the shared `today` query for its
// countdown. It must not break that query's refetch, so after a delay is
// applied the Today column shows the new times instead of a stale-data notice.
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, render, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { applyLocale } from '../../../../src/i18n/index.ts'
import { getToday } from '../../../../src/lib/api/contractApi.ts'
import type { TodayResponse } from '../../../../src/lib/api/contractTypes.ts'
import { CurrentCrewContext } from '../../../../src/lib/crew/crewContext.ts'
import { todayQueryKey } from '../../../../src/lib/hooks/useToday.ts'
import DelayPanel from '../../../../src/pages/OrganizerDashboard/DelayPanel.tsx'
import { server } from '../../../support/server.ts'

const BASE = 'https://delay-today.test'
const SLUG = 'demo'

function today(start: string): TodayResponse {
  return {
    slug: SLUG, kind: 'program', title: 'Demo', timezone: 'Asia/Makassar', date: '2026-12-10',
    now: '2026-12-10T14:30:00+08:00', status: 'live', delay: null, next_date: null,
    sessions: [{ id: 's1', title: 'Session', start, end: '2026-12-10T16:00:00+08:00', location: '', state: 'upcoming' }],
  }
}

function TodayProbe() {
  const ctx = { crew: 'alpha', baseUrl: BASE, locale: 'en' as const }
  const q = useQuery({ queryKey: todayQueryKey('alpha', SLUG), queryFn: ({ signal }) => getToday({ ...ctx, signal }, SLUG) })
  return <p data-testid="start" data-error={q.isRefetchError ? 'yes' : 'no'}>{q.data?.sessions[0]?.start ?? ''}</p>
}

describe('Delay_Panel and the shared today query', () => {
  it('lets the today query refetch after it is invalidated', async () => {
    act(() => applyLocale('en'))
    let start = '2026-12-10T14:25:00+08:00'
    server.use(http.get(`${BASE}/events/${SLUG}/today`, () => HttpResponse.json(today(start))))
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { getByTestId } = render(
      <QueryClientProvider client={client}>
        <CurrentCrewContext.Provider value={{ crew: 'alpha', baseUrl: BASE, config: { name: 'alpha', displayName: 'Alpha', kind: 'program', default_locale: 'en', locales: ['en'], roles: ['timekeeper'], plugins: [] } }}>
          <TodayProbe />
          <DelayPanel slug={SLUG} />
        </CurrentCrewContext.Provider>
      </QueryClientProvider>,
    )
    await waitFor(() => expect(getByTestId('start').textContent).toBe('2026-12-10T14:25:00+08:00'))

    start = '2026-12-10T14:37:00+08:00'
    await act(() => client.invalidateQueries({ queryKey: todayQueryKey('alpha', SLUG) }))

    await waitFor(() => expect(getByTestId('start').textContent).toBe('2026-12-10T14:37:00+08:00'))
    expect(getByTestId('start').getAttribute('data-error')).toBe('no')
  })
})