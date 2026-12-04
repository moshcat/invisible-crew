# Requirements Document

## Introduction

This spec covers `web/`: ONE React 19 + Vite + TypeScript app that serves any crew. It implements the client side of `docs/api.md` exactly and follows `.kiro/steering/web.md`, `tech.md`, `structure.md` and `product.md`. The UI learns what to render from `GET /crew` (`kind`, `roles`, `plugins`). No crew name appears in code.

Each crew is a separate backend. The app reads `VITE_CREWS`, a JSON map `{crewName: apiBaseUrl}`, and prefixes every route with the crew name. This replaces the single `VITE_API_URL` of the current `web/.env.example`, so `.env.example` and `.kiro/steering/tech.md` must be updated in the same change.

Milestones match the core spec (`.kiro/specs/core/requirements.md`). Every requirement carries an [M1] or [M2] marker. Requirements are numbered in delivery order, so M1 requirements come first and M2 requirements last.

### Delivery-order constraint (for the tasks phase)

The tasks phase MUST keep this order, and M2 work starts only once M1 is demo-ready:

1. Crew registry, routing, i18n, MSW (Requirements 1 to 4)
2. Public event page: today, announcements, ask (5 to 8)
3. Organizer token flow (9)
4. Delay preview and apply (10)
5. Question inbox (11)
6. Series create and exceptions (12)
7. Program upload, draft, confirm (13)
8. Roster panel (14)
9. Deploy to Cloudflare Pages (15)
10. M2 items (16 to 20)

Requirement 21 (error and confirm rules) and Requirement 22 (tests) are cross-cutting [M1]. They apply to every step and the test setup is built in step 1.

### Known contract differences to resolve in the same change

- `docs/api.md` says the announcements page polls every 60 seconds. This spec polls every 30 seconds. `docs/api.md` MUST be updated to 30 seconds and a changelog entry added.
- `docs/api.md` defines no endpoint for the `homework` plugin. The M2 homework panel (Requirement 20) needs the contract extended first.

## Milestones

- **M1 (demo-critical)**: Requirements 1 to 15, 21 and 22.
- **M2 (only if time remains)**: Requirements 16 to 20.
- **Gate**: M2 work starts only once the M1 acceptance criteria pass in `npm run build`, `npm run lint` and `npm test`, and both sample crews work end to end against the MSW mocks.

## Glossary

- **Web_App**: The React application under `web/`.
- **Contract**: `docs/api.md`, the HTTP contract between Web_App and the backends.
- **Crew_Registry**: The Web_App component that parses `VITE_CREWS` into a map of crew name to API base URL.
- **API_Client**: The Web_App component that sends requests to a crew's API base URL, adds `Accept-Language` and `X-Organizer-Token`, and turns non-2xx responses into typed errors.
- **Crew_Config**: The response of `GET /crew` for one crew (`name`, `displayName`, `kind`, `default_locale`, `locales`, `roles`, `plugins`).
- **Plugin_Registry**: The Web_App component that maps a plugin `id` to the React component(s) that render it.
- **Message_Catalog**: One of `src/i18n/id.json` and `src/i18n/en.json`.
- **Translator**: The `t()` helper that returns a Message_Catalog string for a key.
- **Locale_Resolver**: The Web_App component that picks the active locale (`id` or `en`).
- **Language_Switcher**: The control that lets the user change the active locale.
- **Error_Code**: The machine-readable `error.code` of a non-2xx response, or a refusal code returned by `POST /events/{slug}/ask`.
- **Mock_Layer**: The MSW worker and handlers under `src/mocks/`, active only when `VITE_USE_MOCK=1`.
- **Crew_Picker**: The page at `/` that lists the crews from the Crew_Registry.
- **Organizer_Link**: The URL `/:crew/o/:slug?t=TOKEN` that an operator gives to organizers.
- **Token_Store**: The Web_App component that keeps the organizer token in `sessionStorage`.
- **Public_Event_Page**: The page at `/:crew/e/:slug`, used by attendees.
- **Organizer_Dashboard**: The page at `/:crew/o/:slug`, used by organizers.
- **Timeline_View**: The Public_Event_Page section that shows today's sessions from `GET /events/{slug}/today`.
- **Announcement_Feed**: The Public_Event_Page section that shows items from `GET /events/{slug}/announcements`.
- **Ask_Box**: The Public_Event_Page section that submits questions to `POST /events/{slug}/ask`.
- **Question_Tracker**: The Web_App component that stores forwarded `question_id` values in `localStorage` and polls `GET /questions/{id}`.
- **Source_Citation**: The display of an answer's `source` (document, section, quote).
- **Confirm_Step**: A UI step that shows what will be scheduled or broadcast and requires an explicit yes.
- **Delay_Panel**: The Organizer_Dashboard component for delay preview and apply. The `molor` plugin id maps to it.
- **Question_Inbox**: The Organizer_Dashboard component that lists and answers forwarded questions.
- **Series_Panel**: The Organizer_Dashboard component for creating a series and adding exceptions.
- **Program_Panel**: The Organizer_Dashboard component for program upload, draft review, correction and confirm.
- **Roster_Panel**: The component that the `roster` plugin id maps to.
- **Phases_Panel**: The component that the `phases` plugin id maps to.
- **Organizer**: A person holding the organizer token.
- **Attendee**: A person using only public endpoints.

## Requirements

### Requirement 1: [M1] Crew registry and crew-prefixed routing

**User Story:** As a judge, I want one app that reaches several crew backends by URL, so that I can demo different crews without a rebuild.

