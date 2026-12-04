// Feature: web, Property 22: Rate-limited submit disables for exactly the given duration
// **Validates: Requirements 7.11**
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyLocale } from '../../../../src/i18n/index.ts'
import { ApiError } from '../../../../src/lib/api/apiClient.ts'
import type { CrewConfig } from '../../../../src/lib/api/contractTypes.ts'
import { CurrentCrewContext } from '../../../../src/lib/crew/crewContext.ts'
import AskBox from '../../../../src/pages/PublicEventPage/AskBox.tsx'

// The network call is the seam: it rejects with the ApiError that the client builds for a 429.
const postAsk = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/lib/api/contractApi.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/lib/api/contractApi.ts')>()),
  postAsk,
}))

const config: CrewConfig = {
  name: 'alpha',
  displayName: 'Alpha',
  kind: 'program',
  default_locale: 'en',
  locales: ['id', 'en'],
  roles: [],
  plugins: [],
}

beforeEach(() => {
  act(() => applyLocale('en'))
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  postAsk.mockReset()
})

async function runOnce(seconds: number): Promise<void> {
  postAsk.mockReset()
  postAsk.mockRejectedValueOnce(new ApiError('rate_limited', 429, { retry_after_seconds: seconds }))
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <CurrentCrewContext.Provider value={{ crew: 'alpha', baseUrl: 'https://crew.test/p22', config }}>
        <AskBox slug="pemira-2026" />
      </CurrentCrewContext.Provider>
    </QueryClientProvider>,
  )
  const input = screen.getByLabelText('Your question')
  const submit = screen.getByRole('button', { name: 'Ask' }) as HTMLButtonElement

  fireEvent.change(input, { target: { value: 'When does the debate start?' } })
  expect(submit.disabled).toBe(false)
  fireEvent.submit(submit.closest('form')!)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })

  // Disabled immediately after the rate_limited error, even though the text is valid.
  expect(postAsk).toHaveBeenCalledTimes(1)
  expect(submit.disabled).toBe(true)

  // Still disabled 1 ms before the duration is over. Time moves one second per act, so React
  // commits the countdown state between ticks.
  for (let s = 1; s < seconds; s++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(submit.disabled).toBe(true)
  }
  await act(async () => {
    await vi.advanceTimersByTimeAsync(999)
  })
  expect(submit.disabled).toBe(true)

  // Enabled exactly when the duration has elapsed.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1)
  })
  expect(submit.disabled).toBe(false)
}

describe('Property 22: rate-limited submit disables for exactly retry_after_seconds', () => {
  it('stays disabled until exactly that many seconds have passed', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 6 }), async (seconds) => {
        try {
          await runOnce(seconds)
        } finally {
          cleanup()
        }
      }),
      { numRuns: 100 },
    )
  }, 60_000)
})
