# Design Document

## Overview

`web/` is one React 19 + TypeScript + Vite app that serves every crew. It has no crew-specific code: everything it renders is driven by `GET /crew` (`kind`, `roles`, `plugins`) and by the crew name in the URL, which selects a base URL from `VITE_CREWS`. The app has two audiences and three route families:

- `/` — the Crew_Picker, listing the crews from `VITE_CREWS`.
- `/:crew/e/:slug` — the Public_Event_Page (Attendee): today's timeline, announcements, ask box, series occurrences, calendar link, check-in.
- `/:crew/o/:slug` — the Organizer_Dashboard: token flow, delay panel, question inbox, series/program panels, roster, plugins (handover, promos).

The design keeps three concerns cleanly separated, matching Requirement 1's "no crew name in code" rule and `.kiro/steering/web.md`:

1. **Crew_Registry** parses `VITE_CREWS` once and resolves `:crew` to a base URL.
2. **API_Client** is a thin fetch wrapper parameterized by base URL; it knows the Contract's shapes but nothing about any specific crew.
3. **Plugin_Registry** maps a plugin `id` from `GET /crew` to a component; new crew features are added there, not as `if (crew === ...)` branches.

Multi-crew support (Requirement 1) is additive on top of the existing single-API-URL design implied by `.kiro/steering/tech.md` (`VITE_API_URL`). This design replaces `VITE_API_URL` with `VITE_CREWS` everywhere, including `web/.env.example` and `tech.md` (Requirement 1.12), and documents the 30-second poll interval change to `docs/api.md` (the "Known contract differences" section of requirements.md).

## Architecture

```mermaid
flowchart TB
    subgraph Routing
        A["/ (Crew_Picker)"] --> B["/:crew/e/:slug (Public_Event_Page)"]
        A --> C["/:crew/o/:slug (Organizer_Dashboard)"]
    end

    subgraph Core["Core infrastructure (src/lib, src/i18n)"]
        CR[Crew_Registry]
        AC[API_Client]
        TS[Token_Store]
        LR[Locale_Resolver]
        T["Translator t()"]
        PR[Plugin_Registry]
    end

    B --> AC
    C --> AC
    AC --> CR
    C --> TS
    TS --> AC
    B --> LR
    C --> LR
    LR --> T

    subgraph Data["TanStack React Query"]
        Q1["GET /crew"]
        Q2["GET /events/:slug/today"]
        Q3["GET /events/:slug/announcements"]
        Q4["GET /series/:slug, /roster"]
        Q5["Organizer queries + mutations"]
    end

    AC --> Q1 & Q2 & Q3 & Q4 & Q5

    subgraph Mock["Mock_Layer (src/mocks, dev/demo only)"]
        MSW[MSW worker]
    end

    AC -. "VITE_USE_MOCK=1, dynamic import()" .-> MSW

    C --> PR
    B --> PR
    PR --> Delay[Delay_Panel]
    PR --> Roster[Roster_Panel]
    PR --> Phases[Phases_Panel]
```

### Request flow

1. The router matches `/:crew/...` and reads `crew` as a URL param.
2. A `useCrewBaseUrl(crew)` hook looks up the base URL in the Crew_Registry's parsed map (built once at startup, memoized). If `crew` is not a key, the route renders the "crew not found" page and no further requests are made.
3. Every data hook (`useCrewConfig`, `useToday`, `useAnnouncements`, ...) builds its React Query key from `[crew, endpoint, ...params]` — never the token, never crew-specific literals — and calls the API_Client with the resolved base URL.
4. The API_Client adds `Accept-Language` always, and `X-Organizer-Token` only for calls flagged `organizer: true`, reading it from the Token_Store for that `crew`.
5. Non-2xx responses are converted to a typed `ApiError` (`code`, `status`, `details`) before React Query sees them, so every `onError`/`isError` path works off the same shape.

### Directory layout (extends `structure.md`'s "planned" list)

```
web/src/
  main.tsx                 Entry; conditionally imports Mock_Layer before mount
  App.tsx                  Router + QueryClientProvider + error boundary
  lib/
    crewRegistry.ts         parse VITE_CREWS, resolve(name), listCrews()
    apiClient.ts            request(), typed errors, multipart helper
    tokenStore.ts           sessionStorage get/set/clear, scoped by crew
    contractTypes.ts        TS types for every request/response shape used
  i18n/
    id.json, en.json
    index.ts                t(), useLocale(), Locale_Resolver, Intl helpers
  plugins/
    registry.ts              id -> component map
    DelayPanel.tsx, RosterPanel.tsx, PhasesPanel.tsx, HandoverPanel.tsx (M2), PromosPanel.tsx (M2), HomeworkPanel.tsx (M2, stub)
  pages/
    CrewPicker.tsx
    PublicEventPage/         Timeline, AnnouncementFeed, AskBox, SeriesOccurrences, CheckinForm (M2), CalendarLink (M2)
    OrganizerDashboard/       TokenGate, QuestionInbox, SeriesPanel, ProgramPanel
  components/
    ConfirmStep.tsx, ErrorState.tsx, LoadingState.tsx, LanguageSwitcher.tsx, ErrorBoundary.tsx
  mocks/
    browser.ts, handlers/crew.ts, handlers/series.ts, handlers/program.ts, handlers/events.ts, data/seriesCrew.ts, data/programCrew.ts
```

