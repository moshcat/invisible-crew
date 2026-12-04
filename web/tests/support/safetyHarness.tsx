import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { applyLocale } from '../../src/i18n/index.ts'
import type { CrewConfig } from '../../src/lib/api/contractTypes.ts'
import { CurrentCrewContext } from '../../src/lib/crew/crewContext.ts'
import { saveToken } from '../../src/lib/auth/tokenStore.ts'
import { MOCK_ORGANIZER_TOKEN } from '../../src/mocks/handlers/index.ts'

/** Shared setup of the safety property tests (Properties 12, 17, 31): one crew, a saved token, a QueryClient. */
export const TEST_CREW = 'study-crew'
export const TEST_BASE_URL = 'http://localhost:8000'
export const TEST_SLUG = 'kelas-web-dasar'

const config: CrewConfig = {
  name: TEST_CREW,
  displayName: 'Study Crew',
  kind: 'series',
  default_locale: 'en',
  locales: ['id', 'en'],
  roles: [],
  plugins: [],
}

export function renderInCrew(ui: ReactElement, crew = TEST_CREW, baseUrl = TEST_BASE_URL) {
  act(() => applyLocale('en'))
  saveToken(crew, MOCK_ORGANIZER_TOKEN)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <CurrentCrewContext.Provider value={{ crew, baseUrl, config: { ...config, name: crew } }}>
        {ui}
      </CurrentCrewContext.Provider>
    </QueryClientProvider>,
  )
}
