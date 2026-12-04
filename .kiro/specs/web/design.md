# Design Document

## Overview

`web/` is one React 19 + TypeScript + Vite application that serves every crew. It has no server-side rendering and no crew-specific code. At runtime it reads `VITE_CREWS` (a JSON map of crew name to API base URL), picks a crew from the URL path, loads that crew's `GET /crew` response, and renders only the pages, sections and plugins the response allows.

The app has two audiences per crew: the **Public_Event_Page** (`/:crew/e/:slug`, no auth) and the **Organizer_Dashboard** (`/:crew/o/:slug`, token in a header). A **Crew_Picker** at `/` lists the configured crews. All business rules (schedule math, delay math, roster rotation) live in `core/`; `web/` only renders what the Contract returns and enforces UI-level safety rules (confirm-before-send, plain-text rendering of attendee input, token handling).

This design covers M1 (Requirements 1-15, 21, 22) in full and gives the M2 plugins (Requirements 16-20) a registry-based extension point so they can be added later without touching M1 code.

### Goals

- Match `docs/api.md` exactly: one set of TypeScript types, one API client, one MSW mock layer, all kept in sync with the same contract.
- Render nothing crew-specific: every page, section and plugin is gated by `GET /crew`'s `kind`, `roles` and `plugins`.
- Make unsafe actions impossible from the UI: every schedule/broadcast action goes through a shared `ConfirmStep` component, and the function that sends the final request is only reachable from the confirmed callback.
- Keep the organizer token out of anywhere but `sessionStorage`.
- Ship with MSW mocks good enough to demo both sample crews with no backend running.

### Non-goals

- Re-implementing schedule, delay or roster math in the frontend (`core/` does this; the frontend only displays results).
- Server rendering, static generation, or a backend-for-frontend layer.
- Building the M2 plugins themselves beyond the registry extension point (Requirement 20.5 defers them until the Contract covers them).

## Architecture

### High-level structure

```
web/src/
  main.tsx                 - entry point; conditionally starts MSW before render
  App.tsx                  - RouterProvider + QueryClientProvider + i18n provider
  routes/
    CrewPicker.tsx          - "/"
    CrewShell.tsx           - "/:crew/*" layout; loads GET /crew, provides CrewConfigContext
    PublicEventPage.tsx     - "/:crew/e/:slug"
    OrganizerDashboard.tsx  - "/:crew/o/:slug"
    ConfigErrorPage.tsx     - invalid VITE_CREWS
    CrewNotFoundPage.tsx    - unknown :crew
  api/
    client.ts               - fetch wrapper: base URL, headers, error mapping
    types.ts                - TS types mirroring docs/api.md shapes
    crewRegistry.ts         - parses VITE_CREWS
    tokenStore.ts           - sessionStorage wrapper, scoped by crew
    queries/                - one file per resource: today.ts, announcements.ts, ask.ts, ...
  i18n/
    id.json, en.json        - message catalogs
    t.ts                     - Translator hook/helper
    localeResolver.ts        - initial-locale algorithm (pure function, tested)
    errorMessages.ts         - error code -> catalog key
  plugins/
    registry.ts              - plugin id -> component map
    RosterPanel.tsx, DelayPanel.tsx, PhasesPanel.tsx  - M1 plugins
  components/
    ConfirmStep.tsx, ErrorState.tsx, LoadingState.tsx, LanguageSwitcher.tsx, ErrorBoundary.tsx
  mocks/
    browser.ts                - MSW worker setup (dynamic-imported only)
    handlers/                 - one file per resource, two crews' in-memory state
    fixtures/                 - seed data matching docs/api.md examples
  lib/
    queryStringUtils.ts        - strip-token-from-URL helper (tested as a property)
    questionTracker.ts         - localStorage list of tracked question ids
```

### Request flow