## Components and Interfaces

### Crew_Registry (`lib/crewRegistry.ts`)

```ts
export type CrewMap = Record<string, string>

export function parseCrewMap(raw: string | undefined): CrewMap
// Throws CrewConfigError on missing/invalid JSON, non-object, or any value
// that is not an absolute http(s) URL. App.tsx catches this once at startup
// and renders the configuration error page instead of the router.

export function resolveCrewBaseUrl(map: CrewMap, crew: string): string | null
export function listCrewNames(map: CrewMap): string[]
```

`parseCrewMap` is a pure function so it is directly testable (unit tests and the round-trip property in Requirement 1.11). `App.tsx` calls it once with `import.meta.env.VITE_CREWS` and passes the resulting `CrewMap` down through a React context (`CrewRegistryContext`), so no module-level mutable singleton is needed and tests can supply their own map.

### API_Client (`lib/apiClient.ts`)

```ts
export type ApiError = {
  code: string              // 'network_error' | 'internal_error' | contract code
  status: number | null     // null for network_error
  details?: unknown
}

type RequestOptions = {
  baseUrl: string
  path: string
  method?: 'GET' | 'POST'
  locale: string
  organizerToken?: string | null   // present => sends X-Organizer-Token
  json?: unknown
  form?: FormData                  // used for POST /programs
}

export function apiRequest<T>(opts: RequestOptions): Promise<T>  // throws ApiError
```

Behavior (traces to Requirement 3):

- Builds the URL as `${baseUrl}${path}`; never reads a base URL from anywhere but the caller, so a response can never be sent to the wrong crew (3.7).
- Sets `Content-Type: application/json` for `json` bodies; sends `form` as `multipart/form-data` with the browser-generated boundary, one `file` part per selected file in order (3.2, 13.4).
- Always sets `Accept-Language: locale` (3.? / 2.10).
- Sets `X-Organizer-Token` only when `organizerToken` is passed, and callers for public endpoints never pass it (3.8, 3.9).
- On non-2xx: tries to parse `{error: {code, details}}`; throws `{code, status, details}`. If the body has no readable `error.code`, throws `{code: 'internal_error', status}` (3.3, 3.4).
- On `fetch` rejection (offline, CORS, DNS): throws `{code: 'network_error', status: null}` (3.5).
- Reads `Retry-After` header when status is 429 and folds it into `details.retry_after_seconds` if the body didn't already carry it (3.6).
- Never logs the token or the body of a request/response that could contain it; callers are responsible for not passing the token into any logging call (3.10, 9.6).

Each endpoint gets a thin named wrapper in `lib/contractApi.ts` (e.g. `getCrewConfig`, `getToday`, `postAsk`, `postDelayApply`) that fixes the path, method and organizer flag, so page code never builds a path string.

### Token_Store (`lib/tokenStore.ts`)

```ts
export function saveToken(crew: string, token: string): void   // sessionStorage['organizer_token:' + crew]
export function getToken(crew: string): string | null
export function clearToken(crew: string): void
```

Scoping the key by crew name satisfies 9.1 without ever persisting to `localStorage`. `OrganizerDashboard`'s route-level `TokenGate` component is the only place that reads the `t` query parameter; it calls `saveToken`, then `navigate(..., {replace: true})` with `t` stripped via a pure `stripTokenParam(search: string): string` helper (9.2, 9.10), then renders children. On any Organizer request failing with `organizer_token_required` or `organizer_token_invalid`, a React Query global `onError` (scoped to organizer-tagged queries/mutations) calls `clearToken` and the `TokenGate` re-renders its "invalid link" state (9.7).

### Locale_Resolver and Translator (`i18n/index.ts`)

```ts
export function resolveLocale(input: {
  saved: string | null
  crewDefault: string | null
  browserLanguages: readonly string[]
  crewLocales: readonly string[] | null   // null before Crew_Config loads
}): 'id' | 'en'

export function useLocale(): { locale: 'id' | 'en'; setLocale: (l: string) => void }
export function t(key: string, vars?: Record<string, string | number>): string
```

`resolveLocale` is pure and total: it always returns `'id'` or `'en'`, never throws, and implements the fallback chain of Requirement 2.3/2.4 (saved → `default_locale` → first supported browser language → `id`), skipping any candidate not in `crewLocales` (when known) or not itself `id`/`en`. This directly backs Requirement 2.13's property. `useLocale` persists changes to `localStorage`, sets `document.documentElement.lang`, and does not reload the page. `t()` looks up the active catalog; on a missing key it falls back to the `id` catalog and (in `import.meta.env.DEV`) logs a warning — never throws, and never translates a `data` value, because callers only ever pass catalog keys, not data strings, into `t()`.