#### Acceptance Criteria

1. WHEN the Web_App starts, THE Crew_Registry SHALL parse `VITE_CREWS` as a JSON object whose keys are crew names and whose values are absolute API base URLs.
2. IF `VITE_CREWS` is missing, is not valid JSON, is not an object, or holds a value that is not an absolute `http` or `https` URL, THEN THE Web_App SHALL show a translated configuration error page instead of the application.
3. WHEN the URL path is `/`, THE Crew_Picker SHALL list every crew from the Crew_Registry as a link to `/:crew`.
4. WHEN the URL path starts with `/:crew`, THE Web_App SHALL send every request for that crew to the base URL that the Crew_Registry holds for `:crew`.
5. IF `:crew` is not a key of the Crew_Registry, THEN THE Web_App SHALL show a translated "crew not found" page with a link to `/`.
6. WHEN a crew route is opened, THE Web_App SHALL load `GET /crew` from that crew's base URL with TanStack React Query.
7. IF `GET /crew` fails, THEN THE Web_App SHALL show the translated message for the Error_Code with a retry button.
8. THE Web_App SHALL contain no crew name in source code, including `src/mocks/` handlers' routing logic.
9. THE Web_App SHALL render only the pages, sections and plugins that the Crew_Config `kind`, `roles` and `plugins` allow.
10. WHEN a crew route is opened, THE Web_App SHALL show `displayName` from the Crew_Config as the page heading.
11. FOR ALL objects of string keys and absolute `http` or `https` URL values, serializing to JSON then parsing with the Crew_Registry SHALL produce an equal map (round-trip property).
12. THE Web_App SHALL update `web/.env.example` to document `VITE_CREWS` and `VITE_USE_MOCK`.

### Requirement 2: [M1] Internationalization

**User Story:** As an Attendee or Organizer, I want the app in Indonesian or English, so that I can read it in my language.

#### Acceptance Criteria

1. THE Web_App SHALL take every user-facing string from `src/i18n/id.json` or `src/i18n/en.json` through the Translator.
2. THE Message_Catalogs SHALL contain exactly the same set of keys.
3. WHEN the Web_App needs the initial locale, THE Locale_Resolver SHALL choose the first available of: the user's saved choice, the Crew_Config `default_locale`, the browser language if it is `id` or `en`, and finally `id`.
4. IF the saved choice, `default_locale` or browser language is not in the crew's `locales`, THEN THE Locale_Resolver SHALL skip it and continue with the next source.
5. WHEN the active locale changes, THE Web_App SHALL set `<html lang>` to the active locale.
6. WHEN the user selects a locale in the Language_Switcher, THE Web_App SHALL save the choice in `localStorage` and apply the locale without a page reload.
7. THE Language_Switcher SHALL be visible on every page and SHALL offer only the locales in the Crew_Config `locales`.
8. WHILE no Crew_Config is loaded, THE Language_Switcher SHALL offer `id` and `en`.
9. THE Web_App SHALL format dates, times and numbers with `Intl` using `id-ID` for `id` and `en-US` for `en`, in the timezone of the event.
10. THE API_Client SHALL send the active locale as `Accept-Language` on every request.
11. IF a message key is missing at runtime, THEN THE Translator SHALL return the `id` string for that key and SHALL log a warning in development.
12. THE Translator SHALL return `data` values (titles, names, agenda items, organizer answers, quoted sources) unchanged and untranslated.
13. FOR ALL Accept-Language-like input strings, THE Locale_Resolver SHALL return `id` or `en` and SHALL NOT throw.

### Requirement 3: [M1] API client and typed contract

**User Story:** As a maker, I want one client that matches the Contract exactly, so that frontend, mocks and backend stay consistent.

#### Acceptance Criteria

1. THE Web_App SHALL define TypeScript types for every request and response shape of the Contract that the Web_App uses.
2. THE API_Client SHALL send JSON requests with `Content-Type: application/json` and SHALL send `POST /programs` as `multipart/form-data`.
3. WHEN the API_Client receives a non-2xx response with an `error.code`, THE API_Client SHALL throw a typed error that holds the `code`, the HTTP status and `details`.
4. IF a non-2xx response has no readable `error.code`, THEN THE API_Client SHALL throw a typed error with the code `internal_error`.
5. IF a network failure occurs, THEN THE API_Client SHALL throw a typed error with the code `network_error`.
6. WHEN a response carries `Retry-After` on `rate_limited`, THE API_Client SHALL expose `retry_after_seconds` from `details`.
7. THE API_Client SHALL send a request only to the base URL of the crew in the current route.
8. WHEN an Organizer endpoint is called, THE API_Client SHALL add `X-Organizer-Token` from the Token_Store.
9. THE API_Client SHALL NOT send `X-Organizer-Token` on Public endpoints.
10. THE API_Client SHALL NOT write the token or the full Organizer_Link to the console, to error messages or to rendered output.

### Requirement 4: [M1] Mock layer for both sample crews

**User Story:** As a judge, I want the app to work with no backend, so that I can see a full demo of both crews.

#### Acceptance Criteria

