// In-memory state of the Mock_Layer (Requirement 4.7).
//
// Each sample crew has one `MockCrewState`, built from a seed in `data/`.
// Handlers read and change it at request time, so a delay apply or a question
// answer is visible on the next poll. `resetMockState()` rebuilds every crew
// from its seed; tests call it before each test.
//
// Shapes ending in `Seed` or prefixed `Mock` are internal storage. Handlers
// turn them into contract shapes before responding and never leak extra fields.

import type {
  AnnouncementKind,
  AppliedDelay,
  CrewConfig,
  DelayPreview,
  DraftWarning,
  Locale,
  OrganizerQuestion,
  Program,
  ProgramPhase,
  ReminderSpec,
  RosterResponse,
  Series,
} from '../lib/api/contractTypes.ts'
import { createProgramCrewSeed } from './data/programCrew.ts'
import { createSeriesCrewSeed } from './data/seriesCrew.ts'
import { formatIso } from './time.ts'
import type { MockSession } from './timeline.ts'

/** Text rendered once per locale, as Herald does for announcements. */
export type LocalizedText = Record<Locale, string>

export type MockAnnouncement = {
  id: string
  kind: AnnouncementKind
  template: string
  text: LocalizedText
  sent_at: string
}

/** The live timeline of one series or program, addressed by `/events/{slug}`. */
export type MockEvent = {
  slug: string
  title: string
  /** IANA name returned in `today`. */
  timezone: string
  /** Fixed UTC offset of `timezone`, e.g. `+08:00`. */
  utcOffset: string
  /** Timezone label used in rendered notices, e.g. `WITA`. */
  timezoneLabel: string
  /** Subject of the delay notice, e.g. "Debat" / "The debate". */
  noticeSubject: LocalizedText
  /** `false` for a program still in draft: public endpoints answer `not_found`. */
  published: boolean
  /** Mock wall clock at reset. The clock then runs at real speed. */
  clockStart: string
  /** Today's sessions. Times reflect any applied delay. */
  sessions: MockSession[]
  delay: AppliedDelay | null
  /** Next scheduled date, returned when today has no sessions. */
  nextDate: string | null
  /** Lead time of the per-session reminder, or `null` when the crew has none. */
  sessionReminderLeadMinutes: number | null
  announcements: MockAnnouncement[]
  /** Bumped whenever the timeline changes, to detect `delay_preview_stale`. */
  timelineVersion: number
  pendingDelay: { preview: DelayPreview; expiresAtMs: number; timelineVersion: number } | null
}

/** A crew FAQ pair. `match` is a list of keyword groups; any fully matching group hits. */
export type MockFaqEntry = {
  id: string
  match: string[][]
  answer: string
  locale: Locale
}

/** A document passage the concierge may answer from. */
export type MockDocumentAnswer = {
  match: string[][]
  answer: LocalizedText
  document: string
  section: string
  quote: string
}

/** A forwarded question, stored with the slug of the event it was asked on. */
export type MockQuestion = OrganizerQuestion & { eventSlug: string }

/**
 * Stand-in for the no-tools agent that reads uploaded plans for `POST /programs`.
 * It always "reads" the same sample draft; the handler fills in slug, status
 * and revision, and applies the `title` and `timezone` form fields.
 */
export type MockProgramAgent = {
  title: string
  phases: ProgramPhase[]
  /** Warnings of every upload. */
  warnings: DraftWarning[]
  /** Extra warnings when two or more files are merged, e.g. `source_conflict`. */
  mergeWarnings: DraftWarning[]
}

/** Everything a crew starts with. Seeds are rebuilt on every reset. */
export type MockCrewSeed = {
  /** Base URL used when `VITE_CREWS` is not available (tests). */
  defaultBaseUrl: string
  crew: CrewConfig
  /** `timezone` from crew.yaml, used when an upload names none. */
  timezone: string
  /** `timeline` from crew.yaml, used to derive a missing `min_minutes`. */
  timeline: { unit: number; compressMin: number }
  /** `reminders` from crew.yaml, used when a request omits them. */
  defaultReminders: ReminderSpec[]
  /** Template names in `apps/<crew>/templates/<locale>/`. */
  templates: string[]
  /** `concierge.neutral` from crew.yaml: refuse opinion questions. */
  neutral: boolean
  faq: MockFaqEntry[]
  documents: MockDocumentAnswer[]
  events: MockEvent[]
  questions: MockQuestion[]
  series: Series[]
  /** Reminders of each series, by slug. */
  seriesReminders: Record<string, ReminderSpec[]>
  /** Roster per series slug, covering the whole series. */
  rosters: Record<string, RosterResponse>
  programs: Program[]
  /** `null` when the agent cannot run (`503 agent_unavailable`). */
  programAgent: MockProgramAgent | null
}

export type MockCrewState = {
  crew: CrewConfig
  timezone: string
  timeline: { unit: number; compressMin: number }
  defaultReminders: ReminderSpec[]
  templates: string[]
  neutral: boolean
  faq: MockFaqEntry[]
  documents: MockDocumentAnswer[]
  events: Map<string, MockEvent>
  questions: Map<string, MockQuestion>
  series: Map<string, Series>
  seriesReminders: Map<string, ReminderSpec[]>
  rosters: Map<string, RosterResponse>
  programs: Map<string, Program>
  programAgent: MockProgramAgent | null
  /** Real-time timestamps (ms) of recent `ask` calls, for `rate_limited`. */
  askLog: number[]
  /** Real time (ms) of the last reset. Every event clock runs from here. */
  clockOriginMs: number
}