### Plugin_Registry (`plugins/registry.ts`)

```ts
export type PluginComponent = React.ComponentType<{ config: Record<string, unknown> }>
export const pluginRegistry: Record<string, PluginComponent> = {
  roster: RosterPanel,
  molor: DelayPanel,
  phases: PhasesPanel,
  // handover, promos, homework added as their requirements are built
}

export function renderPlugins(
  plugins: { id: string; config: Record<string, unknown> }[]
): React.ReactNode[]
```

`renderPlugins` iterates `plugins` in order, looks up each `id`, skips (and `console.warn`s in dev) unknown ids, and wraps each rendered plugin in a local `ErrorBoundary` so one plugin's crash cannot take down the dashboard (14.1–14.3, 14.14).

### Confirm_Step (`components/ConfirmStep.tsx`)

```ts
type ConfirmStepProps = {
  titleKey: string
  children: React.ReactNode       // the summary of what will happen
  onConfirm: () => void
  onCancel: () => void
  confirmLabelKey?: string
}
```

Every mutation that schedules or broadcasts (series create/confirm, exception confirm, delay apply, program confirm, roster save/swap, FAQ add, promo approve) is wired as: build request body with `confirm: false` or as a preview call → store the preview result in local component state → render `ConfirmStep` → only on `onConfirm` does the component call the "confirm: true" / apply / approve mutation. No panel holds a code path that calls the confirming mutation directly from form submission. Cancel and Confirm render as same-sized, equally prominent buttons (21.7).

### Page-level composition

- **CrewPicker**: reads the Crew_Registry context, renders one link per crew name to `/:crew`.
- **Public_Event_Page**: resolves `kind` from `GET /crew`, then mounts `Timeline_View` and `Announcement_Feed` and `Ask_Box` unconditionally (all crews have `kind`), `SeriesOccurrences` only when `kind === 'series'`, and plugin slots (`homework`, M2) from `renderPlugins`.
- **Organizer_Dashboard**: wrapped in `TokenGate`; then mounts `Delay_Panel` when role `timekeeper`, `Question_Inbox` when role `concierge`, `Series_Panel`/`Program_Panel` by `kind`, and the plugin slots.

Each data-driven section follows the same shape: a React Query hook, a loading skeleton, an `ErrorState` with retry on `isError`, and the happy-path render — satisfying 21.9 uniformly instead of per-component.

## Data Models

TypeScript types mirror `docs/api.md` exactly; the ones below are the shapes most components depend on (abbreviated — full field lists match the Contract).

```ts
// contractTypes.ts
export type CrewConfig = {
  name: string
  displayName: string
  kind: 'series' | 'program'
  default_locale: 'id' | 'en'
  locales: ('id' | 'en')[]
  roles: string[]
  plugins: { id: string; config: Record<string, unknown> }[]
}

export type SessionState = 'done' | 'live' | 'upcoming'
export type TodaySession = { id: string; title: string; start: string; end: string; location: string; state: SessionState }
export type TodayResponse = {
  slug: string; kind: 'series' | 'program'; title: string; timezone: string
  date: string; now: string; status: 'none' | 'upcoming' | 'live' | 'ended'
  sessions: TodaySession[]
  delay: { minutes: number; plan: 'shift' | 'compress'; applied_at: string } | null
  next_date: string | null
}

export type Announcement = { id: string; kind: 'reminder' | 'notice'; template: string; text: string; locale: 'id' | 'en'; sent_at: string }

export type AskResponse =
  | { answer: string; source: { kind: 'document'; document: string; section: string; quote: string }; locale: 'id' | 'en' }
  | { answer: string; source: { kind: 'faq'; faq_id: string }; locale: 'id' | 'en' }
  | { forwarded: true; question_id: string }
  | { refused: 'opinion_refused' | 'out_of_scope' }

export type ForwardedQuestion = { id: string; status: 'pending' | 'answered'; answer: string | null }

export type DelayPreview = {
  minutes: number; expires_at: string
  remaining: { id: string; title: string; start: string; end: string; min_minutes: number }[]
  shift: { sessions: { id: string; start: string; end: string }[]; ends_at: string; overrun_minutes: number }
  compress: { sessions: { id: string; start: string; end: string }[]; ends_at: string; overrun_minutes: number }
}

export type SeriesOccurrence = { date: string; start: string; end: string; moved_from: string | null }
export type SeriesResource = {
  slug: string; title: string; timezone: string; location: string
  recurrence: Recurrence; start_time: string; agenda: AgendaItem[]
  exceptions: { date: string; action: 'skip' | 'move'; to: string | null }[]
  occurrences: SeriesOccurrence[]; occurrence_count: number
}

export type RosterMember = { id: string; name: string; unavailable: string[] }
export type RosterAssignment = { date: string; member_id: string | null; swapped: boolean }
export type RosterResponse = { role: string; members: RosterMember[]; assignments: RosterAssignment[]; counts: Record<string, number>; balanced: boolean }

export type ProgramPhase = { id: string; title: string; start_date: string; end_date: string; sessions: ProgramSession[] }
export type ProgramSession = { id: string; title: string; start: string; end: string; min_minutes: number; location: string }
export type ProgramDraft = {
  slug: string; title: string; timezone: string; status: 'draft' | 'confirmed'; revision: number
  phases: ProgramPhase[]; warnings: { code: string; path: string }[]
}

export type ErrorBody = { error: { code: string; details?: Record<string, unknown> } }
```

