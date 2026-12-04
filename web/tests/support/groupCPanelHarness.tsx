import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { applyLocale } from '../../src/i18n/index.ts'
import type { CrewConfig } from '../../src/lib/api/contractTypes.ts'
import { CurrentCrewContext } from '../../src/lib/crew/crewContext.ts'
import { saveToken } from '../../src/lib/auth/tokenStore.ts'
import { MOCK_ORGANIZER_TOKEN } from '../../src/mocks/handlers/index.ts'

// Shared helper of the Organizer panel tests (delay, inbox, series).

export const CREW = 'study-crew'
export const BASE_URL = 'http://localhost:8000'
export const SLUG = 'kelas-web-dasar'

const CONFIG: CrewConfig = {
  name: CREW,
  displayName: 'Study Crew',
  kind: 'series',
  default_locale: 'en',
  locales: ['id', 'en'],
  roles: ['herald', 'timekeeper', 'concierge', 'promoter', 'archivist', 'roster'],
  plugins: [],
}

/** Renders `ui` as an Organizer of the sample series crew, in English. */
export function renderPanel(ui: ReactElement, token: string = MOCK_ORGANIZER_TOKEN) {
  act(() => applyLocale('en'))
  saveToken(CREW, token)
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <CurrentCrewContext.Provider value={{ crew: CREW, baseUrl: BASE_URL, config: CONFIG }}>
        {ui}
      </CurrentCrewContext.Provider>
    </QueryClientProvider>,
  )
}

export function field(path: string): HTMLInputElement {
  const el = document.querySelector<HTMLInputElement>(`[name="${path}"]`)
  if (el === null) throw new Error(`no field ${path}`)
  return el
}

export function setField(path: string, value: string): void {
  fireEvent.change(field(path), { target: { value } })
}

/** Fills the series create form with values that pass client-side validation. */
export function fillSeriesForm(): void {
  setField('slug', 'kelas-baru')
  setField('title', 'Kelas Baru')
  setField('timezone', 'Asia/Makassar')
  setField('location', 'Lab 1')
  fireEvent.click(document.querySelector('input[name="recurrence.weekdays"][value="mon"]') as HTMLInputElement)
  setField('recurrence.start_date', '2027-03-01')
  setField('recurrence.count', '4')
  setField('start_time', '09:00')
  setField('agenda[0].title', 'Materi')
  setField('agenda[0].minutes', '60')
}