1. WHERE `VITE_USE_MOCK` equals `1`, THE Web_App SHALL start the Mock_Layer with a dynamic `import()` before rendering.
2. WHERE `VITE_USE_MOCK` is not `1`, THE Web_App SHALL NOT include Mock_Layer modules in the production bundle.
3. THE Mock_Layer SHALL serve one series crew and one program crew as two separate base URLs from `VITE_CREWS`.
4. THE Mock_Layer SHALL serve the series `kelas-web-dasar` and the program `pemira-2026` with the example payloads of the Contract.
5. THE Mock_Layer SHALL return the same shapes as the Contract and SHALL NOT add mock-only fields or endpoints.
6. THE Mock_Layer SHALL implement every endpoint that Requirements 5 to 14 use, including the error responses in the Contract that those requirements handle.
7. THE Mock_Layer SHALL keep state in memory so that a delay apply, a question answer, a series exception, a roster change and a program confirm are visible on the next poll.
8. WHEN the Mock_Layer receives an Organizer request without `X-Organizer-Token`, THE Mock_Layer SHALL respond `401 organizer_token_required`.
9. WHEN the Mock_Layer receives an Organizer request with a token other than a fixed demo token, THE Mock_Layer SHALL respond `403 organizer_token_invalid`.
10. WHEN the Mock_Layer receives `ask` for a question that has no FAQ or document match, THE Mock_Layer SHALL respond with a forwarded answer that holds a `question_id`.

### Requirement 5: [M1] Public event page: today timeline

**User Story:** As an Attendee, I want to see today's schedule and its live status, so that I know what is happening now.

#### Acceptance Criteria

1. WHEN `/:crew/e/:slug` is opened, THE Timeline_View SHALL load `GET /events/{slug}/today`.
2. WHILE the Public_Event_Page is open, THE Timeline_View SHALL poll `GET /events/{slug}/today` every 30 seconds.
3. THE Timeline_View SHALL show each session with its title, start and end time, location and its state `done`, `live` or `upcoming`, and SHALL mark the three states with different text labels and not by color alone.
4. WHEN `delay` is not `null`, THE Timeline_View SHALL show a banner with the delay minutes, the applied plan and the applied time.
5. WHEN `status` is `none`, THE Timeline_View SHALL show a translated "no event today" message and, WHEN `next_date` is not `null`, the next date formatted with `Intl`.
6. WHEN `status` is `ended`, THE Timeline_View SHALL show a translated "event ended" message above the sessions.
7. IF `GET /events/{slug}/today` returns `not_found`, THEN THE Public_Event_Page SHALL show the translated message for `not_found`.
8. IF a poll fails after a successful load, THEN THE Timeline_View SHALL keep the last data on screen and SHALL show a translated "could not refresh" notice.
9. THE Public_Event_Page SHALL use a single-column layout without horizontal scrolling at a 320 px viewport width.

### Requirement 6: [M1] Public event page: announcements

**User Story:** As an Attendee, I want to see reminders and notices and get a browser notification, so that I do not miss a change.

#### Acceptance Criteria

1. WHEN the Public_Event_Page is opened, THE Announcement_Feed SHALL load `GET /events/{slug}/announcements`.
2. WHILE the Public_Event_Page is open, THE Announcement_Feed SHALL poll every 30 seconds and SHALL pass `since` set to the newest `sent_at` it has already shown.
3. THE Announcement_Feed SHALL show announcements newest first, each with `text` and `sent_at`, and SHALL render `text` as plain text.
4. WHEN the list is empty, THE Announcement_Feed SHALL show a translated empty state.
5. WHEN the Notification permission is `default`, THE Announcement_Feed SHALL show a button that requests the permission, and SHALL request the permission only after the user taps it.
6. WHILE the page is open and the Notification permission is `granted`, WHEN a poll returns an announcement with an `id` not shown before, THE Announcement_Feed SHALL show a browser Notification with the announcement `text`.
7. WHEN the first load returns existing announcements, THE Announcement_Feed SHALL NOT show browser Notifications for them.
8. IF the Notification API is unavailable or the permission is `denied`, THEN THE Announcement_Feed SHALL keep working without Notifications and SHALL show a translated hint when the permission is `denied`.
9. FOR ALL sequences of poll responses, THE Announcement_Feed SHALL show each announcement `id` at most once (invariant).

### Requirement 7: [M1] Public event page: ask box and forwarded questions

**User Story:** As an Attendee, I want to ask a question and get a sourced answer or an answer from the organizers later, so that I can rely on what I read.

#### Acceptance Criteria

1. THE Ask_Box SHALL accept 1 to 500 characters and SHALL disable submit outside that range.
2. WHEN the Attendee submits a question, THE Ask_Box SHALL send `POST /events/{slug}/ask` with `{q}`.
3. WHEN the response holds `answer` and a `source` of kind `document`, THE Ask_Box SHALL show the answer and the Source_Citation with `document`, `section` and `quote` exactly as returned.
4. WHEN the response holds `answer` and a `source` of kind `faq`, THE Ask_Box SHALL show the answer and a translated "from the FAQ" label.
5. WHEN the response holds `forwarded: true`, THE Question_Tracker SHALL save `question_id` with the event slug in `localStorage` and THE Ask_Box SHALL show a translated "forwarded to the organizers" message.
6. WHILE a saved question has status `pending`, THE Question_Tracker SHALL poll `GET /questions/{id}` every 30 seconds while the page is open.
7. WHEN `GET /questions/{id}` returns status `answered`, THE Question_Tracker SHALL show the `answer` as plain text and SHALL stop polling that question.
8. WHEN the Public_Event_Page is opened and `localStorage` holds saved questions for the event, THE Question_Tracker SHALL resume polling the pending ones.
9. IF `GET /questions/{id}` returns `not_found`, THEN THE Question_Tracker SHALL remove that id from `localStorage` and SHALL show the translated message for `not_found`.
10. WHEN the response holds `refused` with `opinion_refused` or `out_of_scope`, THE Ask_Box SHALL show the translated message for that code.
11. IF `ask` fails with `rate_limited`, THEN THE Ask_Box SHALL show the translated message and SHALL disable submit for `retry_after_seconds`.
12. THE Ask_Box SHALL render the question text, answers, `document`, `section` and `quote` as plain text and SHALL NOT use `dangerouslySetInnerHTML`.
13. THE Ask_Box SHALL display `document`, `section` and `quote` without translation.
14. THE Ask_Box SHALL treat the response as an answer only when it matches exactly one of the three response shapes of the Contract, and SHALL otherwise show the generic error.
15. FOR ALL lists of question ids, saving to `localStorage` then loading SHALL return the same list (round-trip property).

