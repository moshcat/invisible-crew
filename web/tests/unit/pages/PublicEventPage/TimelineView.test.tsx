import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { applyLocale, formatDate, formatTime } from '../../../../src/i18n/index.ts'
import type { CrewConfig, TodayResponse } from '../../../../src/lib/api/contractTypes.ts'
import { CurrentCrewContext } from '../../../../src/lib/crew/crewContext.ts'
import { saveToken } from '../../../../src/lib/auth/tokenStore.ts'
import { todayQueryKey } from '../../../../src/lib/hooks/useToday.ts'
import { server } from '../../../support/server.ts'
import TimelineView from '../../../../src/pages/PublicEventPage/TimelineView.tsx'

// Light checks for task 7.1. The full example suite for the timeline is task 7.13.

const BASE = 'https://crew.test/timeline'
const TODAY_URL = `${BASE}/events/pemira-2026/today`

const config: CrewConfig = {
  name: 'alpha',
  displayName: 'Alpha',
  kind: 'program',
  default_locale: 'en',
  locales: ['id', 'en'],
  roles: [],
  plugins: [],
}

function today(overrides: Partial<TodayResponse> = {}): TodayResponse {
  return {
    slug: 'pemira-2026',
    kind: 'program',
    title: 'Pemilihan Raya Mahasiswa ITNR 2026',
    timezone: 'Asia/Makassar',
    date: '2026-12-10',
    now: '2026-12-10T15:10:00+08:00',
    status: 'live',
    sessions: [
      { id: 's_6', title: 'Jeda', start: '2026-12-10T14:15:00+08:00', end: '2026-12-10T14:25:00+08:00', location: 'Aula Gedung B lt. 3', state: 'done' },
      { id: 's_8', title: 'Segmen 3: pertanyaan audiens', start: '2026-12-10T15:05:00+08:00', end: '2026-12-10T15:35:00+08:00', location: 'Aula Gedung B lt. 3', state: 'live' },
      { id: 's_9', title: 'Pernyataan penutup', start: '2026-12-10T15:35:00+08:00', end: '2026-12-10T15:45:00+08:00', location: 'Aula Gedung B lt. 3', state: 'upcoming' },
    ],
    delay: { minutes: 15, plan: 'compress', applied_at: '2026-12-10T14:26:00+08:00' },
    next_date: null,
    ...overrides,
  }
}

function renderTimeline() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <CurrentCrewContext.Provider value={{ crew: 'alpha', baseUrl: BASE, config }}>
        <TimelineView slug="pemira-2026" />
      </CurrentCrewContext.Provider>
    </QueryClientProvider>,
  )
  return queryClient
}

beforeEach(() => {
  act(() => applyLocale('en'))
})

describe('Timeline_View', () => {
  it('shows each session with a text state label, its times and location, and the delay banner', async () => {
    const headers: Headers[] = []
    server.use(
      http.get(TODAY_URL, ({ request }) => {
        headers.push(request.headers)
        return HttpResponse.json(today())
      }),
    )
    saveToken('alpha', 'secret-token')
    const queryClient = renderTimeline()

    const rows = await screen.findAllByRole('listitem')
    expect(rows.map((row) => row.getAttribute('data-state'))).toEqual(['done', 'live', 'upcoming'])
    expect(within(rows[0]).getByText('Done')).toBeTruthy()
    expect(within(rows[1]).getByText('Live now')).toBeTruthy()
    expect(within(rows[2]).getByText('Upcoming')).toBeTruthy()
    expect(rows[1].getAttribute('aria-current')).toBe('time')
    expect(within(rows[1]).getByText('Segmen 3: pertanyaan audiens')).toBeTruthy()
    expect(rows[1].textContent).toContain(formatTime('2026-12-10T15:05:00+08:00', 'Asia/Makassar', 'en'))
    expect(rows[1].textContent).toContain('Aula Gedung B lt. 3')

    const banner = screen.getByTestId('delay-banner')
    expect(banner.textContent).toContain('The schedule is running 15 minutes late.')
    expect(banner.textContent).toContain('Plan: the remaining sessions are shortened.')
    expect(banner.textContent).toContain(`Applied at ${formatTime('2026-12-10T14:26:00+08:00', 'Asia/Makassar', 'en')}`)

    // Public endpoint: no token in the request or in the query key.
    expect(headers[0].get('X-Organizer-Token')).toBeNull()
    const keys = queryClient.getQueryCache().getAll().map((query) => query.queryKey)
    expect(keys).toEqual([[...todayQueryKey('alpha', 'pemira-2026')]])
    expect(JSON.stringify(keys)).not.toContain('secret-token')
  })

  it('shows the no-event message and the next date when status is none', async () => {
    server.use(
      http.get(TODAY_URL, () =>
        HttpResponse.json(today({ status: 'none', sessions: [], delay: null, next_date: '2026-12-17' })),
      ),
    )
    renderTimeline()
    expect(await screen.findByText('There is no event today.')).toBeTruthy()
    expect(screen.getByText(`Next event: ${formatDate('2026-12-17', undefined, 'en')}`)).toBeTruthy()
    expect(screen.queryByRole('listitem')).toBeNull()
  })

  it('shows the ended message above the sessions', async () => {
    server.use(http.get(TODAY_URL, () => HttpResponse.json(today({ status: 'ended', delay: null }))))
    renderTimeline()
    const ended = await screen.findByText("Today's event has ended.")
    const list = screen.getByRole('list')
    expect(ended.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByTestId('delay-banner')).toBeNull()
  })

  it('shows the translated not_found message', async () => {
    server.use(
      http.get(TODAY_URL, () => HttpResponse.json({ error: { code: 'not_found', message: 'nope' } }, { status: 404 })),
    )
    renderTimeline()
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('We could not find what you are looking for.')
  })

  it('keeps the last data and shows the could-not-refresh notice when a poll fails', async () => {
    let calls = 0
    server.use(
      http.get(TODAY_URL, () => {
        calls += 1
        if (calls === 1) return HttpResponse.json(today())
        return HttpResponse.json({ error: { code: 'internal_error' } }, { status: 500 })
      }),
    )
    const queryClient = renderTimeline()
    await screen.findByText('Segmen 3: pertanyaan audiens')

    await act(() => queryClient.refetchQueries({ queryKey: todayQueryKey('alpha', 'pemira-2026') }))

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(
        'Could not refresh the schedule. Showing the last loaded data.',
      ),
    )
    expect(screen.getByText('Segmen 3: pertanyaan audiens')).toBeTruthy()
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
  })
})
