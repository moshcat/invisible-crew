import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import fc from 'fast-check'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { t } from '../../src/i18n/index.ts'
import type { DelayPreview, OrganizerQuestion, Program } from '../../src/lib/api/contractTypes.ts'
import DelayPanel from '../../src/pages/OrganizerDashboard/DelayPanel.tsx'
import ProgramPanel from '../../src/pages/OrganizerDashboard/ProgramPanel.tsx'
import QuestionInbox from '../../src/pages/OrganizerDashboard/QuestionInbox.tsx'
import SeriesPanel from '../../src/pages/OrganizerDashboard/SeriesPanel.tsx'
import RosterPanel from '../../src/plugins/RosterPanel.tsx'
import { resetMockState } from '../../src/mocks/handlers/index.ts'
import { renderInCrew, TEST_BASE_URL, TEST_SLUG } from '../support/safetyHarness.tsx'
import { server } from '../support/server.ts'

// Feature: web, Property 12: A scheduling or broadcasting mutation is never sent before an explicit Confirm_Step yes
// **Validates: Requirements 10.11, 11.6, 12.6, 13.20, 14.7, 14.8, 21.6**

// `uploadProgram` is multipart, which hangs under jsdom. Only it is replaced.
vi.mock('../../src/lib/api/contractApi.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/api/contractApi.ts')>()),
  uploadProgram: async () =>
    ({
      slug: 'pemira-2026',
      title: 'Pemira',
      timezone: 'Asia/Makassar',
      status: 'draft',
      revision: 1,
      warnings: [],
      phases: [],
    }) satisfies Program,
}))

// ---------------------------------------------------------------------------
// Request recording (every request that reaches the network layer)
// ---------------------------------------------------------------------------

type Recorded = { method: string; pathname: string; body: Promise<string> }

function startRecording(): Recorded[] {
  const seen: Recorded[] = []
  server.events.on('request:start', ({ request }) => {
    seen.push({ method: request.method, pathname: new URL(request.url).pathname, body: request.clone().text() })
  })
  return seen
}

async function countMatching(seen: Recorded[], match: (r: { method: string; pathname: string; json: unknown }) => boolean) {
  let count = 0
  for (const r of seen) {
    const text = await r.body
    let json: unknown = null
    try {
      json = text === '' ? null : JSON.parse(text)
    } catch {
      json = null
    }
    if (match({ method: r.method, pathname: r.pathname, json })) count += 1
  }
  return count
}

// ---------------------------------------------------------------------------
// Drivers: one per Confirm_Step-gated action
// ---------------------------------------------------------------------------

type Driver = {
  name: string
  /** Renders the panel and brings it to the state where the Confirm_Step can be opened. */
  setup: () => Promise<{ unmount: () => void }>
  /** Non-yes interactions. Each is a no-op when its control is not on screen. */
  actions: Record<string, () => Promise<void>>
  /** Opens the Confirm_Step if it is not open yet. */
  ensureOpen: () => Promise<void>
  yesLabel: () => string
  /** True for the gated mutation request. */
  isMutation: (r: { method: string; pathname: string; json: unknown }) => boolean
}

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 25))))

async function clickIf(name: string) {
  const button = screen.queryAllByRole('button', { name }).find((b) => !(b as HTMLButtonElement).disabled)
  if (button) fireEvent.click(button)
  await settle()
}

const cancel = () => clickIf(t('common.cancel'))

const FAR = '2027-01-09T09:00:00+08:00'
const FAR_END = '2027-01-09T10:00:00+08:00'

const delayDriver: Driver = {
  name: 'Delay apply',
  async setup() {
    const plan = { sessions: [{ id: 's1', start: FAR, end: FAR_END }], ends_at: FAR_END, overrun_minutes: 0 }
    server.use(
      http.post(`${TEST_BASE_URL}/events/${TEST_SLUG}/delay`, () =>
        HttpResponse.json({
          minutes: 10,
          expires_at: new Date(Date.now() + 3_600_000).toISOString(),
          remaining: [{ id: 's1', title: 'Materi', start: FAR, end: FAR_END, min_minutes: 30 }],
          shift: plan,
          compress: plan,
        } satisfies DelayPreview),
      ),
      http.post(`${TEST_BASE_URL}/events/${TEST_SLUG}/delay/apply`, () =>
        HttpResponse.json({ applied: {}, sessions: [], reminders_rescheduled: 0, notice: { text: 'ok' } }),
      ),
    )
    const view = renderInCrew(<DelayPanel slug={TEST_SLUG} />)
    fireEvent.change(screen.getByLabelText(t('delay.minutes_label')), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: t('delay.submit') }))
    await screen.findByRole('button', { name: t('delay.apply', { plan: t('delay.plan_shift') }) })
    return view
  },
  actions: {
    openShift: () => clickIf(t('delay.apply', { plan: t('delay.plan_shift') })),
    openCompress: () => clickIf(t('delay.apply', { plan: t('delay.plan_compress') })),
    cancel,
  },
  ensureOpen: () => clickIf(t('delay.apply', { plan: t('delay.plan_shift') })),
  yesLabel: () => t('delay.confirm_yes'),
  isMutation: (r) => r.method === 'POST' && r.pathname === `/events/${TEST_SLUG}/delay/apply`,
}