### Client-only local state (not in the Contract)

| Store | Shape | Scope | Rule it satisfies |
|---|---|---|---|
| `sessionStorage['organizer_token:<crew>']` | `string` | crew | 9.1, 9.9 |
| `localStorage['locale']` | `'id' \| 'en'` | app | 2.6 |
| `localStorage['questions:<crew>:<eventSlug>']` | `string[]` (question ids) | event | 7.5, 7.8, 7.15 |
| `localStorage['attendee_id:<crew>:<eventSlug>']` | `string` | event | 16.4, 16.5 (M2) |
| `localStorage['notified_announcements:<crew>:<eventSlug>']` | capped `string[]` of seen `id`s, only to distinguish "already shown on first load" from "new" | event | 6.6, 6.7, 6.9 |

The Question_Tracker and Announcement_Feed de-duplication stores are the client-side half of the round-trip and invariant properties below.


## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

PBT applies to this feature: the Crew_Registry parser, Locale_Resolver, Token_Store/URL helpers, API_Client error mapping, the `localStorage` round-trips, announcement de-duplication, plugin-registry skipping, and several client-side form-validation rules are pure or near-pure functions over wide input spaces (arbitrary strings, JSON values, lists, and timestamps). UI copy, layout, accessibility and deployment configuration are not amenable to PBT and are covered by example/integration tests instead (see Testing Strategy).

The property reflection below removes redundancy before the final list: the many per-panel "don't call the mutating endpoint before the Confirm_Step yes" criteria (10.11, 11.6, 12.6–12.8/12.13, 13.20, 14.7/14.8, 19.5/19.6/19.9) are one general Confirm_Step-gating property (Property 12), instantiated per panel as example tests rather than restated as separate properties. The per-panel "render every field of payload X verbatim" criteria (10.5, 12.5, 13.6/13.7) are also a shared pattern but are kept as separate properties because they validate different payload shapes and different field sets. The plain-text/no-injection criteria scattered across 6.3, 7.3/7.4/7.12, 11.3, 13.11 and 21.4/21.5/21.8 are consolidated into one property (Property 17) applied across every plain-text rendering surface. The roster/program multi-field boundary-validation criteria (12.3, 12.11, 13.2/13.3, 14.5/14.6) remain separate properties because each validates a distinct set of fields and rules.

### Property 1: Crew map round-trip

For any object whose keys are non-empty strings and whose values are absolute `http` or `https` URLs, serializing it to JSON and parsing it back with the Crew_Registry produces a map equal to the original.

**Validates: Requirements 1.1, 1.11**

### Property 2: Malformed crew configuration is always rejected

For any string that is missing, is not valid JSON, parses to a non-object (array, number, string, `null`), or parses to an object containing at least one value that is not an absolute `http`/`https` URL, parsing it with the Crew_Registry throws a configuration error and never returns a map.

**Validates: Requirements 1.2**

### Property 3: Crew base URL resolution is exact

For any crew map and any key present in it, resolving that key returns exactly the value stored at that key. For any crew map and any name not present in it, resolving that name returns `null`.

**Validates: Requirements 1.4, 1.5**

### Property 4: Locale resolution is total and follows the fallback order

For any combination of a saved-choice value, a crew `default_locale` value, a list of browser language tags, and a crew `locales` list (each arbitrary, including `null`/empty/unsupported/malformed values), `resolveLocale` always returns `'id'` or `'en'`, never throws, and returns the first of (saved choice, `default_locale`, first supported browser language, `'id'`) that is itself `'id'` or `'en'` and, when the crew's `locales` is known, is a member of it.

**Validates: Requirements 2.3, 2.4, 2.13**

### Property 5: Language switcher options match the crew's locales

For any crew `locales` list that is a non-empty subset of `['id', 'en']`, the Language_Switcher offers exactly those locales, in the order given, and no others.

**Validates: Requirements 2.7**

### Property 6: Missing translation keys fall back to the `id` catalog

For any message key that exists in the `id` catalog, if the active locale's catalog lacks that key, `t()` returns the `id` catalog's value for that key.

**Validates: Requirements 2.11**

### Property 7: API error responses map faithfully to typed errors

For any non-2xx HTTP status and any JSON body of the shape `{error: {code, details?}}` with an arbitrary `code` string and arbitrary `details` value, `apiRequest` throws an `ApiError` whose `code`, `status` and `details` equal the response's code, status and details. For any non-2xx response whose body is not valid JSON, is valid JSON but lacks a string `error.code`, or has no body, `apiRequest` throws an `ApiError` with `code: 'internal_error'` and the response's status. For any rejection thrown by the underlying `fetch` call (any reason), `apiRequest` throws an `ApiError` with `code: 'network_error'` and `status: null`.

