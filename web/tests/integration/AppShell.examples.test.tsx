import { QueryClient } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AppShell from '../../src/AppShell.tsx'
import { applyLocale } from '../../src/i18n/index.ts'
import type { CrewConfig } from '../../src/lib/api/contractTypes.ts'
import { server } from '../support/server.ts'

// Example tests for the shell (task 4.3). Requirements 1.2, 1.3, 1.5, 1.7, 1.10.
// Every request goes to a base URL owned by this file, through explicit
// `server.use` overrides, so the tests never depend on default handlers.

const ALPHA = 'https://crew.test/alpha'
const BETA = 'https://crew.test/beta'
const CREWS = JSON.stringify({ alpha: ALPHA, beta: BETA, 'tim-gamma': 'http://gamma.crew.test:8080' })

function config(displayName: string, name = 'alpha'): CrewConfig {
  return {
    name,
    displayName,
    kind: 'series',
    default_locale: 'en',
    locales: ['id', 'en'],
    roles: [],
    plugins: [],
  }
}

/** Renders the shell at `path`. Pass `crews` explicitly (even `undefined`) to override `CREWS`. */
function renderAt(path: string, ...rest: [crews?: string | undefined]) {
  const crews = rest.length === 0 ? CREWS : rest[0]
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell crews={crews} queryClient={queryClient} />
    </MemoryRouter>,
  )
}

/** Records the URL of every request that reaches the network layer. */
function recordAllRequests(): string[] {
  const seen: string[] = []
  server.use(
    http.all('*', ({ request }) => {
      seen.push(request.url)
      return HttpResponse.json({ error: { code: 'not_found' } }, { status: 404 })
    }),
  )
  return seen
}

function heading() {
  return screen.getByRole('heading', { level: 1 })
}

beforeEach(() => {
  act(() => applyLocale('en'))
  // ConfigErrorPage logs the parse reason in dev; keep test output clean.
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Crew_Picker (Requirement 1.3)', () => {
  it('lists every crew of the registry, in order, as a link to /:crew', () => {
    renderAt('/')
    const links = within(screen.getByRole('list')).getAllByRole('link')
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['alpha', '/alpha'],
      ['beta', '/beta'],
      ['tim-gamma', '/tim-gamma'],
    ])
  })

  it('opens the crew route when a link is clicked and shows that crew displayName', async () => {
    server.use(http.get(`${BETA}/crew`, () => HttpResponse.json(config('Beta Study Group', 'beta'))))
    renderAt('/')
    await userEvent.click(screen.getByRole('link', { name: 'beta' }))
    expect((await screen.findByRole('heading', { level: 1, name: 'Beta Study Group' })).textContent).toBe(
      'Beta Study Group',
    )
    expect(screen.getByText('Open the event link you received from the organizers.')).toBeTruthy()
  })

  it('shows the empty message when the registry has no crews', () => {
    renderAt('/', '{}')
    expect(heading().textContent).toBe('Choose a crew')
    expect(screen.getByText('No crews are configured yet.')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
  })
})

describe('configuration error page (Requirement 1.2)', () => {
  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['not JSON', '{alpha:'],
    ['an array', JSON.stringify([ALPHA])],
    ['a non-http URL', JSON.stringify({ alpha: 'ftp://crew.test' })],
    ['a relative URL', JSON.stringify({ alpha: '/api' })],
    ['a non-string value', JSON.stringify({ alpha: 42 })],
  ])('replaces the whole app when VITE_CREWS is %s', (_label, crews) => {
    const seen = recordAllRequests()
    renderAt('/alpha', crews)
    expect(heading().textContent).toBe('App configuration error')
    expect(screen.getByRole('alert').textContent).toBe(
      'The crew list (VITE_CREWS) is missing or invalid. Contact the site operator.',
    )
    expect(screen.queryByRole('link')).toBeNull()
    expect(seen).toEqual([])
  })

  it('is translated into Indonesian', () => {
    act(() => applyLocale('id'))
    renderAt('/', 'not json')
    expect(heading().textContent).toBe('Konfigurasi aplikasi bermasalah')
  })
})

