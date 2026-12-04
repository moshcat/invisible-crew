// Feature: web, Property 24: Program-kind pages never call series endpoints
// **Validates: Requirements 8.6**
//
// The whole app shell renders the Public_Event_Page of a program crew while MSW records
// every request. A catch-all handler answers anything the test did not list.
import { QueryClient } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import fc from 'fast-check'
import { http, HttpResponse } from 'msw'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import AppShell from '../../../../src/AppShell.tsx'
import { applyLocale } from '../../../../src/i18n/index.ts'
import type { CrewConfig } from '../../../../src/lib/api/contractTypes.ts'
import { server } from '../../../support/server.ts'

const BASE = 'https://alpha.test'
const CREWS = JSON.stringify({ alpha: BASE })

const configArb = fc.record({
  displayName: fc.stringMatching(/^[A-Za-z][A-Za-z0-9]{0,15}$/),
  default_locale: fc.constantFrom('id' as const, 'en' as const),
  locales: fc.constantFrom(['id', 'en'] as ('id' | 'en')[], ['en'] as ('id' | 'en')[], ['id'] as ('id' | 'en')[]),
  roles: fc.subarray(['timekeeper', 'concierge', 'archivist', 'promoter', 'roster'], { minLength: 0 }),
  plugins: fc.subarray(['roster', 'molor', 'promos', 'phases'], { minLength: 0 }).map((ids) => ids.map((id) => ({ id, config: {} }))),
})

beforeEach(() => {
  act(() => applyLocale('en'))
})

describe('Property 24: program-kind pages never call series endpoints', () => {
  it('records no request to a /series path over the page lifecycle', async () => {
    await fc.assert(
      fc.asyncProperty(configArb, async (fields) => {
        const config: CrewConfig = { name: 'alpha', kind: 'program', ...fields }
        const requests: string[] = []
        server.use(
          http.get(`${BASE}/crew`, ({ request }) => {
            requests.push(new URL(request.url).pathname)
            return HttpResponse.json(config)
          }),
          http.all('*', ({ request }) => {
            requests.push(new URL(request.url).pathname)
            return HttpResponse.json({ error: { code: 'not_found' } }, { status: 404 })
          }),
        )

        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        const view = render(
          <MemoryRouter initialEntries={['/alpha/e/demo']}>
            <AppShell crews={CREWS} queryClient={queryClient} />
          </MemoryRouter>,
        )
        try {
          await screen.findByRole('heading', { level: 1, name: config.displayName })
          await waitFor(() => expect(requests.some((p) => p.endsWith('/today'))).toBe(true))
          // Let every section finish its own requests.
          await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 15))
          })
          expect(requests.filter((p) => p.split('/').includes('series'))).toEqual([])
        } finally {
          view.unmount()
          queryClient.clear()
        }
      }),
      { numRuns: 100 },
    )
  }, 120_000)
})
