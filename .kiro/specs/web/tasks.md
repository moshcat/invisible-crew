# Implementation Plan: Web App

## Overview

One React 19 + TypeScript + Vite app under `web/` that serves every crew from `GET /crew`. Tasks follow the delivery order in requirements.md: core infrastructure and test setup first (tasks 1 to 6), then the public event page, organizer panels and deployment (tasks 7 to 16, the M1 gate), then M2 features (tasks 17 to 22). Each task builds on the previous ones and ends wired into the app, so no code is left orphaned.

## Tasks

- [x] 1. Test infrastructure and configuration updates
  - [x] 1.1 Set up Vitest, Testing Library, fast-check and the MSW Node test harness
    - Add `vitest`, `@testing-library/react`, `@testing-library/user-event`, `jsdom`, `fast-check` as dev dependencies
    - Add `npm test` script that runs `vitest --run`
    - Create Vitest config and a setup file that starts an MSW Node server (handlers are added in task 5)
    - _Requirements: 22.1, 22.15_

  - [x] 1.2 Update environment, steering and contract docs
    - Rewrite `web/.env.example` to document `VITE_CREWS` (JSON map) and `VITE_USE_MOCK`, removing `VITE_API_URL`
    - Update `.kiro/steering/tech.md` to replace `VITE_API_URL` with `VITE_CREWS`
    - Change the announcements poll interval to 30 seconds in `docs/api.md` and add a changelog entry
    - Add `<meta name="referrer" content="no-referrer">` to `web/index.html`
    - _Requirements: 1.12, 9.11_

- [x] 2. Core libraries: types, crew registry, API client, token store
  - [x] 2.1 Define Contract types in `src/lib/contractTypes.ts`
    - Add TypeScript types for every request and response shape used by the app, matching `docs/api.md`
    - _Requirements: 3.1_

  - [x] 2.2 Implement the Crew_Registry in `src/lib/crewRegistry.ts`
    - Implement `parseCrewMap` (throws `CrewConfigError`), `resolveCrewBaseUrl`, `listCrewNames`
    - _Requirements: 1.1, 1.2, 1.4, 1.5_

  - [x] 2.3 Implement the Token_Store in `src/lib/tokenStore.ts`
    - Implement `saveToken`, `getToken`, `clearToken` on `sessionStorage` keyed by crew, and the pure `stripTokenParam`
    - _Requirements: 9.1, 9.2, 9.6, 9.10_

  - [x] 2.4 Implement the API_Client in `src/lib/apiClient.ts` and endpoint wrappers in `src/lib/contractApi.ts`
    - `apiRequest` with JSON and multipart bodies, `Accept-Language`, conditional `X-Organizer-Token`, typed `ApiError`, `network_error`, `internal_error`, `Retry-After` handling
    - Thin named wrappers per endpoint so pages never build paths
    - Never log the token
    - _Requirements: 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 2.10_

  - [x] 2.5 Write property test for crew map round-trip
    - **Property 1: Crew map round-trip**
    - **Validates: Requirements 1.1, 1.11**

  - [x] 2.6 Write property test for malformed crew configuration
    - **Property 2: Malformed crew configuration is always rejected**
    - **Validates: Requirements 1.2**

  - [x] 2.7 Write property test for crew base URL resolution
    - **Property 3: Crew base URL resolution is exact**
    - **Validates: Requirements 1.4, 1.5**

  - [x] 2.8 Write property test for stripping `t` from a query string
    - **Property 11: Stripping `t` from a query string preserves every other parameter**
    - **Validates: Requirements 9.2, 9.10**

  - [x] 2.9 Write property test for API error mapping
    - **Property 7: API error responses map faithfully to typed errors**
    - **Validates: Requirements 3.3, 3.4, 3.5**

  - [x] 2.10 Write property test for organizer token header presence
    - **Property 8: Organizer token header presence matches the organizer flag**
    - **Validates: Requirements 3.8, 3.9, 9.5**