### Requirement 8: [M1] Public event page: series occurrences and mentor on duty

**User Story:** As an Attendee of a series, I want to see upcoming meetings and who is on duty, so that I can plan to attend.

#### Acceptance Criteria

1. WHERE the Crew_Config `kind` is `series`, THE Public_Event_Page SHALL load `GET /series/{slug}` and SHALL show the upcoming occurrences with date, start, end and location.
2. WHEN an occurrence has `moved_from` not `null`, THE Public_Event_Page SHALL mark it as moved and SHALL show the original date.
3. WHEN a date of `exceptions` has `action` equal to `skip`, THE Public_Event_Page SHALL show that date as skipped, in a distinct row with a translated "skipped" label.
4. WHERE the `roster` plugin is listed and the role `roster` is enabled, THE Public_Event_Page SHALL load `GET /series/{slug}/roster` and SHALL show the member on duty for each listed occurrence, using the `role` label from the response.
5. WHEN an assignment has `member_id` equal to `null`, THE Public_Event_Page SHALL show a translated "no one available" label for that date.
6. WHERE the Crew_Config `kind` is `program`, THE Public_Event_Page SHALL NOT call any `/series` endpoint.
7. IF `GET /series/{slug}` returns `kind_not_supported`, THEN THE Public_Event_Page SHALL hide the occurrences section.

### Requirement 9: [M1] Organizer token flow

**User Story:** As an Organizer, I want to open one link and be signed in, so that I need no password and the token does not stay in the address bar.

#### Acceptance Criteria

1. WHEN `/:crew/o/:slug` is opened with a `t` query parameter, THE Token_Store SHALL save its value in `sessionStorage` under a key scoped to the crew name.
2. WHEN the token is saved, THE Web_App SHALL remove `t` from the URL with a history replace, so that the token is not in the address bar or in the history, and SHALL keep the other query parameters.
3. WHEN `/:crew/o/:slug` is opened without `t` and `sessionStorage` holds a token for the crew, THE Organizer_Dashboard SHALL use the saved token.
4. WHEN `/:crew/o/:slug` is opened without `t` and without a saved token, THE Web_App SHALL show the translated "organizer link needed" screen.
5. THE API_Client SHALL send the token as `X-Organizer-Token` on every Organizer request.
6. THE Web_App SHALL NOT log, render or store the token anywhere other than `sessionStorage`, including `localStorage`, error messages, React Query keys and the document title.
7. IF an Organizer request fails with `organizer_token_required` or `organizer_token_invalid`, THEN THE Web_App SHALL remove the saved token and SHALL show the translated "organizer link is invalid" screen.
8. THE "organizer link is invalid" screen SHALL NOT offer a field to type a token and SHALL link to the Public_Event_Page of the same event.
9. WHEN the browser tab is closed, THE token SHALL no longer be available, because it lives only in `sessionStorage`.
10. FOR ALL token strings and query strings, removing `t` from the URL SHALL produce a URL whose query does not contain `t` and keeps every other parameter unchanged (invariant).
11. THE Web_App SHALL set `Referrer-Policy: no-referrer` through a `<meta name="referrer">` tag in `index.html`, so that the Organizer_Link is not leaked to other sites.

### Requirement 10: [M1] Organizer delay: preview and apply

**User Story:** As an Organizer, I want to compare "shift" and "compress" before I apply one, so that I can choose with full information.

#### Acceptance Criteria

1. WHERE the role `timekeeper` is enabled, THE Organizer_Dashboard SHALL show the Delay_Panel.
2. WHERE the `molor` plugin is listed and the role `timekeeper` is enabled, THE Plugin_Registry SHALL render the Delay_Panel once at the position of that plugin.
3. THE Delay_Panel SHALL accept an integer number of minutes from 1 to 240 and SHALL disable submit outside that range.
4. WHEN the Organizer submits minutes, THE Delay_Panel SHALL send `POST /events/{slug}/delay` and SHALL show the `shift` and `compress` plans side by side on wide screens and stacked on narrow screens.
5. THE Delay_Panel SHALL show for each plan the new start and end time of every session, `ends_at` and `overrun_minutes`.
6. THE Delay_Panel SHALL show a countdown to `expires_at` that updates every second.
7. WHEN the countdown reaches zero, THE Delay_Panel SHALL remove the apply buttons and SHALL show a translated "preview expired" message with a button to request a new preview.
8. WHEN the Organizer taps "apply" on one plan, THE Delay_Panel SHALL show the Confirm_Step with the plan name, the new session times, `ends_at`, `overrun_minutes` and a translated statement that the change updates the public timeline and posts an announcement.
9. WHEN the Organizer gives the explicit yes in the Confirm_Step, THE Delay_Panel SHALL send `POST /events/{slug}/delay/apply` with `{plan}`.
10. WHEN the apply succeeds, THE Delay_Panel SHALL show the `notice.text` as plain text and the number of `reminders_rescheduled`.
11. THE Delay_Panel SHALL NOT call `delay/apply` without a prior Confirm_Step yes.
12. IF the apply fails with `no_pending_delay` or `delay_preview_stale`, THEN THE Delay_Panel SHALL show the translated message and SHALL offer a new preview.
13. IF the preview fails with `no_event_today`, `event_ended` or `program_not_confirmed`, THEN THE Delay_Panel SHALL show the translated message for that code.

