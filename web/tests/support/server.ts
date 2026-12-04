import type { AnyHandler } from 'msw'
import { setupServer } from 'msw/node'
import { createMockHandlers } from '../../src/mocks/handlers/index.ts'

// Shared MSW handler list for the Node test server (Requirement 22.15).
// These are the same Mock_Layer handlers the demo worker uses, mounted at each
// sample crew's default base URL. Tests add per-test overrides with `server.use(...)`,
// which take precedence and are dropped again by `server.resetHandlers()`.
export const handlers: AnyHandler[] = createMockHandlers()

export const server = setupServer(...handlers)