- [x] 3. Internationalization
  - [x] 3.1 Implement catalogs, Translator and Locale_Resolver in `src/i18n/`
    - Create `id.json` and `en.json` with identical keys, including every error code, refusal code, `network_error` and the generic fallback
    - Implement `resolveLocale`, `useLocale` (persist to `localStorage`, set `<html lang>`), `t()` with `id` fallback and dev warning, `translateError`, and `Intl` formatting helpers using `id-ID` / `en-US`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.9, 2.11, 2.12, 2.13, 21.1, 21.2, 21.3, 21.5_

  - [x] 3.2 Implement `LanguageSwitcher` in `src/components/LanguageSwitcher.tsx`
    - Offer only the crew's `locales` (prop-driven), `id` and `en` while no Crew_Config is loaded
    - _Requirements: 2.7, 2.8_

  - [x] 3.3 Write property test for locale resolution
    - **Property 4: Locale resolution is total and follows the fallback order**
    - **Validates: Requirements 2.3, 2.4, 2.13**

  - [x] 3.4 Write property test for switcher options
    - **Property 5: Language switcher options match the crew's locales**
    - **Validates: Requirements 2.7**

  - [x] 3.5 Write property test for translation fallback
    - **Property 6: Missing translation keys fall back to the `id` catalog**
    - **Validates: Requirements 2.11**

  - [x] 3.6 Write catalog tests
    - Test that `id.json` and `en.json` have identical keys
    - Test that every error code in the `docs/api.md` error table has a message in both catalogs
    - Test the concrete Locale_Resolver fallback order
    - _Requirements: 22.3, 22.4, 22.5, 22.6_

  - [x] 3.7 Write property test for unknown error codes
    - **Property 33: Unknown error codes never surface as the only visible text**
    - **Validates: Requirements 21.3**

- [x] 4. Shared components and application shell
  - [x] 4.1 Implement shared components in `src/components/`
    - `ErrorState` (translated message and retry), `LoadingState`, `ErrorBoundary`, `ConfirmStep` (equal-prominence cancel and yes)
    - Tap targets of at least 44 px, visible labels and focus
    - _Requirements: 21.4, 21.6, 21.7, 21.9, 21.10, 21.11_

  - [x] 4.2 Implement `App.tsx`, routing, crew picker and crew config loading
    - Parse `VITE_CREWS` once, provide `CrewRegistryContext`, render configuration error page on failure
    - Routes `/`, `/:crew/e/:slug`, `/:crew/o/:slug`, "crew not found" page, `useCrewConfig`, `displayName` heading, `QueryClientProvider`
    - `CrewPicker` page listing crews
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 21.12_

  - [x] 4.3 Write example tests for the shell
    - Test picker links, crew-not-found page, configuration error page, `displayName` heading and `GET /crew` retry UI
    - _Requirements: 1.2, 1.3, 1.5, 1.7, 1.10_

- [x] 5. Mock layer
  - [x] 5.1 Implement MSW setup, in-memory state and crew/event handlers
    - `src/mocks/browser.ts`, `handlers/crew.ts`, `handlers/events.ts`, `data/seriesCrew.ts`, `data/programCrew.ts`
    - Contract-shaped payloads for `kelas-web-dasar` (series) and `pemira-2026` (program), token checks (401 missing, 403 invalid), ask with forwarded fallback, delay, questions, announcements
    - _Requirements: 4.3, 4.4, 4.5, 4.7, 4.8, 4.9, 4.10_

  - [x] 5.2 Implement series, roster and program handlers
    - `handlers/series.ts` (create, exceptions, roster, swap), `handlers/program.ts` (upload, draft, confirm), including Contract error responses used by the UI
    - _Requirements: 4.6, 4.7_

  - [x] 5.3 Wire the Mock_Layer into the app entry and build
    - Dynamic `import()` in `main.tsx` only when `VITE_USE_MOCK=1`, so mock code is absent from production bundles
    - Share handlers with the Vitest Node server from task 1.1
    - _Requirements: 4.1, 4.2, 22.15_

  - [x] 5.4 Write tests for mock handlers
    - Test token 401/403 behavior, shape parity with the Contract, in-memory state visible on the next request
    - _Requirements: 4.5, 4.7, 4.8, 4.9_