### Requirement 11: [M1] Organizer question inbox

**User Story:** As an Organizer, I want to answer forwarded questions and optionally add them to the FAQ, so that the same question is answered automatically next time.

#### Acceptance Criteria

1. WHERE the role `concierge` is enabled, THE Organizer_Dashboard SHALL show the Question_Inbox.
2. WHEN the Question_Inbox is opened, THE Question_Inbox SHALL load `GET /events/{slug}/questions?status=pending`, newest first, and SHALL poll every 30 seconds while open.
3. THE Question_Inbox SHALL render each `q` as plain text with its `asked_at` formatted with `Intl`.
4. WHEN the Organizer submits an answer of 1 to 2000 characters, THE Question_Inbox SHALL send `POST /questions/{id}/answer` with `{answer, add_to_faq}`.
5. THE Question_Inbox SHALL show an "add to FAQ" toggle, off by default, for each question.
6. WHEN the Organizer submits with "add to FAQ" on, THE Question_Inbox SHALL show a Confirm_Step that states the answer will also be used for matching future questions, before sending.
7. WHEN the answer succeeds, THE Question_Inbox SHALL remove the question from the pending list.
8. IF the answer fails with `question_already_answered`, THEN THE Question_Inbox SHALL show the translated message and SHALL refresh the list.
9. WHEN the pending list is empty, THE Question_Inbox SHALL show a translated empty state.

### Requirement 12: [M1] Organizer series: create and exceptions

**User Story:** As an Organizer of a series, I want to see the schedule and reminders before I confirm, so that nothing is scheduled by surprise.

#### Acceptance Criteria

1. WHERE the Crew_Config `kind` is `series`, THE Organizer_Dashboard SHALL show the Series_Panel.
2. THE Series_Panel SHALL provide a form for `slug`, `title`, `timezone`, `location`, the recurrence (`freq`, `interval`, `weekdays`, `start_date`, and one of `until` or `count`), `start_time`, the agenda items (`title`, `minutes`, `min_minutes`) and the reminders (`template`, `before_minutes`).
3. THE Series_Panel SHALL validate the form before sending, using the rules of the Contract for slug format, `interval`, `weekdays`, `count` from 1 to 520, `min_minutes` not above `minutes`, and a total agenda length from 1 to 1440 minutes.
4. WHEN the Organizer submits the form, THE Series_Panel SHALL send `POST /series` with `"confirm": false`.
5. WHEN the preview returns, THE Series_Panel SHALL show the occurrences, the `occurrence_count`, the rendered reminders with `send_at` and `text`, and the `reminder_count`, and SHALL state that nothing is scheduled yet.
6. WHEN the Organizer gives the explicit yes in the Confirm_Step, THE Series_Panel SHALL send the same request with `"confirm": true`.
7. THE Series_Panel SHALL NOT send `"confirm": true` without a prior preview of the same form values.
8. WHEN the form values change after a preview, THE Series_Panel SHALL discard the preview and require a new one.
9. IF the request fails with `validation_failed`, THEN THE Series_Panel SHALL map each `details.fields[].path` to its form field and show the translated message for the field code `required`, `invalid`, `too_short`, `too_long`, `out_of_range` or `unknown_field`.
10. IF the request fails with `slug_taken`, THEN THE Series_Panel SHALL show the translated message at the `slug` field.
11. THE Series_Panel SHALL provide an exception form with an occurrence `date`, an `action` of `skip` or `move`, and a `to` datetime that is required for `move` and absent for `skip`.
12. WHEN the Organizer submits an exception, THE Series_Panel SHALL send `POST /series/{slug}/exceptions` with `"confirm": false` and SHALL show the affected occurrence, `reminders_cancelled`, `reminders_scheduled` and the `notice.text` that will be announced.
13. WHEN the Organizer gives the explicit yes in the Confirm_Step for an exception, THE Series_Panel SHALL send the same request with `"confirm": true`.
14. IF an exception request fails with `not_an_occurrence` or `exception_conflict`, THEN THE Series_Panel SHALL show the translated message with the `date` from `details`.
15. WHEN a series is confirmed or an exception is confirmed, THE Web_App SHALL refresh the cached series, today and announcements data.

### Requirement 13: [M1] Organizer program: upload, draft, correction, confirm

**User Story:** As an Organizer of a program, I want to upload my plans, check the draft and its warnings, and confirm only the revision I reviewed, so that a wrong schedule never goes live.

#### Acceptance Criteria

