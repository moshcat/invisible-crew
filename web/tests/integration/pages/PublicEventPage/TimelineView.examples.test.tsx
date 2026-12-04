import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyLocale, formatDate, formatTime } from '../../../../src/i18n/index.ts'
import type { CrewConfig, TodayResponse } from '../../../../src/lib/api/contractTypes.ts'
import { CurrentCrewContext } from '../../../../src/lib/crew/crewContext.ts'
import { TODAY_POLL_INTERVAL_MS, todayQueryKey } from '../../../../src/lib/hooks/useToday.ts'
import { server } from '../../../support/server.ts'
import TimelineView from '../../../../src/pages/PublicEventPage/TimelineView.tsx'

// Example tests for the Timeline_View (task 7.13, Requirements 5.2 to 5.8).
// TimelineView.test.tsx holds the light English checks from task 7.1; this file
// covers the other cases: Indonesian labels, the `shift` plan, `none` without a
// next date, `ended` with a delay, retry behaviour of errors, recovery from a
// stale notice and the 30-second poll.

const BASE = 'https://crew.test/timeline-examples'
const SLUG = 'pemira-2026'
const TODAY_URL = `${BASE}/events/${SLUG}/today`
const TZ = 'Asia/Makassar'

const config: CrewConfig = {
  name: 'alpha',
  displayName: 'Alpha',
  kind: 'program',
  default_locale: 'id',
  locales: ['id', 'en'],
  roles: [],
  plugins: [],
}

function today(overrides: Partial<TodayResponse> = {}): TodayResponse {
  return {
    slug: SLUG,
    kind: 'program',
    title: 'Pemilihan Raya Mahasiswa ITNR 2026',
    timezone: TZ,
    date: '2026-12-10',
    now: '2026-12-10T13:10:00+08:00',
    status: 'live',
    sessions: [
      { id: 's_1', title: 'Registrasi peserta', start: '2026-12-10T12:30:00+08:00', end: '2026-12-10T13:00:00+08:00', location: 'Lobi Gedung B', state: 'done' },
      { id: 's_2', title: 'Pembukaan', start: '2026-12-10T13:00:00+08:00', end: '2026-12-10T13:20:00+08:00', location: 'Aula Gedung B lt. 3', state: 'live' },
      { id: 's_3', title: 'Segmen 1: visi dan misi', start: '2026-12-10T13:20:00+08:00', end: '2026-12-10T14:00:00+08:00', location: '', state: 'upcoming' },
    ],
    delay: null,
    next_date: null,
    ...overrides,
  }
}

function renderTimeline() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <CurrentCrewContext.Provider value={{ crew: 'alpha', baseUrl: BASE, config }}>
        <TimelineView slug={SLUG} />
      </CurrentCrewContext.Provider>
    </QueryClientProvider>,
  )
  return queryClient
}

function refetch(queryClient: QueryClient) {
  return act(() => queryClient.refetchQueries({ queryKey: todayQueryKey('alpha', SLUG) }))
}