- [x] 6. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 7. Public event page
  - [x] 7.1 Implement `Timeline_View`
    - Load and poll `GET /events/{slug}/today` every 30 seconds; session states with text labels; delay banner; `none`, `ended` and `not_found` states; keep stale data with a "could not refresh" notice; single-column layout at 320 px
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9_

  - [x] 7.2 Implement `Announcement_Feed`
    - Poll every 30 seconds with `since`, newest first, plain-text rendering, empty state, Notification permission button and notifications, no notifications on first load, de-duplication by `id`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9_

  - [x] 7.3 Implement `Ask_Box` and `Question_Tracker`
    - 1 to 500 character gating, response classifier (document, faq, forwarded, refusal, unrecognized), Source_Citation, `localStorage` question ids, 30 second polling of pending questions, resume on reopen, `not_found` cleanup, `rate_limited` countdown
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.12, 7.13, 7.14, 7.15_

  - [x] 7.4 Implement series occurrences and mentor on duty
    - `SeriesOccurrences` from `GET /series/{slug}` (moved and skipped rows, hide on `kind_not_supported`) and roster-on-duty rows from `GET /series/{slug}/roster`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.7_

  - [x] 7.5 Compose the `Public_Event_Page`
    - Resolve `kind` from Crew_Config, mount timeline, announcements and ask box always, series sections only for `kind: 'series'`, no `/series` calls for programs, Language_Switcher on the page
    - _Requirements: 1.9, 8.1, 8.6_

  - [x] 7.6 Write property test for announcement de-duplication
    - **Property 18: Unanswered-question and announcement ids are never shown or notified twice**
    - **Validates: Requirements 6.1, 6.2, 6.6, 6.7, 6.9**

  - [x] 7.7 Write property test for ask submit gating
    - **Property 19: Ask box submit gating matches the question-length rule**
    - **Validates: Requirements 7.1**

  - [x] 7.8 Write property test for ask response classification
    - **Property 20: Ask responses are classified into exactly one recognized shape**
    - **Validates: Requirements 7.14**

  - [x] 7.9 Write property test for question id storage round-trip
    - **Property 21: Forwarded and tracked question ids round-trip through storage**
    - **Validates: Requirements 7.5, 7.6, 7.7, 7.8, 7.9, 7.15**

  - [x] 7.10 Write property test for rate-limit disable duration
    - **Property 22: Rate-limited submit disables for exactly the given duration**
    - **Validates: Requirements 7.11**

  - [x] 7.11 Write property test for occurrence and roster rendering
    - **Property 23: Occurrence and roster rendering reflect the data exactly**
    - **Validates: Requirements 8.2, 8.3, 8.4, 8.5**

  - [x] 7.12 Write property test for program pages not calling series endpoints
    - **Property 24: Program-kind pages never call series endpoints**
    - **Validates: Requirements 8.6**

  - [x] 7.13 Write example tests for the timeline
    - Test state labels, delay banner, `none` with `next_date`, `ended`, `not_found` and stale-data notice
    - _Requirements: 5.3, 5.4, 5.5, 5.6, 5.7, 5.8_

- [x] 8. Organizer token flow
  - [x] 8.1 Implement `TokenGate` and the `Organizer_Dashboard` shell
    - Save `t` to `sessionStorage`, strip it with history replace, use the saved token, "organizer link needed" and "organizer link is invalid" screens (no token field, link to the public page)
    - Global organizer-query `onError` that clears the token on `organizer_token_required` / `organizer_token_invalid`
    - Keep the token out of logs, query keys, title and `localStorage`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9_

  - [x] 8.2 Write property test for per-crew token storage
    - **Property 9: Organizer token is saved and scoped per crew**
    - **Validates: Requirements 9.1**

  - [x] 8.3 Write property test for the organizer gate
    - **Property 10: Organizer gate branches correctly on saved-token presence**
    - **Validates: Requirements 9.3, 9.4**

  - [x] 8.4 Write end-to-end token flow tests
    - Test that opening an Organizer_Link removes `t`, stores the token in `sessionStorage` and sends `X-Organizer-Token`
    - Test that the token is absent from `localStorage`, console output and the DOM
    - _Requirements: 22.7, 22.9_