const inboxDriver: Driver = {
  name: 'Inbox FAQ add',
  async setup() {
    const question: OrganizerQuestion = {
      id: 'q1',
      q: 'Where is the room?',
      status: 'pending',
      answer: null,
      locale: 'en',
      asked_at: FAR,
      answered_at: null,
      faq_id: null,
    }
    server.use(
      http.get(`${TEST_BASE_URL}/events/${TEST_SLUG}/questions`, () => HttpResponse.json({ questions: [question] })),
      http.post(`${TEST_BASE_URL}/questions/q1/answer`, () =>
        HttpResponse.json({ ...question, status: 'answered', answer: 'Room 1', answered_at: FAR, faq_id: 'f1' }),
      ),
    )
    const view = renderInCrew(<QuestionInbox slug={TEST_SLUG} />)
    fireEvent.change(await screen.findByLabelText(t('inbox.answer_label')), { target: { value: 'Room 1' } })
    fireEvent.click(screen.getByRole('switch'))
    return view
  },
  actions: {
    submit: () => clickIf(t('inbox.submit')),
    cancel,
    edit: async () => {
      const box = screen.queryByLabelText(t('inbox.answer_label'))
      if (box) fireEvent.change(box, { target: { value: `${(box as HTMLTextAreaElement).value}!` } })
      await settle()
    },
  },
  ensureOpen: () => clickIf(t('inbox.submit')),
  yesLabel: () => t('inbox.confirm_yes'),
  // Only an answer that adds to the FAQ is gated by the Confirm_Step.
  isMutation: (r) =>
    r.method === 'POST' && r.pathname === '/questions/q1/answer' && (r.json as { add_to_faq?: boolean } | null)?.add_to_faq === true,
}

function setField(container: HTMLElement, name: string, value: string) {
  const input = container.querySelector(`[name="${name}"]`) as HTMLInputElement
  fireEvent.change(input, { target: { value } })
}

let seriesContainer: HTMLElement
const seriesDriver: Driver = {
  name: 'Series create',
  async setup() {
    const view = renderInCrew(<SeriesPanel slug="baru-series" />)
    const c = (seriesContainer = view.container)
    setField(c, 'slug', 'baru-series')
    setField(c, 'title', 'Kelas Baru')
    setField(c, 'timezone', 'Asia/Makassar')
    setField(c, 'location', 'Lab')
    fireEvent.click(c.querySelector('[name="recurrence.weekdays"][value="sat"]') as HTMLInputElement)
    setField(c, 'recurrence.start_date', '2027-02-06')
    setField(c, 'recurrence.count', '3')
    setField(c, 'start_time', '09:00')
    setField(c, 'agenda[0].title', 'Materi')
    setField(c, 'agenda[0].minutes', '60')
    return view
  },
  actions: {
    preview: () => clickIf(t('series_panel.preview_submit')),
    cancel,
    edit: async () => {
      const input = seriesContainer.querySelector('[name="title"]') as HTMLInputElement
      fireEvent.change(input, { target: { value: `${input.value}!` } })
      await settle()
    },
  },
  ensureOpen: async () => {
    if (screen.queryByRole('button', { name: t('series_panel.confirm_yes') }) === null) {
      fireEvent.click(screen.getByRole('button', { name: t('series_panel.preview_submit') }))
    }
  },
  yesLabel: () => t('series_panel.confirm_yes'),
  isMutation: (r) => r.method === 'POST' && r.pathname === '/series' && (r.json as { confirm?: boolean } | null)?.confirm === true,
}