1. WHERE the Crew_Config `kind` is `program`, THE Organizer_Dashboard SHALL show the Program_Panel.
2. THE Program_Panel SHALL let the Organizer pick 1 to 5 files of type `image/jpeg`, `image/png`, `application/pdf`, `text/plain` or `text/markdown`, each at most 10 MB and 25 MB in total, and SHALL provide fields for `slug`, and optionally `title` and `timezone`.
3. IF the selection violates the file count, type or size limits, THEN THE Program_Panel SHALL show the translated message before sending.
4. WHEN the Organizer submits the upload, THE Program_Panel SHALL send `POST /programs` as `multipart/form-data` with one `file` part per file, in the selected order.
5. WHILE the upload request is pending, THE Program_Panel SHALL show a translated progress state and SHALL disable submit.
6. WHEN the draft returns, THE Program_Panel SHALL show the title, timezone, `revision`, every phase with its dates and every session with its start, end, `min_minutes` and location.
7. THE Program_Panel SHALL show each entry of `warnings` with a translated description for its `code` and its `path`, and SHALL highlight the phase or session the `path` points to, WHEN the path resolves to one.
8. THE Program_Panel SHALL show a translated description for each warning code `min_minutes_defaulted`, `timezone_defaulted`, `date_inferred`, `low_confidence` and `source_conflict`, and a generic description for any other code.
9. THE Program_Panel SHALL accept a free-text correction of 1 to 2000 characters and SHALL send it with `POST /programs/{slug}/draft`.
10. WHEN the correction returns, THE Program_Panel SHALL show the new draft and its new `revision`.
11. THE Program_Panel SHALL render the correction text and all draft titles and locations as plain text.
12. WHEN the Organizer taps "confirm", THE Program_Panel SHALL show the Confirm_Step with the `revision`, the number of sessions, the warnings still present and a translated statement that reminders will be scheduled.
13. WHEN the Organizer gives the explicit yes, THE Program_Panel SHALL send `POST /programs/{slug}/confirm` with the `revision` that is shown on screen.
14. WHEN the confirm succeeds, THE Program_Panel SHALL show a translated success message with `reminders_scheduled` and SHALL refresh the cached program data.
15. IF the confirm fails with `revision_mismatch`, THEN THE Program_Panel SHALL show the translated message, SHALL discard the Confirm_Step and SHALL tell the Organizer that the draft has changed, with `current_revision` from `details`.
16. IF the upload fails with `file_required`, `too_many_files`, `file_type_unsupported` or `file_too_large`, THEN THE Program_Panel SHALL show the translated message and, WHEN `part_index` is present, the name of the file at that index.
17. IF the upload or the correction fails with `parse_failed` or `agent_unavailable`, THEN THE Program_Panel SHALL show the translated message and SHALL keep the current draft and the entered text.
18. IF the request fails with `slug_taken` or `program_already_confirmed`, THEN THE Program_Panel SHALL show the translated message.
19. WHEN the program is confirmed, THE Program_Panel SHALL hide the correction and confirm controls.
20. THE Program_Panel SHALL NOT call `confirm` without a prior Confirm_Step yes.

### Requirement 14: [M1] Plugin registry and roster panel

**User Story:** As an Organizer, I want plugin panels to appear only when the crew enables them, and I want to manage the mentor roster, so that duty is planned with unavailability in mind.

#### Acceptance Criteria

1. THE Plugin_Registry SHALL map each plugin `id` to its components, with the ids `roster`, `molor` and `phases` registered in M1.
2. WHEN the Organizer_Dashboard renders, THE Plugin_Registry SHALL render the plugins in the order of the Crew_Config `plugins` array.
3. IF a plugin `id` has no entry in the Plugin_Registry, THEN THE Plugin_Registry SHALL skip it, SHALL log a warning in development and SHALL continue rendering the other plugins.
4. THE Plugin_Registry SHALL pass the plugin `config` object to the component unchanged.
5. WHERE the `roster` plugin is listed, the role `roster` is enabled and the `kind` is `series`, THE Roster_Panel SHALL load `GET /series/{slug}/roster` and SHALL show members, their `unavailable` dates, assignments, `counts` and the `role` label.
6. THE Roster_Panel SHALL let the Organizer edit members (`id` in slug format, `name` from 1 to 80 characters, 1 to 100 members, unique ids) and unavailable dates (at most 366 unique dates per member) and save them with `POST /series/{slug}/roster`.
7. WHEN the Organizer saves members, THE Roster_Panel SHALL show a Confirm_Step that states assignments are recomputed from the first future occurrence and swaps on future dates are cleared.
8. THE Roster_Panel SHALL let the Organizer choose two assigned dates and SHALL show the resulting assignment of each date in a Confirm_Step before sending `POST /series/{slug}/roster/swap`.
9. WHEN `balanced` is `false`, THE Roster_Panel SHALL show a translated notice that unavailability prevents an even split.
10. IF a roster request fails with `member_unavailable`, THEN THE Roster_Panel SHALL show the translated message with the member name from the loaded roster, found by `member_id`, and the `date` from `details`.
11. IF a roster request fails with `swap_invalid` or `roster_empty`, THEN THE Roster_Panel SHALL show the translated message for that code.
12. WHERE the `phases` plugin is listed and the `kind` is `program`, THE Phases_Panel SHALL show the phases of the program as a timeline ordered by `start_date`, with the current phase marked by a text label.
13. THE Phases_Panel SHALL get the phases from the confirmed program data that the Web_App loads for the Organizer_Dashboard, and SHALL NOT call an endpoint that the Contract does not define.
14. IF a plugin component fails to render, THEN THE Web_App SHALL contain the failure in an error boundary around that plugin and SHALL keep rendering the rest of the page.

### Requirement 15: [M1] Cloudflare Pages deployment

**User Story:** As a judge, I want a public URL that works on a deep link, so that I can open an event or an organizer link directly.

#### Acceptance Criteria