```mermaid
flowchart LR
  A["URL /:crew/e/:slug"] --> B["CrewRegistry: crew -> baseUrl"]
  B --> C["APIClient bound to baseUrl"]
  C --> D["GET /crew via React Query"]
  D --> E{"kind, roles, plugins"}
  E --> F["PublicEventPage sections gated by E"]
  F --> G["Timeline / Announcements / AskBox / SeriesOccurrences"]
  G -->|poll 30s| C
```

### State management

- **Server state** (anything from an HTTP call): TanStack React Query. Query keys are namespaced `[crew, resource, slug, ...params]`. Polling uses `refetchInterval`. The organizer token is never part of a query key (Requirement 9.6) — it is read from `TokenStore` inside the query function closure.
- **Client state**: component state plus a few small contexts:
  - `CrewConfigContext` — the parsed `GET /crew` response for the current crew, the resolved base URL, and the bound API client.
  - `LocaleContext` — active locale and `setLocale`, seeded from `LocaleResolver`.
  - `TokenStore` is not React state; it is a synchronous wrapper around `sessionStorage` so the API client can read it without prop drilling.
- **Persisted client state**: `localStorage` for the saved locale choice and for the Question_Tracker's pending question ids (namespaced per event slug to avoid cross-crew leakage).

### Routing

React Router v7, one top-level layout route `/:crew` (`CrewShell`) that loads `GET /crew` once and renders `<Outlet/>`, with child routes `e/:slug` and `o/:slug`. `CrewShell` is what shows `ConfigErrorPage` / `CrewNotFoundPage` before any child route mounts, so every page under a crew can assume a valid `CrewConfig` is already in context.

### Build-time separation of mocks

`main.tsx`:

```ts
async function bootstrap() {
  if (import.meta.env.VITE_USE_MOCK === '1') {
    const { startMockWorker } = await import('./mocks/browser.ts')
    await startMockWorker()
  }
  createRoot(document.getElementById('root')!).render(<App />)
}
bootstrap()
```

`VITE_USE_MOCK` is read as `import.meta.env.VITE_USE_MOCK` (a build-time constant Vite inlines), not a value computed at runtime, so Vite's dead-code elimination drops the `mocks/` chunk from a production build where the variable is unset at build time. This is verified by a build-output check (Requirement 15.3), not a property test (see Testing Strategy).

## Components and Interfaces

### Crew_Registry (`api/crewRegistry.ts`)

```ts
export type CrewMap = Record<string, string> // name -> absolute http(s) base URL

export function parseCrewMap(raw: string | undefined): CrewMap | null
```

Parses `raw` as JSON and returns `null` (never throws) on any failure: not JSON, not an object, or any value that is not an absolute `http`/`https` URL. `App.tsx` renders `ConfigErrorPage` when this is `null`. Pure function, no I/O — the target of the round-trip property (Requirement 1.11).

### API_Client (`api/client.ts`)

```ts
export type ApiError = { code: string; status: number; details?: unknown }

export interface ApiClientOptions {
  baseUrl: string
  locale: string
  getToken?: () => string | null // present only for organizer-scoped calls
}

export function createApiClient(opts: ApiClientOptions): {
  get<T>(path: string, query?: Record<string, string | number | undefined>): Promise<T>
  post<T>(path: string, body: unknown): Promise<T>
  postForm<T>(path: string, form: FormData): Promise<T>
}
```