**Validates: Requirements 3.3, 3.4, 3.5**

### Property 8: Organizer token header presence matches the organizer flag

For any request configuration and any non-empty token string, the outgoing request carries an `X-Organizer-Token` header equal to that token if and only if the request is marked as an Organizer request; a Public request never carries the header, regardless of whether a token is available.

**Validates: Requirements 3.8, 3.9, 9.5**

### Property 9: Organizer token is saved and scoped per crew

For any crew name and any non-empty token string, after opening that crew's organizer route with `t` set to that token, `Token_Store.getToken(crew)` returns exactly that token, and `Token_Store.getToken` for any other crew name is unaffected.

**Validates: Requirements 9.1**

### Property 10: Organizer gate branches correctly on saved-token presence

For any crew/slug pair and any prior Token_Store state, opening the organizer route without a `t` query parameter renders the Organizer_Dashboard using the saved token when `Token_Store.getToken(crew)` is non-null, and renders the "organizer link needed" screen when it is `null`.

**Validates: Requirements 9.3, 9.4**

### Property 11: Stripping `t` from a query string preserves every other parameter

For any query string containing an arbitrary set of parameters (including zero or more occurrences of `t` and arbitrary other keys/values), `stripTokenParam` returns a query string with no `t` parameter and with every other parameter's key and value unchanged and in the same relative order.

**Validates: Requirements 9.2, 9.10**

### Property 12: A scheduling or broadcasting mutation is never sent before an explicit Confirm_Step yes

For each of the mutating actions governed by a Confirm_Step (series create, series exception, delay apply, program confirm, roster save, roster swap, FAQ add, promo approve), and for any sequence of user interactions with that action's panel that does not include tapping "yes" on its Confirm_Step, the corresponding network mutation is never sent. For any sequence that does include tapping "yes" exactly once, the mutation is sent exactly once, with the request body built from the data shown in that Confirm_Step.

**Validates: Requirements 10.11, 11.6, 12.6, 13.20, 14.7, 14.8, 19.5, 19.6, 19.9, 21.6**

### Property 13: Confirm is only sent for the most recently previewed values

For any sequence of form-value edits and preview submissions on the Series_Panel's series form or exception form, sending the confirming request (`confirm: true`) is only possible when the current form values are deep-equal to the values of the most recent successful preview; editing the form after a preview disables confirming until a new preview of the new values succeeds.

**Validates: Requirements 12.7, 12.8, 12.13**

### Property 14: Field-level validation errors map to the correct form field and message

For any `validation_failed` error body whose `details.fields` is an arbitrary list of `{path, code}` entries (including unknown paths and unknown codes), the Series_Panel shows, for each entry whose `path` matches a known form field, the translated message for that entry's `code` (or the generic message for an unrecognized `code`) at that field, and shows no error indicator on any field not mentioned in `details.fields`.

**Validates: Requirements 12.9**

### Property 15: Preview and draft payloads render every listed field verbatim

For any `DelayPreview` payload with an arbitrary non-empty `remaining`/`shift`/`compress` structure, the Delay_Panel renders, for every session in `remaining`, `shift.sessions` and `compress.sessions`, its `id`, `start` and `end`, plus `shift.ends_at`, `shift.overrun_minutes`, `compress.ends_at` and `compress.overrun_minutes`. For any series preview/confirm response with an arbitrary `occurrences`/`reminders` list, the Series_Panel renders every occurrence's `date`/`start`/`end` and every shown reminder's `send_at`/`text`, plus the `occurrence_count` and `reminder_count` totals, and shows the "nothing is scheduled yet" notice whenever the response is a preview. For any `ProgramDraft` payload with an arbitrary `phases`/`sessions` structure, the Program_Panel renders every phase's `start_date`/`end_date` and every session's `start`/`end`/`min_minutes`/`location`.

**Validates: Requirements 10.5, 12.5, 13.6**

### Property 16: Warning codes map to the correct description, with a generic fallback for unknown codes

For any list of draft `warnings` with arbitrary `code` and `path` values, each entry whose `code` is one of `min_minutes_defaulted`, `timezone_defaulted`, `date_inferred`, `low_confidence` or `source_conflict` is shown with that code's specific translated description, every other `code` is shown with the generic description, and any entry whose `path` resolves to a phase or session in the draft highlights that element.

**Validates: Requirements 13.7, 13.8**

### Property 17: Untrusted text is always rendered as literal text

For any string containing HTML tags, script-like content, or markup-special characters, every surface in the app that displays attendee-submitted text (question text, check-in names), organizer-entered text (answers, corrections, exception reasons), quoted source fields (`document`, `section`, `quote`), `error.details` interpolation values, and announcement/reminder text renders that string as literal text: the rendered DOM contains no element created from the string's tags, and `dangerouslySetInnerHTML` is never used for it. (The Markdown-based handover renderer of Requirement 18 is the sole exception and is covered by Property 24.)