1. THE Web_App SHALL include `public/_redirects` with a rule that serves `/index.html` with status 200 for every path.
2. WHEN `npm run build` runs, THE Web_App SHALL copy `_redirects` to the build output.
3. WHEN `npm run build` runs with `VITE_USE_MOCK` unset, THE build output SHALL NOT contain the Mock_Layer code or the MSW worker registration.
4. WHEN a deep link such as `/:crew/e/:slug` is opened on the deployed site, THE Web_App SHALL render that page.
5. THE Web_App SHALL document in `web/README.md` or `docs/` the build settings for Cloudflare Pages: root directory `web`, build command `npm run build`, output directory `dist`, and the variables `VITE_CREWS` and `VITE_USE_MOCK`.
6. THE deployment SHALL NOT contain `.env.local`, tokens or any secret in the build output.

### Requirement 16: [M2] Check-in code screen and public check-in form

**User Story:** As an Organizer, I want to show today's check-in code at the venue, and as an Attendee I want to check in, so that attendance is recorded.

#### Acceptance Criteria

1. WHERE the crew has a series or confirmed program, THE Organizer_Dashboard SHALL show a check-in screen that loads `GET /events/{slug}/checkin-code` and displays `code`, `opens_at` and `closes_at` in large type.
2. IF the code request fails with `no_event_today` or `program_not_confirmed`, THEN THE check-in screen SHALL show the translated message for that code.
3. THE Public_Event_Page SHALL provide a check-in form with `name` from 1 to 80 characters and `code`.
4. WHEN the Attendee submits the form, THE Public_Event_Page SHALL send `POST /events/{slug}/checkin` with `name`, `code` and the saved `attendee_id` when `localStorage` holds one.
5. WHEN the response returns, THE Public_Event_Page SHALL save `attendee_id` in `localStorage` and show `attendance.attended` of `attendance.total`.
6. WHEN `already_checked_in` is `true`, THE Public_Event_Page SHALL show a translated "already checked in" message with the first `checked_in_at`.
7. IF the request fails with `checkin_code_invalid`, `checkin_closed` or `no_event_today`, THEN THE Public_Event_Page SHALL show the translated message, and for `checkin_closed` with `opens_at` the opening time.
8. THE Public_Event_Page SHALL render the entered `name` as plain text.

### Requirement 17: [M2] Recap and lessons

**User Story:** As an Organizer, I want attendance statistics and a place to record lessons, so that the next round starts smarter.

#### Acceptance Criteria

1. WHERE the role `archivist` is enabled, THE Organizer_Dashboard SHALL load `GET /events/{slug}/recap` and SHALL show `held`, `upcoming`, `attendees_unique`, `checkins_total`, `checkins_avg`, `returning_rate` as a percentage and `by_date`.
2. THE Organizer_Dashboard SHALL list the `lessons` as plain text, newest first.
3. WHEN the Organizer submits a lesson of 1 to 1000 characters, THE Organizer_Dashboard SHALL send `POST /events/{slug}/lessons` and SHALL add the returned lesson to the list.
4. IF the lesson request fails with `validation_failed`, THEN THE Organizer_Dashboard SHALL show the translated field message.

### Requirement 18: [M2] Handover

**User Story:** As an Organizer of a program, I want to read the handover document, so that the next committee can take over.

#### Acceptance Criteria

1. WHERE the `handover` plugin is listed and the `kind` is `program`, THE Plugin_Registry SHALL render a handover panel that loads `GET /programs/{slug}/handover`.
2. THE handover panel SHALL render `content` as Markdown with raw HTML disabled, so that HTML tags in `content` appear as text and do not run.
3. IF the request fails with `program_not_confirmed` or `kind_not_supported`, THEN THE handover panel SHALL show the translated message for that code.
4. FOR ALL Markdown strings that contain HTML tags, THE rendered output SHALL contain no element created from those tags (property).

### Requirement 19: [M2] Promos review

**User Story:** As an Organizer, I want to preview a promo and approve or reject it, so that nothing is published without my yes.

#### Acceptance Criteria

1. WHERE the role `promoter` is enabled, THE Organizer_Dashboard SHALL load `GET /events/{slug}/promos` and SHALL list the promos newest first, each with `status`, `target_date`, `script`, `caption` and `locale`.
2. WHEN a promo has `media_url` not `null`, THE Organizer_Dashboard SHALL show a media preview that loads the file through the API_Client with the Organizer token, as a `video` or `img` element chosen from the response content type.
3. THE Organizer_Dashboard SHALL render `script`, `caption` and `reject_reason` as plain text.
4. WHEN the `status` is `ready`, THE Organizer_Dashboard SHALL show approve and reject buttons, and SHALL show no such buttons for other statuses.
5. WHEN the Organizer taps "approve", THE Organizer_Dashboard SHALL show a Confirm_Step with the script, the caption and the media preview, and a translated statement that the promo will be published.
6. WHEN the Organizer gives the explicit yes, THE Organizer_Dashboard SHALL send `POST /promos/{id}/approve` with `{}`.
7. WHEN the Organizer rejects with an optional reason of at most 500 characters, THE Organizer_Dashboard SHALL send `POST /promos/{id}/reject`.
8. IF the request fails with `promo_not_ready`, THEN THE Organizer_Dashboard SHALL show the translated message and SHALL refresh the list.
9. THE Organizer_Dashboard SHALL NOT publish a promo without a prior Confirm_Step yes.

### Requirement 20: [M2] Calendar subscribe link and homework panel

**User Story:** As an Attendee, I want to subscribe to the event in my calendar app, and as a member of a series with homework I want to see it, so that I stay on schedule.

#### Acceptance Criteria

