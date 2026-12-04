import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'
import { resetMockState } from '../../src/mocks/handlers/index.ts'
import { server } from './server.ts'

// Fail loudly on any request that no handler matches, so tests never hit a real network.
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))

afterEach(() => {
  cleanup()
  server.resetHandlers()
  // Mock_Layer state lives in memory; rebuild it so no test sees another test's writes.
  resetMockState()
  // Guarded so test files that opt into `@vitest-environment node` also work.
  if (typeof localStorage !== 'undefined') localStorage.clear()
  if (typeof sessionStorage !== 'undefined') sessionStorage.clear()
})

afterAll(() => server.close())