**Validates: Requirements 6.3, 7.12, 7.13, 11.3, 13.11, 21.4, 21.5, 21.8**

### Property 18: Unanswered-question and announcement ids are never shown or notified twice

For any sequence of `GET /events/{slug}/announcements` responses, each announcement `id` is rendered in the Announcement_Feed at most once across the whole sequence, and a browser Notification fires for an `id` at most once, never for an `id` present in the first successful response, and the `since` parameter sent on each poll after the first equals the maximum `sent_at` among all announcements shown so far.

**Validates: Requirements 6.1, 6.2, 6.6, 6.7, 6.9**

### Property 19: Ask box submit gating matches the question-length rule

For any string, the Ask_Box's submit control is enabled if and only if the string's length is between 1 and 500 characters inclusive.

**Validates: Requirements 7.1**

### Property 20: Ask responses are classified into exactly one recognized shape

For any arbitrary JSON value returned by `POST /events/{slug}/ask`, the response classifier recognizes it as exactly one of: a document-sourced answer, an FAQ-sourced answer, a forwarded response, or a refusal, when the value matches that shape exactly as defined by the Contract, and classifies every other value (malformed, missing fields, extra fields, wrong types) as "unrecognized", in which case the Ask_Box shows the generic error and no specific-shape UI.

**Validates: Requirements 7.14**

### Property 21: Forwarded and tracked question ids round-trip through storage

For any forwarded response's `question_id` and event slug, after the Ask_Box handles that response, the Question_Tracker's stored list for that event contains that id. For any list of question ids, saving it to `localStorage` and then loading it returns an equal list. For any saved id whose `GET /questions/{id}` returns `not_found`, that id is removed from the stored list afterward and every other saved id remains. For any set of saved pending ids, reopening the Public_Event_Page resumes polling every id whose last known status was `pending`, and polling for an id stops exactly when its status becomes `answered`.

**Validates: Requirements 7.5, 7.6, 7.7, 7.8, 7.9, 7.15**

### Property 22: Rate-limited submit disables for exactly the given duration

For any positive integer `retry_after_seconds` returned with a `rate_limited` error, the Ask_Box's submit control becomes disabled immediately and becomes enabled again after exactly that many seconds elapse, and not before.

**Validates: Requirements 7.11**

### Property 23: Occurrence and roster rendering reflect the data exactly

For any list of series occurrences with arbitrary `moved_from` values, an occurrence is marked as moved with its original date shown if and only if `moved_from` is not `null`. For any list of exceptions with arbitrary `action` values, every `skip` exception's date is rendered as a skipped row and never as a normal occurrence row. For any roster response with arbitrary `members`/`assignments`, each occurrence's "on duty" row shows the name of the member whose `id` equals that assignment's `member_id` when it is not `null`, and shows the "no one available" label when it is `null`.

**Validates: Requirements 8.2, 8.3, 8.4, 8.5**

### Property 24: Program-kind pages never call series endpoints

For any Crew_Config with `kind: 'program'` and arbitrary other field values, the Public_Event_Page's request log, over its full lifecycle, never contains a request to a `/series` path.

**Validates: Requirements 8.6**

### Property 25: Plugin rendering is ordered, skips unknown ids, and isolates failures

For any `plugins` array containing an arbitrary ordering and mixture of ids known to the Plugin_Registry and ids unknown to it, `renderPlugins` renders every known id's component, in the array's order, passes each one's `config` object through unchanged (deep-equal, not mutated), and silently skips every unknown id without throwing. For any such array where an arbitrary subset of the known components throw during render, each throwing component's failure is contained by its own error boundary and every other plugin, known or thrown-from, still renders its fallback or content respectively.

**Validates: Requirements 14.1, 14.2, 14.3, 14.4, 14.14**

### Property 26: Roster and series form validation accepts only in-bounds values

For any generated series form (recurrence `interval`, `weekdays` presence/absence by `freq`, `count` or `until`, agenda minutes and `min_minutes`), client-side validation accepts the form if and only if the slug matches the slug format, `interval` is at least 1, `weekdays` is present only for `freq: 'weekly'` and non-empty when present, exactly one of `until`/`count` is set, `count` (when set) is between 1 and 520, every agenda item's `min_minutes` is at most its `minutes`, and the sum of `minutes` is between 1 and 1440. For any generated exception form, validation accepts it if and only if `action: 'skip'` has no `to` and `action: 'move'` has a valid `to`. For any generated roster form, validation accepts it if and only if every member `id` matches the slug format and is unique, every member `name` is 1 to 80 characters, the member count is 1 to 100, and every member's `unavailable` list has at most 366 unique dates.

**Validates: Requirements 12.3, 12.11, 14.5, 14.6**

### Property 27: Program upload file selection validation matches the Contract's limits