- [x] 9. Organizer delay preview and apply
  - [x] 9.1 Implement `Delay_Panel`
    - Minutes 1 to 240, preview of `shift` and `compress` side by side or stacked, per-session times, `ends_at`, `overrun_minutes`, per-second countdown, expiry handling, Confirm_Step before `delay/apply`, success notice and `reminders_rescheduled`, error handling for `no_pending_delay`, `delay_preview_stale`, `no_event_today`, `event_ended`, `program_not_confirmed`
    - Show for role `timekeeper`
    - _Requirements: 10.1, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.11, 10.12, 10.13_

  - [x] 9.2 Write property test for delay preview rendering
    - **Property 15: Preview and draft payloads render every listed field verbatim** (delay preview portion)
    - **Validates: Requirements 10.5**

  - [x] 9.3 Write example tests for the delay panel
    - Test no `delay/apply` before yes, countdown expiry and stale-preview handling
    - _Requirements: 10.7, 10.11, 10.12, 22.11_

- [x] 10. Organizer question inbox
  - [x] 10.1 Implement `Question_Inbox`
    - Load and poll pending questions every 30 seconds, plain-text rendering, answer of 1 to 2000 characters, "add to FAQ" toggle with Confirm_Step, removal on success, `question_already_answered` refresh, empty state; show for role `concierge`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9_

  - [x] 10.2 Write example tests for the inbox
    - Test answer flow, FAQ confirm gating, `question_already_answered` and HTML-tag text rendered literally
    - _Requirements: 11.3, 11.6, 11.8, 22.11, 22.13_

- [x] 11. Organizer series: create and exceptions
  - [x] 11.1 Implement series form validation helpers
    - Pure validators for the series form and exception form per the Contract rules
    - _Requirements: 12.3, 12.11_

  - [x] 11.2 Implement `Series_Panel`
    - Series form, preview (`confirm: false`), preview rendering with occurrences and reminders, Confirm_Step then `confirm: true`, preview discard on edit, `validation_failed` field mapping (`mapFieldErrors`), `slug_taken`, exception form with preview and confirm, `not_an_occurrence` / `exception_conflict`, cache refresh after confirm
    - Show for `kind: 'series'`
    - _Requirements: 12.1, 12.2, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.12, 12.13, 12.14, 12.15_

  - [x] 11.3 Write property test for confirm-only-after-matching-preview
    - **Property 13: Confirm is only sent for the most recently previewed values**
    - **Validates: Requirements 12.7, 12.8, 12.13**

  - [x] 11.4 Write property test for field-level validation errors
    - **Property 14: Field-level validation errors map to the correct form field and message**
    - **Validates: Requirements 12.9**

  - [x] 11.5 Write property test for series preview rendering
    - **Property 15: Preview and draft payloads render every listed field verbatim** (series preview portion)
    - **Validates: Requirements 12.5**