- Every call sets `Accept-Language: ${locale}`.
- `getToken` is only wired up for organizer query/mutation hooks; a call sets `X-Organizer-Token` only when `getToken` is provided and returns non-null, so public calls structurally cannot send it (Requirement 3.9).
- Non-2xx handling: reads `error.code` if present -> `ApiError`; otherwise `{code: 'internal_error', status}`; a network failure (fetch rejects) -> `{code: 'network_error', status: 0}`.
- On `429` responses, copies `Retry-After` into `details.retry_after_seconds` when the body doesn't already carry it, so callers have one place to read it.
- One client instance per crew is created inside `CrewShell` (`useMemo` keyed on base URL, locale and the token-getter's identity) and exposed through `CrewConfigContext`; nothing elsewhere constructs a client with a hardcoded URL.

### Token_Store (`api/tokenStore.ts`)

```ts
export const TokenStore = {
  get(crew: string): string | null
  set(crew: string, token: string): void
  clear(crew: string): void
}
```

Backed by `sessionStorage` under key `organizer_token:${crew}`. No `localStorage` fallback (Requirement 9.6).

### Locale_Resolver (`i18n/localeResolver.ts`)

```ts
export type Locale = 'id' | 'en'

export function resolveInitialLocale(input: {
  saved: string | null
  defaultLocale: string | undefined
  browserLanguages: readonly string[]
  crewLocales: readonly string[] // defaults to ['id','en'] when no CrewConfig yet
}): Locale

export function pickSupportedLocale(acceptLanguageLike: string): Locale
```

- `resolveInitialLocale` implements the ordered fallback of Requirement 2.3/2.4 as a pure function over plain inputs (no `navigator`/`localStorage` reads inside it), making it directly unit- and property-testable.
- `pickSupportedLocale` is the general "parse any Accept-Language-shaped string into `id` or `en`, never throw" function behind the totality property (Requirement 2.13, 22.6).

### Translator (`i18n/t.ts`)

```ts
export function useT(): (key: string, vars?: Record<string, string | number>) => string
```

- Looks up `key` in the active-locale catalog; on miss, falls back to the `id` catalog and `console.warn`s only when `import.meta.env.DEV` (Requirement 2.11).
- Interpolates `vars` with `{varName}` substitution as plain text, used for the `details`-derived values in Requirement 21.5.
- `data` values (titles, agenda items, quotes, organizer answers) are never passed through `t()`; components render them directly as plain text (Requirement 2.12).

### Plugin_Registry (`plugins/registry.ts`)

```ts
export interface PluginProps { config: Record<string, unknown> }
export type PluginComponent = React.ComponentType<PluginProps>

export const pluginRegistry: Record<string, PluginComponent> = {
  roster: RosterPanel,
  molor: DelayPanel,
  phases: PhasesPanel,
  // handover, homework added in M2 once docs/api.md defines their endpoints
}

export function renderPlugins(
  plugins: ReadonlyArray<{ id: string; config: Record<string, unknown> }>,
): React.ReactNode
```

`renderPlugins` maps over `plugins` in array order, looks up each `id`, skips unknown ids (and `console.warn`s in dev), and wraps each rendered plugin in `ErrorBoundary` (Requirement 14.14) so one plugin crashing does not blank the page.

**Design decision on `molor`/`timekeeper` overlap**: Requirement 10.1 shows `DelayPanel` whenever role `timekeeper` is enabled; Requirement 10.2 additionally positions it at the `molor` plugin's slot when that plugin is listed. `OrganizerDashboard` renders `DelayPanel` through `renderPlugins` only (i.e., only at the `molor` slot) when `molor` is present in `plugins`, and renders it at a fixed default position (directly under the organizer's timeline) when `timekeeper` is enabled but `molor` is absent from `plugins`. This avoids double-rendering while satisfying both ACs. Flagged for confirmation before task breakdown.

### Question_Tracker (`lib/questionTracker.ts` + `api/queries/questions.ts`)

```ts
export const QuestionTracker = {
  load(eventSlug: string): string[]           // question ids
  save(eventSlug: string, ids: string[]): void
  add(eventSlug: string, id: string): void
  remove(eventSlug: string, id: string): void
}
```

