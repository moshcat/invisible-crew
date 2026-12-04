// Browser entry of the Mock_Layer. `main.tsx` loads this module with a dynamic
// `import()` only when `VITE_USE_MOCK=1`, so it stays out of production bundles.

import { setupWorker, type SetupWorker } from 'msw/browser'
import { parseCrewMap, type CrewMap } from '../lib/crew/crewRegistry.ts'
import { createMockHandlers } from './handlers/index.ts'
import { persistMockState } from './state.ts'

/** The crew map from `VITE_CREWS`, or `undefined` when it cannot be parsed. */
function crewMapFromEnv(): CrewMap | undefined {
  try {
    return parseCrewMap(import.meta.env.VITE_CREWS)
  } catch {
    // The app shows its configuration error page; the mocks fall back to their default base URLs.
    return undefined
  }
}

/** Creates the worker with one set of handlers per sample crew in `VITE_CREWS`. */
export function createMockWorker(crewMap: CrewMap | undefined = crewMapFromEnv()): SetupWorker {
  return setupWorker(...createMockHandlers(crewMap))
}

/** Registers and starts the mock service worker. Resolves once requests are intercepted. */
export async function startMockWorker(): Promise<SetupWorker> {
  // A reload keeps the demo's changes (applied delays, answers, new events) in this tab.
  persistMockState(window.sessionStorage)
  const worker = createMockWorker()
  // Requests no handler matches (Vite modules, assets) go to the network unchanged.
  await worker.start({ onUnhandledFrame: 'bypass' })
  return worker
}