- [x] 12. Organizer program: upload, draft, correction, confirm
  - [x] 12.1 Implement program upload helpers
    - Pure file-selection validator (count, MIME types, 10 MB each, 25 MB total) and the `FormData` builder that keeps selection order
    - _Requirements: 13.2, 13.3, 13.4_

  - [x] 12.2 Implement `Program_Panel`
    - Upload form and pending state, draft rendering with phases and sessions, warning descriptions and highlighting, correction text of 1 to 2000 characters, Confirm_Step then `confirm` with the on-screen `revision`, `revision_mismatch` discard, upload and parse error handling that keeps draft and text, `slug_taken`, `program_already_confirmed`, hide controls after confirm
    - Show for `kind: 'program'`
    - _Requirements: 13.1, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10, 13.11, 13.12, 13.13, 13.14, 13.15, 13.16, 13.17, 13.18, 13.19, 13.20_

  - [x] 12.3 Write property test for file selection validation
    - **Property 27: Program upload file selection validation matches the Contract's limits**
    - **Validates: Requirements 13.2, 13.3**

  - [x] 12.4 Write property test for multipart ordering
    - **Property 28: Uploaded files become multipart parts in the same order**
    - **Validates: Requirements 13.4**

  - [x] 12.5 Write property test for the confirmed revision
    - **Property 29: Confirm always sends the revision currently on screen**
    - **Validates: Requirements 13.13**

  - [x] 12.6 Write property test for upload and parse errors
    - **Property 30: Upload and part-index errors name the correct file, and parse errors leave local state untouched**
    - **Validates: Requirements 13.16, 13.17**

  - [x] 12.7 Write property test for warning code mapping
    - **Property 16: Warning codes map to the correct description, with a generic fallback for unknown codes**
    - **Validates: Requirements 13.7, 13.8**

  - [x] 12.8 Write property test for draft rendering
    - **Property 15: Preview and draft payloads render every listed field verbatim** (program draft portion)
    - **Validates: Requirements 13.6**

  - [x] 12.9 Write example test for `revision_mismatch`
    - Test that the Confirm_Step is discarded and `current_revision` is shown
    - _Requirements: 13.15, 22.12_

- [x] 13. Plugin registry, roster and phases
  - [x] 13.1 Implement `Roster_Panel` in `src/plugins/RosterPanel.tsx`
    - Load roster, show members, unavailable dates, assignments, `counts`, `role` label and the `balanced` notice
    - Member editing with validation (slug-format unique ids, names 1 to 80 characters, 1 to 100 members, at most 366 unique dates), Confirm_Step before save and before swap, `member_unavailable`, `swap_invalid`, `roster_empty` errors
    - _Requirements: 14.5, 14.6, 14.7, 14.8, 14.9, 14.10, 14.11_

  - [x] 13.2 Implement `Phases_Panel` in `src/plugins/PhasesPanel.tsx`
    - Timeline ordered by `start_date`, current phase marked with a text label, data from the confirmed program already loaded for the dashboard
    - _Requirements: 14.12, 14.13_

  - [x] 13.3 Implement the Plugin_Registry and compose the dashboard
    - `src/plugins/registry.ts` with `roster`, `molor`, `phases`; `renderPlugins` in config order, skips unknown ids, passes `config` unchanged, per-plugin `ErrorBoundary`
    - Compose the `Organizer_Dashboard` by role and kind (Delay_Panel, Question_Inbox, Series_Panel, Program_Panel, plugins) and render the roster plugin on the public page where required
    - _Requirements: 8.4, 10.2, 14.1, 14.2, 14.3, 14.4, 14.14_

  - [x] 13.4 Write property test for plugin rendering
    - **Property 25: Plugin rendering is ordered, skips unknown ids, and isolates failures**
    - **Validates: Requirements 14.1, 14.2, 14.3, 14.4, 14.14, 22.10**

  - [x] 13.5 Write property test for series, exception and roster form validation
    - **Property 26: Roster and series form validation accepts only in-bounds values**
    - **Validates: Requirements 12.3, 12.11, 14.5, 14.6**

  - [x] 13.6 Write property test for member-unavailable errors
    - **Property 31: Member-unavailable errors name the correct member**
    - **Validates: Requirements 14.10**

  - [x] 13.7 Write property test for phase ordering
    - **Property 32: Phase timeline is ordered and marks exactly the current phase**
    - **Validates: Requirements 14.12**