Backed by `localStorage` key `tracked_questions:${eventSlug}`, a JSON array of ids — the pair the round-trip property targets (Requirement 7.15). A hook `useTrackedQuestions(eventSlug)` wraps this with one `useQuery` per id (`refetchInterval: 30_000`, `enabled` false once answered or 404'd), removing ids from storage on `not_found`.

### Confirm_Step (`components/ConfirmStep.tsx`)

```ts
export interface ConfirmStepProps {
  titleKey: string
  bodyKey: string
  bodyVars?: Record<string, string | number>
  onConfirm: () => void
  onCancel: () => void
  children?: React.ReactNode // plan details, draft summary, etc.
}
```

Renders two buttons, `yes` and `cancel`, as plain `<button>` elements sharing one CSS class so neither can be styled more prominent than the other (Requirement 21.7). Every mutation hook that performs a schedule/broadcast action (`useCreateSeries`, `useApplyDelay`, `useConfirmProgram`, `useSaveRoster`, `useSwapRoster`, answering with `add_to_faq: true`, `useApprovePromo`) exposes a `send()` function that is only invoked from `ConfirmStep`'s `onConfirm`, never from the triggering form's submit handler — this is exactly what the Requirement 22.11 tests assert per action.

### Error mapping (`i18n/errorMessages.ts`)

```ts
export function errorMessageKey(code: string): string // 'error.<code>' or 'error.unknown'
```

A static lookup covering every code in Requirement 21.1-21.2. Both catalogs must define all of them; the completeness test (Requirement 22.4) reads the code list out of `docs/api.md`'s error table at test time instead of duplicating it by hand, so the Contract stays the single source of truth.

### Mock_Layer (`mocks/`)

- One MSW handler module per resource area (`crew.ts`, `series.ts`, `programs.ts`, `today.ts`, `announcements.ts`, `concierge.ts`, `questions.ts`, `roster.ts`, `delay.ts`, …), matched by full base URL so two crews — one `series`, one `program` — are served from one worker (Requirement 4.3).
- In-memory state modules under `mocks/state/` hold mutable fixtures seeded from `mocks/fixtures/`, transcribed from `docs/api.md`'s own examples (`kelas-web-dasar`, `pemira-2026`). Fixtures are typed with the same `Series`/`Program` types the app uses, so a Contract type change that fixtures no longer satisfy fails `tsc -b` instead of drifting silently.
- `requireOrganizerToken(handler)` wraps Organizer handlers: missing header -> `401 organizer_token_required`; header present but not the fixed demo token -> `403 organizer_token_invalid` (Requirement 4.8/4.9).

## Data Models

TypeScript types live in `src/api/types.ts`, mirroring `docs/api.md` field-for-field (names, optionality, nullability). The implementation task transcribes every shape in the Contract; representative excerpts:

```ts
export type Locale = 'id' | 'en'

export interface CrewConfig {
  name: string
  displayName: string
  kind: 'series' | 'program'
  default_locale: Locale
  locales: Locale[]
  roles: Array<'herald' | 'timekeeper' | 'concierge' | 'promoter' | 'archivist' | 'roster'>
  plugins: Array<{ id: string; config: Record<string, unknown> }>
}

export interface SessionState {
  id: string
  title: string
  start: string // ISO datetime with offset
  end: string
  location: string
  state: 'done' | 'live' | 'upcoming'
}

export interface TodayResponse {
  slug: string
  kind: 'series' | 'program'
  title: string
  timezone: string
  date: string // YYYY-MM-DD
  now: string
  status: 'none' | 'upcoming' | 'live' | 'ended'
  sessions: SessionState[]
  delay: { minutes: number; plan: 'shift' | 'compress'; applied_at: string } | null
  next_date: string | null
}

export interface Announcement {
  id: string
  kind: 'reminder' | 'notice'
  template: string
  text: string
  locale: Locale
  sent_at: string
}

export type AskResponse =
  | { answer: string; source: { kind: 'document'; document: string; section: string; quote: string }; locale: Locale }
  | { answer: string; source: { kind: 'faq'; faq_id: string }; locale: Locale }
  | { forwarded: true; question_id: string }
  | { refused: 'opinion_refused' | 'out_of_scope' }

export interface DelayPlan {
  sessions: Array<{ id: string; start: string; end: string }>
  ends_at: string
  overrun_minutes: number
}

export interface DelayPreview {
  minutes: number
  expires_at: string
  remaining: Array<{ id: string; title: string; start: string; end: string; min_minutes: number }>
  shift: DelayPlan
  compress: DelayPlan
}

export interface Occurrence {
  date: string
  start: string
  end: string
  moved_from: string | null
}

export interface AgendaItem { title: string; minutes: number; min_minutes: number }
export interface Recurrence {
  freq: 'daily' | 'weekly' | 'monthly'
  interval: number
  weekdays: Array<'mon'|'tue'|'wed'|'thu'|'fri'|'sat'|'sun'> | null
  start_date: string
  until: string | null
  count: number | null
}

export interface Series {
  slug: string
  title: string
  timezone: string
  location: string
  recurrence: Recurrence
  start_time: string
  agenda: AgendaItem[]
  exceptions: Array<{ date: string; action: 'skip' | 'move'; to: string | null }>
  occurrences: Occurrence[]
  occurrence_count: number
}

export interface Session {
  id: string; title: string; start: string; end: string; min_minutes: number; location: string
}
export interface Phase {
  id: string; title: string; start_date: string; end_date: string; sessions: Session[]
}
export interface ProgramWarning { code: string; path: string }
export interface Program {
  slug: string; title: string; timezone: string; status: 'draft' | 'confirmed'
  revision: number; phases: Phase[]; warnings: ProgramWarning[]
}

export interface RosterMember { id: string; name: string; unavailable: string[] }
export interface RosterAssignment { date: string; member_id: string | null; swapped: boolean }
export interface Roster {
  role: string
  members: RosterMember[]
  assignments: RosterAssignment[]
  counts: Record<string, number>
  balanced: boolean
}

export interface ForwardedQuestion {
  id: string; q: string; status: 'pending' | 'answered'; answer: string | null
  locale: Locale; asked_at: string; answered_at: string | null; faq_id: string | null
}

export interface Promo {
  id: string; event_slug: string; target_date: string
  status: 'rendering' | 'ready' | 'published' | 'rejected' | 'failed'
  locale: Locale; script: string; caption: string; media_url: string | null
  created_at: string; decided_at: string | null; reject_reason: string | null
}

export interface ApiErrorBody { error: { code: string; details?: unknown } }
```

All request bodies (`POST /series`, `/series/{slug}/exceptions`, `/events/{slug}/delay`, `/events/{slug}/delay/apply`, `/programs/{slug}/draft`, `/programs/{slug}/confirm`, `/series/{slug}/roster`, `/series/{slug}/roster/swap`, `/questions/{id}/answer`, `/promos/{id}/approve`, `/promos/{id}/reject`, `/events/{slug}/ask`) get matching request types in the same file, named `*Request`.

### Client-local models (not part of the Contract)

```ts
export interface TrackedQuestionEntry { id: string; eventSlug: string } // used only inside lib/questionTracker.ts docs; storage is string[] per event
export type SavedLocale = Locale // localStorage value under key 'locale'
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The following consolidations were made before finalizing this list: the token-handling check (originally two separate checks for "organizer calls get the header" and "public calls never get it") was combined into one property over a boolean partition of request kinds (see Property 7 below). The URL query-string stripping check and the "other params unchanged" check were combined into one property, since removing `t` and preserving the rest are the same transform (see Property 11 below). The plugin-skipping check was written to subsume a separate "known ids still render" check, since both are facts about the same selection function (see Property 13 below).

### Property 1: Crew map JSON round-trip

*For any* object whose keys are non-empty strings and whose values are absolute `http://` or `https://` URLs, serializing it to JSON and parsing it with `parseCrewMap` produces a map deeply equal to the original.

**Validates: Requirements 1.11**

### Property 2: Locale fallback picks the first supported source

*For any* combination of a saved locale (`id`, `en`, an unsupported string, or absent), a crew `default_locale` (`id`, `en`, or absent), a list of browser language tags, and a non-empty `crewLocales` subset of `{id, en}`, `resolveInitialLocale` returns the first of (saved, default_locale, first supported browser language, `'id'`) that is a member of `crewLocales`, skipping any source that is absent or not a member.

**Validates: Requirements 2.3, 2.4**

### Property 3: Locale parsing is total

*For any* string, including malformed, empty, or non-Accept-Language-shaped input, `pickSupportedLocale` returns `'id'` or `'en'` and never throws.

**Validates: Requirements 2.13, 22.6**

### Property 4: Non-2xx responses always map to a typed error with a defined code

*For any* HTTP response status outside 200-299 and any JSON body (including a body with a valid `error.code`, a body with a missing/malformed `error.code`, or an unparseable body), the API_Client's error mapping returns an `ApiError` whose `code` is the body's `error.code` when it is a non-empty string, or `'internal_error'` otherwise, and whose `status` equals the response status.

**Validates: Requirements 3.3, 3.4**

### Property 5: Rate-limit details always expose `retry_after_seconds`

*For any* `429` response that carries a `Retry-After` header, with or without a `details.retry_after_seconds` field already in the body, the mapped error's `details.retry_after_seconds` equals the header's value when the body omits it, and equals the body's value when present.

**Validates: Requirements 3.6**

### Property 6: Network failures always map to `network_error`

*For any* fetch rejection (simulated timeout, DNS failure, or abort), the API_Client throws a typed error with code `'network_error'` and status `0`.

**Validates: Requirements 3.5**

### Property 7: Organizer token is sent if and only if the call is organizer-scoped and a token exists

*For any* request configuration (`getToken` present and returning a non-null string, `getToken` present and returning `null`, or `getToken` absent) and any request path/body, the outgoing request carries `X-Organizer-Token` if and only if `getToken` is present and returns a non-null string, and the header's value equals that string.

**Validates: Requirements 3.8, 3.9**

### Property 8: Announcement feed shows each id at most once

*For any* sequence of announcement list batches returned by successive polls (batches may repeat ids already seen, overlap partially, or be empty), the set of announcement ids ever rendered has no id appearing more than once in the rendered list, regardless of how many times that id appeared across the polled batches.

**Validates: Requirements 6.9**

### Property 9: Tracked question id storage round-trips

*For any* array of string ids (including empty, duplicate-containing, or ids with unusual characters), saving it for an event slug with `QuestionTracker.save` and then loading it with `QuestionTracker.load` returns an array deeply equal to the original.

**Validates: Requirements 7.15**

### Property 10: Ask response classification is total and exclusive

*For any* JSON value (well-formed matches of the three Contract shapes, partially-matching objects, or arbitrary unrelated JSON), the Ask_Box response classifier returns exactly one of `document-answer`, `faq-answer`, `forwarded`, `refused`, or `unknown`, never throws, and returns `unknown` for any value that does not exactly match one of the three Contract shapes.

**Validates: Requirements 7.14**

### Property 11: Stripping the token query parameter preserves every other parameter

*For any* query string (including repeated keys, empty values, percent-encoded characters, and keys that collide with `t` only as a substring, e.g. `token`) and any value assigned to `t`, removing the `t` parameter produces a query string that contains no `t` parameter and whose remaining key/value pairs, in order, are exactly the input's pairs with every `t` pair removed.

**Validates: Requirements 9.10**

### Property 12: Delay minutes validator accepts exactly the integers 1 to 240

*For any* number (integer, float, negative, zero, `NaN`, or a value far outside the range), the Delay_Panel minutes validator accepts it if and only if it is an integer and `1 <= n <= 240`.

**Validates: Requirements 10.3**

### Property 13: Plugin registry renders exactly the known ids, in order, and skips the rest

*For any* list of plugin entries with arbitrary ids (some registered, some not, possibly repeated), `renderPlugins` selects, in the same relative order as the input, exactly the sublist of entries whose id is a key of `pluginRegistry`, and no other entry contributes a rendered component.

**Validates: Requirements 14.3**

### Property 14: Series form validation matches the Contract's rules

*For any* generated series form (recurrence fields, `weekdays`, `count`, and `agenda` array of `{minutes, min_minutes}` pairs), the Series_Panel validator accepts the form if and only if: `weekdays` is non-empty and only present when `freq` is `weekly`; exactly one of `until`/`count` is set; `count`, when set, is an integer from 1 to 520; every agenda item has `min_minutes <= minutes`; and the sum of `agenda[].minutes` is between 1 and 1440 inclusive.

**Validates: Requirements 12.3**

### Property 15: Program upload selection validator matches the Contract's file limits

*For any* generated list of candidate files, each described by `(mimeType, sizeBytes)`, the Program_Panel selection validator accepts the list if and only if it has 1 to 5 entries, every `mimeType` is one of the five accepted types, every `sizeBytes` is at most 10 MB, and the sum of all `sizeBytes` is at most 25 MB.

**Validates: Requirements 13.2, 13.3**

### Property 16: Unknown error codes always render the generic fallback text

*For any* string that is not one of the Contract's known error, refusal or client codes, `errorMessageKey` resolves to the generic unknown-error catalog key, and the catalog's text for that key is never equal to the raw input string.

**Validates: Requirements 21.3**

## Error Handling

- **Single translation point**: every rendered error string comes from `errorMessageKey(code)` -> `t(key)`. Components never interpolate `error.details` as prose (Requirement 21.4); the few messages that need a `details` value (`date`, `member_id`, `max`, `current_revision`, `retry_after_seconds`, `next_date`, `opens_at`) pass it through `t(key, {date, ...})`'s `vars` parameter so it is inserted as plain text, never as markup.
- **Section-level isolation**: every request-backed section (Timeline, Announcement_Feed, Ask_Box, Delay_Panel, Question_Inbox, Series_Panel, Program_Panel, Roster_Panel, Promos) is wrapped by a small `<QueryBoundary>` helper built on React Query's `status` that renders `LoadingState`, `ErrorState` with retry, or the content — so a request failure never blanks the rest of the page. The plugin `ErrorBoundary` (Requirement 14.14) is a second, independent layer around plugin components specifically, catching render-time exceptions a `QueryBoundary` would not (e.g. a bug in a third-party plugin's own rendering logic).
- **Poll failures keep stale data**: `Timeline_View` and `Announcement_Feed` use React Query's `placeholderData: keepPreviousData` pattern so a failed poll shows the last good data plus a small translated "could not refresh" notice instead of replacing the screen with an error (Requirement 5.8).
- **Organizer auth errors are terminal for the session**: any Organizer request that fails with `organizer_token_required` or `organizer_token_invalid` triggers `TokenStore.clear(crew)` and a redirect to the "organizer link is invalid" screen (Requirement 9.7), implemented as a React Query `onError` side effect shared by every organizer mutation/query through a common `useOrganizerQuery`/`useOrganizerMutation` wrapper, so no individual panel has to remember to handle it.
- **Stale preview errors offer a new preview**: `no_pending_delay`, `delay_preview_stale`, `revision_mismatch`, `slug_taken`, and the form-level `validation_failed` (mapped field-by-field via `details.fields[].path`/`.code`) each have a dedicated handler in their owning panel that discards the stale local state (preview, Confirm_Step, cached revision) rather than letting the user retry blindly.
- **Classifier-based parsing for `ask`**: the Ask_Box never trusts `typeof response.answer === 'string'` alone; it runs the full shape classifier from Property 10 and shows the generic error for anything that does not match one of the three Contract shapes (Requirement 7.14), so a Contract drift surfaces as a visible UI error instead of a silent crash or wrong rendering.