/** Seed factories of the sample crews. Each call returns fresh objects. */
const seedFactories: ReadonlyArray<() => MockCrewSeed> = [createSeriesCrewSeed, createProgramCrewSeed]

let crews: Map<string, MockCrewState> | null = null

function buildState(seed: MockCrewSeed, nowMs: number): MockCrewState {
  return {
    crew: seed.crew,
    timezone: seed.timezone,
    timeline: seed.timeline,
    defaultReminders: seed.defaultReminders,
    templates: seed.templates,
    neutral: seed.neutral,
    faq: seed.faq,
    documents: seed.documents,
    events: new Map(seed.events.map((e) => [e.slug, e])),
    questions: new Map(seed.questions.map((q) => [q.id, q])),
    series: new Map(seed.series.map((s) => [s.slug, s])),
    seriesReminders: new Map(Object.entries(seed.seriesReminders)),
    rosters: new Map(Object.entries(seed.rosters)),
    programs: new Map(seed.programs.map((p) => [p.slug, p])),
    programAgent: seed.programAgent,
    askLog: [],
    clockOriginMs: nowMs,
  }
}

/** Rebuilds every crew from its seed and restarts the mock clocks. */
export function resetMockState(): void {
  const nowMs = Date.now()
  crews = new Map(
    seedFactories.map((factory) => {
      const seed = factory()
      return [seed.crew.name, buildState(seed, nowMs)]
    }),
  )
}

/** Crew name and default base URL of every sample crew, in seed order. */
export function listMockCrews(): { name: string; defaultBaseUrl: string }[] {
  return seedFactories.map((factory) => {
    const seed = factory()
    return { name: seed.crew.name, defaultBaseUrl: seed.defaultBaseUrl }
  })
}

// ---------------------------------------------------------------------------
// Browser persistence: keep the state across page reloads in the same tab.
// Tests never call `persistMockState`, so they still start from the seeds.
// ---------------------------------------------------------------------------

/** Bump when the stored shape or the seeds change, so old tabs start fresh. */
const STORAGE_KEY = 'invisible-crew:mock-state:v1'

function serializeCrews(value: Map<string, MockCrewState>): string {
  return JSON.stringify([...value], (_key, v: unknown) => (v instanceof Map ? { __map: [...v] } : v))
}

function deserializeCrews(raw: string): Map<string, MockCrewState> | null {
  const parsed: unknown = JSON.parse(raw, (_key, v: unknown) =>
    typeof v === 'object' && v !== null && Array.isArray((v as { __map?: unknown }).__map)
      ? new Map((v as { __map: [unknown, unknown][] }).__map)
      : v,
  )
  if (!Array.isArray(parsed)) return null
  const restored = new Map(parsed as [string, MockCrewState][])
  // Only accept a snapshot of exactly the current sample crews.
  const expected = listMockCrews().map((c) => c.name)
  if (restored.size !== expected.length || !expected.every((name) => restored.get(name)?.events instanceof Map)) {
    return null
  }
  return restored
}

/**
 * Restores the state saved in `storage` (if any) and saves it again whenever
 * the page is hidden or unloaded, so a reload keeps applied delays, answers
 * and created events. The mock clocks keep running, because `clockOriginMs`
 * is real time. Close the tab (or clear `storage`) to start from the seeds.
 */
export function persistMockState(storage: Storage): void {
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (raw !== null) crews = deserializeCrews(raw)
  } catch {
    crews = null
  }
  if (crews === null) resetMockState()

  const save = () => {
    if (crews === null) return
    try {
      storage.setItem(STORAGE_KEY, serializeCrews(crews))
    } catch {
      // Storage full or unavailable: the next reload starts from the seeds.
    }
  }
  window.addEventListener('pagehide', save)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save()
  })
}

/** Current state of one sample crew. Builds the state on first use. */
export function getMockCrew(name: string): MockCrewState {
  if (crews === null) resetMockState()
  const state = crews?.get(name)
  if (state === undefined) throw new Error(`No mock crew named "${name}"`)
  return state
}

/** Current instant (ms) of an event's mock clock. */
export function eventNowMs(state: MockCrewState, event: MockEvent): number {
  return Date.parse(event.clockStart) + (Date.now() - state.clockOriginMs)
}

/** Current instant (ms) of the crew: the clock of its first event, else real time. */
export function crewNowMs(state: MockCrewState): number {
  const first = state.events.values().next()
  return first.done ? Date.now() : eventNowMs(state, first.value)
}

/** Fields of a new event. Its clock starts at the crew's current instant. */
export type NewMockEvent = Omit<MockEvent, 'clockStart' | 'delay' | 'announcements' | 'timelineVersion' | 'pendingDelay'>

/** Adds the live timeline of a newly created series or program, or replaces a previous one. */
export function addMockEvent(state: MockCrewState, init: NewMockEvent): MockEvent {
  const clockStartMs = crewNowMs(state) - (Date.now() - state.clockOriginMs)
  const event: MockEvent = {
    ...init,
    clockStart: formatIso(clockStartMs, init.utcOffset),
    delay: null,
    announcements: [],
    timelineVersion: 0,
    pendingDelay: null,
  }
  state.events.set(event.slug, event)
  return event
}
