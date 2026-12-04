// Feature: web, Property 10: Organizer gate branches correctly on saved-token presence
// **Validates: Requirements 9.3, 9.4**
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render } from '@testing-library/react'
import fc from 'fast-check'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import { applyLocale } from '../../../../src/i18n/index.ts'
import { getToken, saveToken } from '../../../../src/lib/auth/tokenStore.ts'
import TokenGate from '../../../../src/pages/OrganizerDashboard/TokenGate.tsx'

const name = fc.stringMatching(/^[a-z0-9-]{1,12}$/)
const token = fc.stringMatching(/^[\x21-\x7e]{1,64}$/)

beforeEach(() => {
  act(() => applyLocale('en'))
})

describe('Property 10: organizer gate branches on saved-token presence', () => {
  it('renders the dashboard when a token is saved and the "link needed" screen otherwise', () => {
    fc.assert(
      fc.property(
        name,
        name,
        fc.option(token, { nil: undefined }),
        fc.option(token, { nil: undefined }),
        (crew, slug, saved, otherSaved) => {
          sessionStorage.clear()
          if (saved !== undefined) saveToken(crew, saved)
          // A token of another crew must not open this crew's dashboard.
          if (otherSaved !== undefined) saveToken(`${crew}-other`, otherSaved)

          const view = render(
            <QueryClientProvider client={new QueryClient()}>
              <MemoryRouter initialEntries={[`/${crew}/o/${slug}`]}>
                <TokenGate crew={crew} slug={slug}>
                  <div data-testid="dashboard" />
                </TokenGate>
              </MemoryRouter>
            </QueryClientProvider>,
          )
          try {
            const hasToken = getToken(crew) !== null
            expect(view.queryByTestId('dashboard') !== null).toBe(hasToken)
            expect(view.queryByTestId('token-gate-needed') !== null).toBe(!hasToken)
            expect(view.queryByTestId('token-gate-invalid')).toBeNull()
          } finally {
            view.unmount()
          }
        },
      ),
      { numRuns: 100 },
    )
  })
})