## Testing Strategy

### Dual approach

Unit/example tests cover specific scenarios, integration points, and error branches. The 16 properties above cover universal input-varying logic. Both run under Vitest; properties use `fast-check` with a minimum of 100 runs each (`fc.assert(fc.property(...), { numRuns: 100 })`), tagged with a comment referencing the design property, for example:

```ts
// Feature: web, Property 11: Stripping the token query parameter preserves every other parameter
test('strips t while preserving other params', () => {
  fc.assert(fc.property(arbQueryParams(), arbTokenValue(), (params, token) => {
    // ...
  }), { numRuns: 100 })
})
```

### Test environment

- **Vitest** + **Testing Library** (`@testing-library/react`) for component tests, **fast-check** for properties, **MSW** request handlers (run in the Node test environment, not the browser worker) as the backend for any component test that performs a real `fetch` (Requirement 22.15).
- `npm test` runs Vitest once (`vitest run`) and exits; it is wired as the `test` script in `package.json` alongside the existing `dev`/`build`/`lint`/`preview` scripts.

### What each requirement-mandated test covers (non-property)

| Area | Test | Requirement |
|---|---|---|
| i18n catalogs | `id.json` and `en.json` have identical key sets | 22.3 |
| i18n catalogs | every code in `docs/api.md`'s error table has a catalog entry in both locales (codes read from the doc at test time) | 22.4 |
| Locale_Resolver | exact fallback order with concrete saved/default/browser/crewLocales combinations, including an unsupported value being skipped | 22.5 |
| Organizer link | opening `/:crew/o/:slug?t=...` removes `t` from the address bar, stores the token in `sessionStorage`, and the next organizer request carries `X-Organizer-Token` | 22.7 |
| Token hygiene | the token never appears in `localStorage`, in captured `console.*` output, or in the rendered DOM text content | 22.9 |
| Plugin registry | an unknown plugin id renders the rest of the page without throwing | 22.10 |
| Confirm_Step gating | for each listed action, the mutation's `send()` is not called until `ConfirmStep.onConfirm` fires | 22.11 |
| Program confirm | a `revision_mismatch` response discards the open Confirm_Step and clears the cached revision | 22.12 |
| Plain-text rendering | a question/answer/check-in name containing `<img onerror=...>`-style HTML renders as literal text, with no extra DOM element created | 22.13 |
| Build output | `npm run build` with `VITE_USE_MOCK` unset produces a `dist/` with no `mocks/` chunk or MSW worker registration string | 15.3 |
| Deploy config | `public/_redirects` exists and is copied into `dist/` after build | 15.1, 15.2 |

