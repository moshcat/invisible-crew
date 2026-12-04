// Feature: web, Property 19: Ask box submit gating matches the question-length rule
// **Validates: Requirements 7.1**
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import fc from 'fast-check'
import { beforeEach, describe, expect, it } from 'vitest'
import { applyLocale } from '../../../../src/i18n/index.ts'
import { isQuestionLengthValid } from '../../../../src/lib/model/ask.ts'
import type { CrewConfig } from '../../../../src/lib/api/contractTypes.ts'
import { CurrentCrewContext } from '../../../../src/lib/crew/crewContext.ts'
import AskBox from '../../../../src/pages/PublicEventPage/AskBox.tsx'

const config: CrewConfig = {
  name: 'alpha',
  displayName: 'Alpha',
  kind: 'program',
  default_locale: 'en',
  locales: ['id', 'en'],
  roles: [],
  plugins: [],
}

// Mixes 1-unit, 2-unit (UTF-16) and whitespace characters; lengths straddle 0, 1 and 500.
const piece = fc.constantFrom('a', 'é', '😀', ' ', '\n')
const question = fc.oneof(
  fc.array(piece, { maxLength: 520 }).map((p) => p.join('')),
  fc.integer({ min: 498, max: 502 }).chain((n) => fc.constantFrom('a', '😀').map((c) => c.repeat(n))),
  fc.constantFrom('', 'a', 'a'.repeat(500), 'a'.repeat(501), '😀'.repeat(500), '😀'.repeat(501)),
)

beforeEach(() => {
  act(() => applyLocale('en'))
})

describe('Property 19: Ask box submit gating', () => {
  it('isQuestionLengthValid is true iff the code point count is 1..500', () => {
    fc.assert(
      fc.property(question, (q) => {
        const n = Array.from(q).length
        expect(isQuestionLengthValid(q)).toBe(n >= 1 && n <= 500)
      }),
      { numRuns: 200 },
    )
  })

  it('the AskBox submit button is enabled iff the length is 1..500', () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <CurrentCrewContext.Provider value={{ crew: 'alpha', baseUrl: 'https://crew.test/p19', config }}>
          <AskBox slug="pemira-2026" />
        </CurrentCrewContext.Provider>
      </QueryClientProvider>,
    )
    const input = screen.getByLabelText('Your question')
    const submit = screen.getByRole('button', { name: 'Ask' }) as HTMLButtonElement
    fc.assert(
      fc.property(question, (q) => {
        fireEvent.change(input, { target: { value: q } })
        const n = Array.from(q).length
        expect(submit.disabled).toBe(!(n >= 1 && n <= 500))
      }),
      { numRuns: 150 },
    )
  })
})