beforeEach(() => {
  act(() => applyLocale('id'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Timeline_View examples', () => {
  it('marks done, live and upcoming with three different text labels (5.3)', async () => {
    server.use(http.get(TODAY_URL, () => HttpResponse.json(today())))
    renderTimeline()

    const rows = await screen.findAllByRole('listitem')
    const labels = ['Selesai', 'Sedang berlangsung', 'Akan datang']
    rows.forEach((row, i) => expect(within(row).getByText(labels[i])).toBeTruthy())
    expect(new Set(labels).size).toBe(3)

    // Title, start and end time of a session.
    expect(within(rows[0]).getByText('Registrasi peserta')).toBeTruthy()
    expect(rows[0].textContent).toContain(
      `${formatTime('2026-12-10T12:30:00+08:00', TZ, 'id')}–${formatTime('2026-12-10T13:00:00+08:00', TZ, 'id')}`,
    )
    expect(rows[0].textContent).toContain('Lobi Gedung B')
    // An empty location adds no location line.
    expect(within(rows[2]).queryByText('Lokasi:', { exact: false })).toBeNull()
    // Only the live session is the current one.
    expect(rows.map((row) => row.getAttribute('aria-current'))).toEqual([null, 'time', null])
    // No delay, so no banner.
    expect(screen.queryByTestId('delay-banner')).toBeNull()
  })

  it('shows the delay banner with the minutes, the shift plan and the applied time (5.4)', async () => {
    server.use(
      http.get(TODAY_URL, () =>
        HttpResponse.json(today({ delay: { minutes: 10, plan: 'shift', applied_at: '2026-12-10T13:05:00+08:00' } })),
      ),
    )
    renderTimeline()

    const banner = await screen.findByTestId('delay-banner')
    expect(within(banner).getByText('Jadwal mundur 10 menit.')).toBeTruthy()
    expect(within(banner).getByText('Rencana: sesi berikutnya digeser.')).toBeTruthy()
    expect(
      within(banner).getByText(`Diterapkan pukul ${formatTime('2026-12-10T13:05:00+08:00', TZ, 'id')}`),
    ).toBeTruthy()
  })

  it('shows the no-event message with the next date formatted with Intl (5.5)', async () => {
    server.use(
      http.get(TODAY_URL, () =>
        HttpResponse.json(today({ status: 'none', sessions: [], next_date: '2026-12-17' })),
      ),
    )
    renderTimeline()

    expect(await screen.findByText('Tidak ada acara hari ini.')).toBeTruthy()
    const next = screen.getByText(`Acara berikutnya: ${formatDate('2026-12-17', undefined, 'id')}`)
    // The Intl output names the calendar day in Indonesian, with no timezone shift,
    // and the raw ISO string is not shown.
    expect(next.textContent).toMatch(/Kamis, 17 Desember 2026/)
    expect(screen.queryByText(/2026-12-17/)).toBeNull()
  })

  it('shows only the no-event message when status is none and next_date is null (5.5)', async () => {
    server.use(http.get(TODAY_URL, () => HttpResponse.json(today({ status: 'none', sessions: [], next_date: null }))))
    renderTimeline()

    expect(await screen.findByText('Tidak ada acara hari ini.')).toBeTruthy()
    expect(screen.queryByText(/Acara berikutnya/)).toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('shows the ended message above the delay banner and the sessions (5.6)', async () => {
    const sessions = today().sessions.map((s) => ({ ...s, state: 'done' as const }))
    server.use(
      http.get(TODAY_URL, () =>
        HttpResponse.json(
          today({
            status: 'ended',
            sessions,
            delay: { minutes: 5, plan: 'compress', applied_at: '2026-12-10T13:05:00+08:00' },
          }),
        ),
      ),
    )
    renderTimeline()

    const ended = await screen.findByText('Acara hari ini sudah selesai.')
    const banner = screen.getByTestId('delay-banner')
    const list = screen.getByRole('list')
    expect(ended.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(ended.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(list).getAllByText('Selesai')).toHaveLength(3)
  })

  it('shows the translated not_found message without a retry button (5.7)', async () => {
    let calls = 0
    server.use(
      http.get(TODAY_URL, () => {
        calls += 1
        return HttpResponse.json({ error: { code: 'not_found', message: 'Unknown slug' } }, { status: 404 })
      }),
    )
    renderTimeline()

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('Data yang dicari tidak ditemukan.')
    // The server message is never shown as prose.
    expect(alert.textContent).not.toContain('Unknown slug')
    expect(within(alert).queryByRole('button')).toBeNull()
    expect(calls).toBe(1)
  })

  it('offers a retry for a first-load error that is not not_found', async () => {
    let calls = 0
    server.use(
      http.get(TODAY_URL, () => {
        calls += 1
        if (calls === 1) return HttpResponse.json({ error: { code: 'internal_error' } }, { status: 500 })
        return HttpResponse.json(today())
      }),
    )
    renderTimeline()

    const alert = await screen.findByRole('alert')
    fireEvent.click(within(alert).getByRole('button', { name: 'Coba lagi' }))
    expect(await screen.findByText('Pembukaan')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(calls).toBe(2)
  })

  it('keeps the last data with the stale notice after a failed poll and clears it after a good one (5.8)', async () => {
    let calls = 0
    server.use(
      http.get(TODAY_URL, () => {
        calls += 1
        if (calls === 2) return HttpResponse.error()
        if (calls === 3) {
          return HttpResponse.json(
            today({ delay: { minutes: 20, plan: 'shift', applied_at: '2026-12-10T13:15:00+08:00' } }),
          )
        }
        return HttpResponse.json(today())
      }),
    )
    const queryClient = renderTimeline()
    await screen.findByText('Pembukaan')

    // A network failure on a poll keeps the sessions on screen.
    await refetch(queryClient)
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(
        'Jadwal tidak bisa diperbarui. Yang tampil adalah data terakhir.',
      ),
    )
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.queryByRole('alert')).toBeNull()

    // The next successful poll shows the new data and removes the notice.
    await refetch(queryClient)
    expect(await screen.findByText('Jadwal mundur 20 menit.')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('polls GET /events/{slug}/today every 30 seconds (5.2)', async () => {
    expect(TODAY_POLL_INTERVAL_MS).toBe(30_000)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let calls = 0
    server.use(
      http.get(TODAY_URL, () => {
        calls += 1
        return HttpResponse.json(today())
      }),
    )
    renderTimeline()
    await screen.findByText('Pembukaan')
    expect(calls).toBe(1)

    await act(() => vi.advanceTimersByTimeAsync(TODAY_POLL_INTERVAL_MS - 2_000))
    expect(calls).toBe(1)

    await act(() => vi.advanceTimersByTimeAsync(2_000))
    await waitFor(() => expect(calls).toBe(2))

    await act(() => vi.advanceTimersByTimeAsync(TODAY_POLL_INTERVAL_MS))
    await waitFor(() => expect(calls).toBe(3))
  })
})