### Property test library and configuration

`fast-check` is added as a dev dependency. Arbitraries for domain types (`arbCrewMap`, `arbQueryParams`, `arbAgendaItems`, `arbFileDescriptor`, `arbJsonValue` for the ask-response classifier, etc.) live in `src/test/arbitraries.ts` and are shared across property tests to avoid 16 bespoke generators duplicating the same shapes already defined in `api/types.ts`.

### Non-property testing boundaries

Per the PBT applicability guidance, the following are deliberately **not** property tests:

- **Visual and layout rules** (single-column at 320px, 44x44 tap targets, focus visibility): checked by a handful of example-based Testing Library assertions (computed style / bounding rect on representative components), not property tests — layout correctness is not a "for all inputs" statement.
- **MSW mock handlers**: tested implicitly through the component tests that consume them, plus one smoke test per resource confirming the handler returns `200` with the documented shape for the documented example request. Mocks mirror a fixed contract; they are not pure functions over an open input space.
- **Cloudflare Pages deployment** (Requirement 15): build-output and config-file checks only (see table above); there is no meaningful "for all" statement about a static deployment target.
- **Markdown/HTML-stripping for the handover panel** (Requirement 18, M2): Property 17 candidate is deferred to the M2 design increment since Requirement 18 itself is M2; it is listed here only as a forward note so the M2 work reuses the same raw-HTML-disabled renderer config decided now (`rehype`/`marked` with HTML passthrough off), not a new mechanism.
- **Recap/lessons numeric display** (Requirement 17, M2): thin formatting over backend-computed numbers; covered by 2-3 example tests once built, not a property.