- [x] 14. Cross-cutting safety properties
  - [x] 14.1 Write property test for literal text rendering
    - **Property 17: Untrusted text is always rendered as literal text**
    - **Validates: Requirements 6.3, 7.12, 7.13, 11.3, 13.11, 21.4, 21.5, 21.8**

  - [x] 14.2 Write property test for Confirm_Step gating
    - **Property 12: A scheduling or broadcasting mutation is never sent before an explicit Confirm_Step yes**
    - **Validates: Requirements 10.11, 11.6, 12.6, 13.20, 14.7, 14.8, 21.6**

  - [x] 14.3 Write test for organizer auth error handling
    - Test that `organizer_token_required` and `organizer_token_invalid` from any panel clear the token and show the invalid-link screen
    - _Requirements: 9.7, 9.8_

- [ ] 15. Cloudflare Pages deployment
  - [x] 15.1 Add deployment files and docs
    - Create `public/_redirects` (`/* /index.html 200`), add `web/README.md` with build settings (root `web`, command `npm run build`, output `dist`, `VITE_CREWS`, `VITE_USE_MOCK`)
    - Confirm `.env.local` and secrets are gitignored and absent from the output
    - _Requirements: 15.1, 15.2, 15.5, 15.6_

  - [ ] 15.2 Write build verification test
    - Test that `_redirects` is in `dist` and that a build without `VITE_USE_MOCK` contains no Mock_Layer code or MSW worker registration
    - _Requirements: 15.2, 15.3, 15.4_

- [x] 16. Checkpoint - M1 gate: `npm test`, `npm run build` and `npm run lint` pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 17. [M2] Check-in
  - [x] 17.1 Implement the organizer check-in screen
    - Load `GET /events/{slug}/checkin-code`, show `code`, `opens_at`, `closes_at` in large type, handle `no_event_today` and `program_not_confirmed`
    - Add mock handler and types
    - _Requirements: 16.1, 16.2_

  - [x] 17.2 Implement the public check-in form
    - `name` of 1 to 80 characters, `code`, send saved `attendee_id`, persist the returned id, show attendance, `already_checked_in` message, `checkin_code_invalid` / `checkin_closed` / `no_event_today` errors, name rendered as plain text
    - Add mock handler
    - _Requirements: 16.3, 16.4, 16.5, 16.6, 16.7, 16.8_

  - [x] 17.3 Write tests for check-in
    - Test attendee id persistence, closed window with `opens_at`, and HTML in names rendered as text
    - _Requirements: 16.4, 16.5, 16.7, 16.8_

- [x] 18. [M2] Recap and lessons
  - [x] 18.1 Implement the recap panel
    - For role `archivist`, load `GET /events/{slug}/recap`, show statistics and `by_date`, list lessons as plain text newest first, submit lessons of 1 to 1000 characters, map `validation_failed`
    - Add mock handlers and types
    - _Requirements: 17.1, 17.2, 17.3, 17.4_

  - [x] 18.2 Write tests for recap and lessons
    - Test statistics rendering, lesson submission and field errors
    - _Requirements: 17.1, 17.3, 17.4_

- [x] 19. [M2] Handover
  - [x] 19.1 Implement the handover plugin
    - Register `handover` in the Plugin_Registry; load `GET /programs/{slug}/handover`; render Markdown with raw HTML disabled; handle `program_not_confirmed` and `kind_not_supported`
    - Add mock handler
    - _Requirements: 18.1, 18.2, 18.3_

  - [x] 19.2 Write test that Markdown HTML is not rendered
    - Use fast-check over Markdown strings containing HTML tags and assert no element is created from them
    - _Requirements: 18.2, 18.4_

- [ ] 20. [M2] Promos review
  - [x] 20.1 Implement the promos panel
    - For role `promoter`, load promos newest first, plain-text `script`, `caption`, `reject_reason`, authenticated media preview as `video` or `img`, approve and reject only when `ready`, Confirm_Step before `approve`, `promo_not_ready` refresh, reject reason of at most 500 characters
    - Register `promos` in the Plugin_Registry; add mock handlers
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.8, 19.9_

  - [ ] 20.2 Write tests for promos
    - Test approve gating before yes, buttons only for `ready`, and `promo_not_ready`
    - _Requirements: 19.4, 19.5, 19.6, 19.8, 19.9_

