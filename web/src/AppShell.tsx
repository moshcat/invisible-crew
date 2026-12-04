import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Route, Routes } from 'react-router-dom'
import ErrorBoundary from './components/ErrorBoundary.tsx'
import { CrewRegistryContext } from './lib/crew/crewContext.ts'
import { CrewConfigError, parseCrewMap, type CrewMap } from './lib/crew/crewRegistry.ts'
import { createQueryClient } from './lib/api/queryClient.ts'
import ConfigErrorPage from './pages/ConfigErrorPage.tsx'
import CrewHome from './pages/CrewHome.tsx'
import CrewLayout from './pages/CrewLayout.tsx'
import CrewPicker from './pages/CrewPicker.tsx'
import OrganizerDashboard from './pages/OrganizerDashboard/OrganizerDashboard.tsx'
import PageNotFound from './pages/PageNotFound.tsx'
import PublicEventPage from './pages/PublicEventPage/PublicEventPage.tsx'

type AppShellProps = {
  /** Raw `VITE_CREWS` value. Parsed once, when the shell mounts. */
  crews: string | undefined
  /** React Query client. Defaults to `createQueryClient()`; tests pass their own. */
  queryClient?: QueryClient
}

type ParsedCrews = { ok: true; map: CrewMap } | { ok: false }

function parseCrews(raw: string | undefined): ParsedCrews {
  try {
    return { ok: true, map: parseCrewMap(raw) }
  } catch (error) {
    if (!(error instanceof CrewConfigError)) throw error
    // The message names the reason and at most a crew name, never a token.
    if (import.meta.env.DEV) console.error(`[crews] ${error.message}`)
    return { ok: false }
  }
}

/**
 * Providers and routes of the app, without the router itself, so tests can
 * render it inside a `MemoryRouter`. `App` wraps it in a `BrowserRouter`.
 *
 * Routes: `/` (Crew_Picker), `/:crew` (crew home), `/:crew/e/:slug`
 * (Public_Event_Page) and `/:crew/o/:slug` (Organizer_Dashboard).
 */
export default function AppShell({ crews, queryClient }: AppShellProps) {
  const [parsed] = useState(() => parseCrews(crews))
  const [client] = useState(() => queryClient ?? createQueryClient())

  if (!parsed.ok) return <ConfigErrorPage />

  return (
    <CrewRegistryContext.Provider value={parsed.map}>
      <QueryClientProvider client={client}>
        <ErrorBoundary>
          <Routes>
            <Route path="/" element={<CrewPicker />} />
            <Route path="/:crew" element={<CrewLayout />}>
              <Route index element={<CrewHome />} />
              <Route path="e/:slug" element={<PublicEventPage />} />
              <Route path="o/:slug" element={<OrganizerDashboard />} />
              <Route path="*" element={<PageNotFound />} />
            </Route>
          </Routes>
        </ErrorBoundary>
      </QueryClientProvider>
    </CrewRegistryContext.Provider>
  )
}
