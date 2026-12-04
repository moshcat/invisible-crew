// End-to-end token flow (task 8.4, Requirements 22.7, 22.9): opening an organizer link
// removes `t` from the address, keeps the token in sessionStorage and sends it as
// X-Organizer-Token, and the token never reaches localStorage, the console or the DOM.
import { QueryClient } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AppShell from '../../../../src/AppShell.tsx'
import { applyLocale } from '../../../../src/i18n/index.ts'
import type { CrewConfig } from '../../../../src/lib/api/contractTypes.ts'
import { server } from '../../../support/server.ts'

const BASE = 'https://alpha.test'
const CREWS = JSON.stringify({ alpha: BASE })
const TOKEN = 'tok_SECRET-9f8e7d6c'

const config: CrewConfig = {
  name: 'alpha',
  displayName: 'Alpha Crew',
  kind: 'series',
  default_locale: 'en',
  locales: ['id', 'en'],
  roles: ['concierge'],
  plugins: [],
}

type Seen = { path: string; token: string | null }

let seen: Seen[] = []
let search = ''

function LocationProbe() {
  search = useLocation().search
  return null
}

function renderOrganizer(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocationProbe />
      <AppShell crews={CREWS} queryClient={queryClient} />
    </MemoryRouter>,
  )
}

const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => ({
  method,
  spy: vi.spyOn(console, method),
}))

beforeEach(() => {
  act(() => applyLocale('en'))
  seen = []
  search = ''
  for (const { spy } of consoleSpies) spy.mockClear()
  server.use(
    http.get(`${BASE}/crew`, () => HttpResponse.json(config)),
    // The dashboard's "Today" column reads the public timeline.
    http.get(`${BASE}/events/demo/today`, () =>
      HttpResponse.json({
        slug: 'demo',
        kind: 'series',
        title: 'Demo',
        timezone: 'Asia/Makassar',
        date: '2027-01-16',
        now: '2027-01-16T09:00:00+08:00',
        status: 'none',
        sessions: [],
        delay: null,
        next_date: null,
      }),
    ),
    http.get(`${BASE}/events/demo/questions`, ({ request }) => {
      seen.push({ path: new URL(request.url).pathname, token: request.headers.get('X-Organizer-Token') })
      return HttpResponse.json({ questions: [] })
    }),
  )
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('organizer token flow', () => {
  it('removes t, keeps other parameters, stores the token in sessionStorage and sends the header', async () => {
    renderOrganizer(`/alpha/o/demo?t=${TOKEN}&keep=1`)

    await screen.findByText('No questions are waiting for an answer.')

    expect(search).toBe('?keep=1')
    expect(sessionStorage.getItem('organizer_token:alpha')).toBe(TOKEN)
    const questionRequests = seen.filter((r) => r.path === '/events/demo/questions')
    expect(questionRequests.length).toBeGreaterThan(0)
    for (const request of questionRequests) expect(request.token).toBe(TOKEN)
  })

  it('never puts the token in localStorage, the console or the DOM', async () => {
    renderOrganizer(`/alpha/o/demo?t=${TOKEN}`)

    await screen.findByText('No questions are waiting for an answer.')
    await waitFor(() => expect(search).toBe(''))

    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!
      expect(key).not.toContain(TOKEN)
      expect(localStorage.getItem(key)).not.toContain(TOKEN)
    }
    for (const { spy } of consoleSpies) {
      for (const call of spy.mock.calls) {
        expect(call.map((arg) => String(arg)).join(' ')).not.toContain(TOKEN)
      }
    }
    expect(document.documentElement.outerHTML).not.toContain(TOKEN)
    expect(document.title).not.toContain(TOKEN)
  })

  it('shows the "link needed" screen and sends no organizer request without a saved token', async () => {
    renderOrganizer('/alpha/o/demo')

    expect(await screen.findByTestId('token-gate-needed')).toBeTruthy()
    expect(seen).toEqual([])
  })
})