- [ ] 21. [M2] Calendar link and homework gating
  - [x] 21.1 Implement the calendar subscribe link
    - Link to `{apiBaseUrl}/events/{slug}/calendar.ics?lang={locale}`, update `lang` when the locale changes, copy-link button with translated confirmation
    - _Requirements: 20.1, 20.2, 20.3_

  - [ ] 21.2 Write tests for the calendar link and homework gating
    - Test the link follows the active locale and that a listed `homework` plugin is skipped as an unknown id until the Contract defines it
    - _Requirements: 20.2, 20.4, 20.6_

- [ ] 22. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- M2 work (tasks 17 to 22) starts only after the M1 gate at task 16 passes
- The homework panel (Requirement 20.4, 20.5) is intentionally not built: `docs/api.md` defines no homework endpoint, so the Contract, types and mocks must be extended first
- Each property test lives in its own file named after its property number, so tests never write to the same file
- Each task that adds user-facing strings adds keys to both `id.json` and `en.json`; such tasks are placed in separate waves
- Property tests use fast-check with at least 100 runs and a comment `Feature: web, Property N: ...`
- Each property test validates a design property; unit and example tests cover specific cases and edge cases

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["2.1", "2.2", "2.3"] },
    { "id": 2, "tasks": ["2.4", "2.5", "2.6", "2.7", "2.8"] },
    { "id": 3, "tasks": ["2.9", "2.10", "3.1"] },
    { "id": 4, "tasks": ["3.2", "3.3", "3.4", "3.5", "3.6", "3.7"] },
    { "id": 5, "tasks": ["4.1", "5.1"] },
    { "id": 6, "tasks": ["4.2", "5.2"] },
    { "id": 7, "tasks": ["4.3", "5.3"] },
    { "id": 8, "tasks": ["5.4"] },
    { "id": 9, "tasks": ["6"] },
    { "id": 10, "tasks": ["7.1"] },
    { "id": 11, "tasks": ["7.2", "7.13"] },
    { "id": 12, "tasks": ["7.3", "7.6"] },
    { "id": 13, "tasks": ["7.4", "7.7", "7.8", "7.9", "7.10"] },
    { "id": 14, "tasks": ["7.5", "7.11"] },
    { "id": 15, "tasks": ["7.12"] },
    { "id": 16, "tasks": ["8.1"] },
    { "id": 17, "tasks": ["9.1", "8.2", "8.3", "8.4"] },
    { "id": 18, "tasks": ["10.1", "9.2", "9.3"] },
    { "id": 19, "tasks": ["11.1", "10.2"] },
    { "id": 20, "tasks": ["11.2"] },
    { "id": 21, "tasks": ["12.1", "11.3", "11.4", "11.5"] },
    { "id": 22, "tasks": ["12.2", "12.3", "12.4"] },
    { "id": 23, "tasks": ["13.1", "12.5", "12.6", "12.7", "12.8", "12.9"] },
    { "id": 24, "tasks": ["13.2", "13.5", "13.6"] },
    { "id": 25, "tasks": ["13.3", "13.7"] },
    { "id": 26, "tasks": ["13.4", "14.1", "14.2", "14.3"] },
    { "id": 27, "tasks": ["15.1"] },
    { "id": 28, "tasks": ["15.2"] },
    { "id": 29, "tasks": ["16"] },
    { "id": 30, "tasks": ["17.1"] },
    { "id": 31, "tasks": ["17.2"] },
    { "id": 32, "tasks": ["17.3", "18.1"] },
    { "id": 33, "tasks": ["18.2", "19.1"] },
    { "id": 34, "tasks": ["19.2", "20.1"] },
    { "id": 35, "tasks": ["20.2", "21.1"] },
    { "id": 36, "tasks": ["21.2"] },
    { "id": 37, "tasks": ["22"] }
  ]
}
```
