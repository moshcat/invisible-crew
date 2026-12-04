import { QueryClient } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import AppShell from '../../src/AppShell.tsx'
import { applyLocale } from '../../src/i18n/index.ts'
import type { CrewConfig } from '../../src/lib/api/contractTypes.ts'
import { server } from '../support/server.ts'

// Smoke tests for the shell wiring. Task 4.3 adds the full example tests.

const CREWS = JSON.stringify({ alpha: 'https://alpha.test', beta: 'https://beta.test' })

const alphaConfig: CrewConfig = {
  name: 'alpha',
  displayName: 'Alpha Crew',
  kind: 'series',
  default_locale: 'en',
  locales: ['id', 'en'],
  roles: [],
  plugins: [],
}

function renderAt(path: string, crews: string | undefined = CREWS) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell crews={crews} queryClient={queryClient} />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  act(() => applyLocale('en'))
})

describe('AppShell', () => {
  it('lists every crew as a link on /', () => {
    renderAt('/')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Choose a crew')
    expect(screen.getByRole('link', { name: 'alpha' }).getAttribute('href')).toBe('/alpha')
    expect(screen.getByRole('link', { name: 'beta' }).getAttribute('href')).toBe('/beta')
  })

  it('shows the configuration error page when VITE_CREWS is invalid', () => {
    renderAt('/', 'not json')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('App configuration error')
  })

  it('loads GET /crew from the crew base URL and shows displayName as the heading', async () => {
    server.use(http.get('https://alpha.test/crew', () => HttpResponse.json(alphaConfig)))
    renderAt('/alpha/e/demo')
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Alpha Crew')
  })

  it('shows the crew-not-found page without sending a request', () => {
    renderAt('/gamma/e/demo')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Crew not found')
    expect(screen.getByRole('link', { name: 'Back to the crew list' }).getAttribute('href')).toBe('/')
  })
})