1. THE Public_Event_Page SHALL show a "subscribe to calendar" link to `{apiBaseUrl}/events/{slug}/calendar.ics?lang={locale}` where `lang` is the active locale.
2. WHEN the active locale changes, THE Public_Event_Page SHALL update the `lang` value of the link.
3. THE Public_Event_Page SHALL provide a copy-link button for the calendar URL and SHALL show a translated confirmation after copying.
4. WHERE the `homework` plugin is listed, THE Plugin_Registry SHALL render a homework panel on the Public_Event_Page.
5. THE homework panel SHALL be built only after `docs/api.md` defines its endpoints, and the same change SHALL update the Contract, the TypeScript types and the Mock_Layer.
6. IF the `homework` plugin is listed before the Contract defines its endpoints, THEN THE Plugin_Registry SHALL skip it as an unknown plugin id.

### Requirement 21: [M1] Error mapping, confirmation and safety rules

**User Story:** As an Attendee or Organizer, I want every failure explained in my language and every broadcast confirmed, so that I can trust the app.

#### Acceptance Criteria

1. THE Message_Catalogs SHALL contain a message for every Error_Code in the Contract error table, namely `validation_failed`, `organizer_token_required`, `organizer_token_invalid`, `not_found`, `kind_not_supported`, `slug_taken`, `not_an_occurrence`, `exception_conflict`, `file_required`, `too_many_files`, `file_type_unsupported`, `file_too_large`, `parse_failed`, `agent_unavailable`, `revision_mismatch`, `program_already_confirmed`, `program_not_confirmed`, `no_event_today`, `event_ended`, `no_pending_delay`, `delay_preview_stale`, `checkin_code_invalid`, `checkin_closed`, `roster_empty`, `swap_invalid`, `member_unavailable`, `question_already_answered`, `promo_not_ready`, `rate_limited` and `internal_error`.
2. THE Message_Catalogs SHALL contain a message for each refusal code `opinion_refused` and `out_of_scope`, for the client codes `network_error` and a generic unknown-error fallback.
3. WHEN an Error_Code has no catalog entry, THE Web_App SHALL show the generic translated error and SHALL NOT show the raw code as the only text.
4. THE Web_App SHALL show error text from the catalogs only and SHALL NOT show `error.details` as prose.
5. WHEN a message needs values from `details` (`date`, `member_id`, `max`, `current_revision`, `retry_after_seconds`, `next_date`, `opens_at`), THE Translator SHALL interpolate them as plain text.
6. WHEN an action schedules or broadcasts (series create, exception, delay apply, program confirm, roster save, roster swap, FAQ add, promo approve), THE Web_App SHALL show a Confirm_Step that describes what will happen and SHALL send the final request only after an explicit yes.
7. THE Confirm_Step SHALL provide a "cancel" control that has the same size and prominence as the "yes" control.
8. THE Web_App SHALL render attendee-submitted text (question text, check-in names) and organizer-entered text as plain text and SHALL NOT use `dangerouslySetInnerHTML` outside the Markdown renderer of Requirement 18.
9. THE Web_App SHALL show a loading state and an error state with a retry control for every request-backed section.
10. THE Web_App SHALL use tap targets of at least 44 by 44 CSS pixels for buttons, links in lists and form controls, and SHALL use unprefixed Tailwind classes for the phone layout with `sm:`, `md:` and `lg:` only for larger screens.
11. THE Web_App SHALL support keyboard operation and visible focus for every interactive control, and SHALL mark each form field with a visible label.
12. THE Web_App SHALL follow the code style of `tech.md`: 2-space indent, single quotes, no semicolons, trailing commas, default exports for pages and components, `import type` for type-only imports and the `.tsx` extension in relative imports.

### Requirement 22: [M1] Test setup and tests

**User Story:** As a maker, I want automated tests for the rules that must never break, so that I can change the app safely.

#### Acceptance Criteria

1. THE Web_App SHALL add Vitest, Testing Library and fast-check as dev dependencies and SHALL add an `npm test` script that runs Vitest once and exits.
2. THE Web_App SHALL pass `npm test`, `npm run build` and `npm run lint` before M1 is called demo-ready.
3. THE test suite SHALL include a test that fails WHEN `id.json` and `en.json` do not have identical keys.
4. THE test suite SHALL read the error codes from the error table of `docs/api.md` and SHALL fail WHEN a code has no message in either Message_Catalog.
5. THE test suite SHALL include a test for the Locale_Resolver that checks the order saved choice, `default_locale`, browser language, `id`, and checks that unsupported values are skipped.
6. THE test suite SHALL include a fast-check property that, for any Accept-Language-like string, the Locale_Resolver returns `id` or `en` and does not throw.
7. THE test suite SHALL include a test that opening an Organizer_Link removes `t` from the URL, stores the token in `sessionStorage` and sends it as `X-Organizer-Token`.
8. THE test suite SHALL include a fast-check property that stripping `t` from any query string leaves every other parameter unchanged.
9. THE test suite SHALL include a test that the token does not appear in `localStorage`, in console output or in the rendered DOM.
10. THE test suite SHALL include a test that an unknown plugin id is skipped without an error.
11. THE test suite SHALL include a test for each Confirm_Step requirement that checks that the final request is not sent before the yes.
12. THE test suite SHALL include a test that a `revision_mismatch` response discards the Confirm_Step.
13. THE test suite SHALL include a test that attendee text containing HTML tags is rendered as text.
14. THE test suite SHALL include a fast-check round-trip property for the Crew_Registry parser and for the saved question ids in `localStorage`.
15. THE test suite SHALL use the Mock_Layer handlers, running in the Node test environment, as the API backend for component tests.