describe('crew-not-found page (Requirement 1.5)', () => {
  it.each(['/unknown', '/unknown/e/demo', '/unknown/o/demo', '/Alpha'])(
    'shows the page for %s without sending any request',
    (path) => {
      const seen = recordAllRequests()
      renderAt(path)
      expect(heading().textContent).toBe('Crew not found')
      expect(screen.getByText('There is no crew with this name.')).toBeTruthy()
      expect(screen.getByRole('link', { name: 'Back to the crew list' }).getAttribute('href')).toBe('/')
      expect(seen).toEqual([])
    },
  )

  it('does not treat inherited object keys as crew names', () => {
    const seen = recordAllRequests()
    renderAt('/constructor')
    expect(heading().textContent).toBe('Crew not found')
    expect(seen).toEqual([])
  })

  it('goes back to the Crew_Picker from the link', async () => {
    renderAt('/unknown')
    await userEvent.click(screen.getByRole('link', { name: 'Back to the crew list' }))
    expect(heading().textContent).toBe('Choose a crew')
  })

  it('is translated into Indonesian', () => {
    act(() => applyLocale('id'))
    renderAt('/unknown')
    expect(heading().textContent).toBe('Crew tidak ditemukan')
    expect(screen.getByRole('link', { name: 'Kembali ke daftar crew' }).getAttribute('href')).toBe('/')
  })
})

describe('displayName heading (Requirement 1.10)', () => {
  it('shows displayName from the GET /crew of the crew in the URL', async () => {
    const seen: string[] = []
    server.use(
      http.get(`${ALPHA}/crew`, ({ request }) => {
        seen.push(request.url)
        return HttpResponse.json(config('Pemilihan Ketua BEM 2026'))
      }),
      http.get(`${BETA}/crew`, () => HttpResponse.json(config('Wrong Crew', 'beta'))),
    )
    renderAt('/alpha')
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Pemilihan Ketua BEM 2026')
    expect(seen).toEqual([`${ALPHA}/crew`])
  })
})

describe('GET /crew failure and retry (Requirement 1.7)', () => {
  it('shows the translated error with a retry button, and retrying loads the heading', async () => {
    let calls = 0
    server.use(
      http.get(`${ALPHA}/crew`, () => {
        calls += 1
        if (calls === 1) {
          return HttpResponse.json({ error: { code: 'internal_error', message: 'boom' } }, { status: 500 })
        }
        return HttpResponse.json(config('Alpha Crew'))
      }),
      // The Public_Event_Page's Timeline_View loads this once the crew loads; `not_found` has no retry button.
      http.get(`${ALPHA}/events/demo/today`, () =>
        HttpResponse.json({ error: { code: 'not_found' } }, { status: 404 }),
      ),
      // The Announcement_Feed loads this too; an empty list adds no alert or retry button.
      http.get(`${ALPHA}/events/demo/announcements`, () => HttpResponse.json({ announcements: [] })),
      // The crew is `kind: 'series'`, so SeriesOccurrences loads this; `not_found` has no retry button.
      http.get(`${ALPHA}/series/demo`, () => HttpResponse.json({ error: { code: 'not_found' } }, { status: 404 })),
    )
    renderAt('/alpha/e/demo')

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Something went wrong on the server. Try again later.')
    expect(alert.textContent).not.toContain('boom')
    expect(screen.queryByRole('heading', { level: 1, name: 'Alpha Crew' })).toBeNull()

    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }))

    expect((await screen.findByRole('heading', { level: 1, name: 'Alpha Crew' })).textContent).toBe('Alpha Crew')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(calls).toBe(2)
  })

  it('shows the network error message when the server cannot be reached', async () => {
    server.use(http.get(`${ALPHA}/crew`, () => HttpResponse.error()))
    renderAt('/alpha')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(
      'Could not reach the server. Check your internet connection and try again.',
    )
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('shows the message for the Error_Code of a 4xx response', async () => {
    server.use(
      http.get(`${ALPHA}/crew`, () =>
        HttpResponse.json({ error: { code: 'rate_limited', message: 'slow down' } }, { status: 429 }),
      ),
    )
    renderAt('/alpha')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Too many requests. Wait a moment and try again.')
  })

  it('keeps showing the error with a retry button when the retry fails too', async () => {
    let calls = 0
    server.use(
      http.get(`${ALPHA}/crew`, () => {
        calls += 1
        return HttpResponse.error()
      }),
    )
    renderAt('/alpha')
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(calls).toBe(2))
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('Could not reach the server.')
  })
})