const rosterSaveDriver: Driver = {
  name: 'Roster save',
  async setup() {
    const view = renderInCrew(<RosterPanel config={{}} slug={TEST_SLUG} />)
    await screen.findByRole('button', { name: t('roster_panel.save') })
    return view
  },
  actions: {
    open: () => clickIf(t('roster_panel.save')),
    cancel,
    edit: async () => {
      const [name] = screen.queryAllByLabelText(t('roster_panel.member_name')) as HTMLInputElement[]
      if (name) fireEvent.change(name, { target: { value: `${name.value}x` } })
      await settle()
    },
  },
  ensureOpen: () => clickIf(t('roster_panel.save')),
  yesLabel: () => t('common.confirm'),
  isMutation: (r) => r.method === 'POST' && r.pathname === `/series/${TEST_SLUG}/roster`,
}

const rosterSwapDriver: Driver = {
  name: 'Roster swap',
  async setup() {
    const view = renderInCrew(<RosterPanel config={{}} slug={TEST_SLUG} />)
    const a = (await screen.findByLabelText(t('roster_panel.swap_date_a'))) as HTMLSelectElement
    const b = screen.getByLabelText(t('roster_panel.swap_date_b')) as HTMLSelectElement
    fireEvent.change(a, { target: { value: a.options[1].value } })
    fireEvent.change(b, { target: { value: b.options[2].value } })
    return view
  },
  actions: {
    open: () => clickIf(t('roster_panel.swap_button')),
    cancel,
    edit: async () => {
      const b = screen.queryByLabelText(t('roster_panel.swap_date_b')) as HTMLSelectElement | null
      if (b) fireEvent.change(b, { target: { value: b.options[3].value } })
      await settle()
    },
  },
  ensureOpen: () => clickIf(t('roster_panel.swap_button')),
  yesLabel: () => t('common.confirm'),
  isMutation: (r) => r.method === 'POST' && r.pathname === `/series/${TEST_SLUG}/roster/swap`,
}

const programDriver: Driver = {
  name: 'Program confirm',
  async setup() {
    server.use(
      http.post(`${TEST_BASE_URL}/programs/pemira-2026/confirm`, () =>
        HttpResponse.json({ slug: 'pemira-2026', status: 'confirmed', revision: 1, reminders_scheduled: 3 }),
      ),
    )
    const view = renderInCrew(<ProgramPanel slug="pemira-2026" />)
    const file = new File(['x'], 'program.txt', { type: 'text/plain' })
    fireEvent.change(screen.getByLabelText(t('program_panel.files_label')), { target: { files: [file] } })
    fireEvent.click(screen.getByRole('button', { name: t('program_panel.upload_submit') }))
    await screen.findByRole('button', { name: t('program_panel.confirm_button') })
    return view
  },
  actions: {
    open: () => clickIf(t('program_panel.confirm_button')),
    cancel,
  },
  ensureOpen: () => clickIf(t('program_panel.confirm_button')),
  yesLabel: () => t('program_panel.confirm_yes'),
  isMutation: (r) => r.method === 'POST' && r.pathname === '/programs/pemira-2026/confirm',
}

// ---------------------------------------------------------------------------
// The property
// ---------------------------------------------------------------------------

async function check(driver: Driver, steps: string[], tapYes: boolean) {
  // The mock layer keeps state in memory (e.g. created series): start each run clean.
  resetMockState()
  const seen = startRecording()
  const { unmount } = await driver.setup()
  try {
    for (const step of steps) await driver.actions[step]()
    if (!tapYes) {
      await settle()
      expect(await countMatching(seen, driver.isMutation)).toBe(0)
      return
    }
    await driver.ensureOpen()
    fireEvent.click(await screen.findByRole('button', { name: driver.yesLabel() }))
    await waitFor(async () => expect(await countMatching(seen, driver.isMutation)).toBeGreaterThanOrEqual(1))
    await settle()
    expect(await countMatching(seen, driver.isMutation)).toBe(1)
  } finally {
    unmount()
    server.events.removeAllListeners()
  }
}

describe('Property 12: no scheduling or broadcasting mutation before Confirm_Step yes', () => {
  for (const driver of [delayDriver, inboxDriver, seriesDriver, rosterSaveDriver, rosterSwapDriver, programDriver]) {
    it(`${driver.name}: sent exactly once after yes, never without it`, async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(fc.constantFrom(...Object.keys(driver.actions)), { maxLength: 5 }),
          fc.boolean(),
          (steps, tapYes) => check(driver, steps, tapYes),
        ),
        { numRuns: 100 },
      )
    }, 600_000)
  }
})
