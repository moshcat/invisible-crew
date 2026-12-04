// Feature: web, Property 9: Organizer token is saved and scoped per crew
// **Validates: Requirements 9.1**
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import fc from 'fast-check'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { getToken, saveToken } from '../../../../src/lib/auth/tokenStore.ts'
import TokenGate from '../../../../src/pages/OrganizerDashboard/TokenGate.tsx'

const crewName = fc.stringMatching(/^[a-z0-9-]{1,12}$/)
const token = fc.stringMatching(/^[\x21-\x7e]{1,64}$/)

describe('Property 9: token saved and scoped per crew', () => {
  it('opening the organizer route with t saves exactly that token for that crew only', () => {
    fc.assert(
      fc.property(
        crewName,
        crewName,
        token,
        fc.option(token, { nil: undefined }),
        (crew, other, urlToken, otherToken) => {
          fc.pre(crew !== other)
          sessionStorage.clear()
          if (otherToken !== undefined) saveToken(other, otherToken)

          const search = new URLSearchParams({ t: urlToken }).toString()
          const view = render(
            <QueryClientProvider client={new QueryClient()}>
              <MemoryRouter initialEntries={[`/${crew}/o/demo?${search}`]}>
                <TokenGate crew={crew} slug="demo">
                  <div />
                </TokenGate>
              </MemoryRouter>
            </QueryClientProvider>,
          )
          try {
            expect(getToken(crew)).toBe(urlToken)
            expect(getToken(other)).toBe(otherToken ?? null)
          } finally {
            view.unmount()
          }
        },
      ),
      { numRuns: 100 },
    )
  })
})
