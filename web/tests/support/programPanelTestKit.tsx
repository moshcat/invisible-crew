// Shared helpers for the Program_Panel property tests (not a test file itself).
// Each test file must `vi.mock('../../src/lib/api/contractApi.ts', ...)` so no multipart
// upload runs under jsdom; this kit only renders the panel and builds data.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import fc from 'fast-check'
import { applyLocale } from '../../src/i18n/index.ts'
import type { CrewConfig, Program } from '../../src/lib/api/contractTypes.ts'
import { CurrentCrewContext } from '../../src/lib/crew/crewContext.ts'
import ProgramPanel from '../../src/pages/OrganizerDashboard/ProgramPanel.tsx'

const config: CrewConfig = {
  name: 'alpha',
  displayName: 'Alpha',
  kind: 'program',
  default_locale: 'en',
  locales: ['id', 'en'],
  roles: [],
  plugins: [],
}

export function renderPanel() {
  act(() => applyLocale('en'))
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <CurrentCrewContext.Provider value={{ crew: 'alpha', baseUrl: 'https://crew.test/program', config }}>
        <ProgramPanel slug="pemira-2026" />
      </CurrentCrewContext.Provider>
    </QueryClientProvider>,
  )
}

/** Selects the given files in the panel's picker and submits the upload form. */
export async function selectFiles(container: HTMLElement, files: File[]) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement
  fireEvent.change(input, { target: { files } })
}

export async function submitUpload(container: HTMLElement) {
  const form = container.querySelector('form') as HTMLFormElement
  fireEvent.submit(form)
}

export function markdownFile(name = 'plan.md'): File {
  return new File(['# plan'], name, { type: 'text/markdown' })
}

/** Uploads one file and waits for the draft to be on screen. */
export async function showDraft(container: HTMLElement) {
  await selectFiles(container, [markdownFile()])
  await submitUpload(container)
  await waitFor(() => {
    if (container.querySelector('[data-revision]') === null) throw new Error('draft not shown yet')
  })
}

export function displayedRevision(container: HTMLElement): number {
  return Number(container.querySelector('[data-testid="program-revision"]')?.textContent)
}

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

const word = fc.stringMatching(/^[A-Za-z0-9]{1,8}$/)
/** Text that survives HTML rendering and whitespace normalisation unchanged. */
export const plainText = fc
  .array(word, { minLength: 1, maxLength: 3 })
  .map((words) => words.join(' '))

const TIMEZONES = ['Asia/Makassar', 'Asia/Jakarta', 'UTC']

const day = fc.integer({ min: 1, max: 28 })
const month = fc.integer({ min: 1, max: 12 })
const pad = (n: number) => String(n).padStart(2, '0')

const isoDate = fc.tuple(month, day).map(([m, d]) => `2026-${pad(m)}-${pad(d)}`)
const isoDateTime = fc
  .tuple(month, day, fc.integer({ min: 0, max: 23 }), fc.integer({ min: 0, max: 59 }))
  .map(([m, d, h, min]) => `2026-${pad(m)}-${pad(d)}T${pad(h)}:${pad(min)}:00+08:00`)

export const sessionArb = fc.record({
  title: plainText,
  start: isoDateTime,
  end: isoDateTime,
  min_minutes: fc.integer({ min: 1, max: 600 }),
  location: plainText,
})

export function phaseArbWith(minSessions: number, maxSessions: number) {
  return fc.record({
    title: plainText,
    start_date: isoDate,
    end_date: isoDate,
    sessions: fc.array(sessionArb, { minLength: minSessions, maxLength: maxSessions }),
  })
}

export const phaseArb = phaseArbWith(0, 3)

type GeneratedPhase = {
  title: string
  start_date: string
  end_date: string
  sessions: { title: string; start: string; end: string; min_minutes: number; location: string }[]
}

export function buildProgram(
  phases: GeneratedPhase[],
  extra: Partial<Pick<Program, 'revision' | 'warnings' | 'title' | 'timezone'>> = {},
): Program {
  return {
    slug: 'pemira-2026',
    title: extra.title ?? 'Draft title',
    timezone: extra.timezone ?? TIMEZONES[0],
    status: 'draft',
    revision: extra.revision ?? 1,
    warnings: extra.warnings ?? [],
    phases: phases.map((phase, p) => ({
      id: `p_${p}`,
      title: phase.title,
      start_date: phase.start_date,
      end_date: phase.end_date,
      sessions: phase.sessions.map((session, s) => ({ id: `s_${p}_${s}`, ...session })),
    })),
  }
}

export const timezoneArb = fc.constantFrom(...TIMEZONES)