For any generated file selection (arbitrary count, MIME types and sizes), the Program_Panel's picker accepts the selection, before sending any request, if and only if the count is between 1 and 5, every file's type is one of the accepted types, every file is at most 10 MB, and the total size is at most 25 MB.

**Validates: Requirements 13.2, 13.3**

### Property 28: Uploaded files become multipart parts in the same order

For any ordered list of 1 to 5 files, the `FormData` built for `POST /programs` contains exactly one `file` part per selected file, in the same order the files were selected.

**Validates: Requirements 13.4**

### Property 29: Confirm always sends the revision currently on screen

For any sequence of draft responses shown to the organizer (each with its own `revision`), tapping "yes" on the Program_Panel's Confirm_Step always sends `POST /programs/{slug}/confirm` with the `revision` equal to the one displayed at the moment of that tap, even when a newer draft arrived in the background after the Confirm_Step opened.

**Validates: Requirements 13.13**

### Property 30: Upload and part-index errors name the correct file, and parse errors leave local state untouched

For any selected file list and any `part_index` value returned with `file_type_unsupported` or `file_too_large`, when `part_index` is present and within range, the shown message names exactly the file at that index in the originally selected list. For any current draft and any entered correction text, after a `parse_failed` or `agent_unavailable` response, the displayed draft and the text in the correction field are unchanged from their values immediately before the failed request.

**Validates: Requirements 13.16, 13.17**

### Property 31: Member-unavailable errors name the correct member

For any roster whose `members` list contains a member with a given `id` and `name`, a `member_unavailable` error whose `details.member_id` equals that `id` is shown with that exact `name` and the error's `details.date`.

**Validates: Requirements 14.10**

### Property 32: Phase timeline is ordered and marks exactly the current phase

For any list of program phases with arbitrary `start_date`/`end_date` values and any "now" instant, the Phases_Panel renders the phases ordered by `start_date`, and marks as current exactly the phase (if any) whose date range contains "now".

**Validates: Requirements 14.12**

### Property 33: Unknown error codes never surface as the only visible text

For any error code string that is not a key in either message catalog, the Web_App shows the generic translated error message, and the raw code string is never the sole text shown to the user.

**Validates: Requirements 21.3**

</text>
## Error Handling

All error handling flows through the single `ApiError` shape (`{code, status, details}`) produced by `apiRequest` (see API_Client above), so every call site has one pattern instead of one per endpoint:

1. **Catalog lookup.** `translateError(code: string): string` looks up `errors.<code>` in the active catalog. Both catalogs contain an entry for every code in the Contract's error table (Requirement 21.1: `validation_failed`, `organizer_token_required`, `organizer_token_invalid`, `not_found`, `kind_not_supported`, `slug_taken`, `not_an_occurrence`, `exception_conflict`, `file_required`, `too_many_files`, `file_type_unsupported`, `file_too_large`, `parse_failed`, `agent_unavailable`, `revision_mismatch`, `program_already_confirmed`, `program_not_confirmed`, `no_event_today`, `event_ended`, `no_pending_delay`, `delay_preview_stale`, `checkin_code_invalid`, `checkin_closed`, `roster_empty`, `swap_invalid`, `member_unavailable`, `question_already_answered`, `promo_not_ready`, `rate_limited`, `internal_error`), the two refusal codes (`opinion_refused`, `out_of_scope`), and the two client-only codes (`network_error`, `errors.generic`). `translateError` for any other string returns `errors.generic` (Property 33).
2. **Field-level errors** (`validation_failed`) are handled by a dedicated `mapFieldErrors(details.fields, fieldPaths)` helper used only by the Series_Panel, Program_Panel and Roster_Panel forms; it never falls back to the generic page-level error for a field it can map (Property 14).
3. **Interpolated errors** (`member_unavailable`, `revision_mismatch`, `checkin_closed`, `rate_limited`, `no_event_today`'s `next_date`) use `t(key, {date, member_id, max, current_revision, retry_after_seconds, next_date, opens_at})`; the interpolation values are always inserted as literal text (Property 17), never as the message itself.
4. **Section-level errors**: every request-backed section (`Timeline_View`, `Announcement_Feed`, `Question_Inbox`, `Delay_Panel`, `Series_Panel`, `Program_Panel`, `Roster_Panel`, plugin panels) renders a shared `<ErrorState code={error.code} onRetry={refetch} />` that calls `translateError` and shows a retry button (21.9). Polling sections (`Timeline_View`, `Announcement_Feed`) instead keep the last successful data on screen and show a smaller inline "could not refresh" notice when a poll fails after an earlier success (5.8), without discarding the stale-but-valid data.
5. **Organizer auth errors** (`organizer_token_required`, `organizer_token_invalid`) are intercepted once, in a React Query mutation/query `onError` scoped to organizer-tagged calls, which clears the Token_Store entry for the current crew and routes to the "organizer link is invalid" screen (9.7) — individual panels do not special-case these two codes themselves.
6. **Network errors** (`code: 'network_error'`) render the same `ErrorState` with the `network_error` catalog message and a retry that simply refetches; no special network-specific UI is built.
7. **Unrecognized ask-response shapes** (Property 20) are treated as a generic error rather than an `ApiError`, using the same `ErrorState` path with a client-only pseudo-code (`unrecognized_response`) mapped to `errors.generic`.

No component ever renders `error.details` as prose (21.4); `details` values are only ever used as `t()` interpolation arguments or as lookup keys (e.g. `details.member_id` looked up against the loaded roster).

## Testing Strategy

### Tooling

- **Vitest** + **@testing-library/react** for unit and component tests, run once via `npm test` (not watch mode) per Requirement 22.1.
- **fast-check** for property-based tests, each configured for a minimum of 100 runs.
- **MSW** request handlers (the same ones used for the demo Mock_Layer) as the backend for component tests that exercise real network calls, run in the Node test environment (Requirement 22.15), so the mocks are exercised by both the demo and the test suite.
- Each property test is tagged with a comment referencing its design property, in the format: **Feature: web, Property {number}: {property text}**.

### Property-based tests (one test per design property)

Each of Properties 1–33 above becomes exactly one property-based test using fast-check generators tailored to its input space (arbitrary strings for parsing/locale functions, arbitrary JSON values for the ask-response classifier and error-mapping tests, arbitrary lists of ids/timestamps for the de-duplication and ordering properties, and arbitrary numbers/strings for the boundary-validation properties). Representative generator sketches:

| Property | Generator sketch |
|---|---|
| 1, 2 | `fc.dictionary(fc.string({minLength: 1}), fc.webUrl())` for valid maps; `fc.oneof(fc.string(), fc.jsonValue(), fc.array(fc.anything()))` for malformed input |
| 4 | `fc.record({saved: fc.option(fc.string()), crewDefault: fc.option(fc.string()), browserLanguages: fc.array(fc.string()), crewLocales: fc.option(fc.array(fc.constantFrom('id','en')))})` |
| 7 | `fc.record({status: fc.integer({min: 400, max: 599}), code: fc.string(), details: fc.jsonValue()})` plus a separate malformed-body generator |
| 11 | `fc.array(fc.tuple(fc.string(), fc.string()))` built into a query string, with `t` inserted at arbitrary positions zero or more times |
| 18 | `fc.array(fc.array(fc.record({id: fc.string(), sent_at: fc.date()})))` as a sequence of poll responses with overlapping ids across pages |
| 20 | `fc.oneof(validDocumentAnswer, validFaqAnswer, validForwarded, validRefusal, fc.jsonValue())` |
| 25 | `fc.array(fc.record({id: fc.oneof(fc.constantFrom('roster','molor','phases'), fc.string()), config: fc.jsonValue()}))`, with a per-run random subset of known components set to throw |
| 26 | Per-field generators composed with `fc.record`, including deliberately out-of-range values for each rule |

### Unit and example tests

Example-based tests cover everything classified "example" or "no" (where a runtime assertion still applies) in the prework above, including: Crew_Picker/displayName rendering, `GET /crew` loading/retry UI, catalog key-parity (`id.json` vs `en.json`, Requirement 22.3), the Locale_Resolver's documented fallback order with concrete inputs (Requirement 22.5), the Organizer_Link token/`sessionStorage`/header flow end to end (Requirement 22.7), token-absence checks across `localStorage`, console output and the rendered DOM for a specific token (Requirements 9.6, 22.9), the revision-mismatch Confirm_Step discard (Requirements 13.15, 22.12), each panel's one concrete "no send before yes" / "send on yes" pair as an instance of Property 12 (Requirement 22.11), the attendee-text-with-HTML-tags example (Requirement 22.13), per-status-code UI branches (e.g. `no_event_today`, `event_ended`, `slug_taken`, `promo_not_ready`), countdown/timer behavior, responsive layout smoke checks, and the deployment checks (`_redirects` present and copied, mock bundle excluded from a real `npm run build` output, a deep link rendering after a build+preview).

### Test-plan cross-reference (Requirement 22)

- 22.3 (catalog parity) and 22.4 (error-code catalog completeness, reading the code list from `docs/api.md`'s error table) are both implemented as described in Error Handling above.
- 22.5/22.6 are Property 4.
- 22.7/22.8 are Property 11 plus one end-to-end example.
- 22.9 is an explicit example (token absence from `localStorage`, console, DOM).
- 22.10 is part of Property 25.
- 22.11 is Property 12 plus one example per panel.
- 22.12 is an explicit example tied to Property 29.
- 22.13 is an explicit example tied to Property 17.
- 22.14 is Properties 1 and 21 (crew map and question-id round-trips).
- 22.15 (MSW-backed component tests in the Node test environment) is the shared harness for every component test above.

### Gate

M1 is demo-ready once `npm test`, `npm run build` and `npm run lint` all pass and both sample crews (`kelas-web-dasar`, `pemira-2026`) work end to end against the Mock_Layer, per the Milestones section of requirements.md.
</text>
