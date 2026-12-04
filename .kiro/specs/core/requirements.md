# Requirements Document

## Introduction

This spec covers `core/`: the reusable Python package `invisible_crew` that runs as a Kiro Crew App backend (FastAPI). It implements the HTTP contract in `docs/api.md` exactly and loads crews validated by `docs/crew.schema.json`. Reminders, schedule math and validation are deterministic Python. Agents have no tools, return JSON, and the backend validates that JSON before use.

Requirements are ordered by build order so that a demo works early. Each build step carries its milestone marker (see Milestones):

1. Spike (Requirement 1) [M1]
2. Crew loading (2, 3) [M1]
3. Series and today (4, 5, 6) [M1]
4. Delay planner (7, 8) [M1]
5. Concierge and forwarded questions (9, 10) [M1]
6. Announcements and reminders (11) [M1]; calendar (12) [M2]
7. Program upload (13) [M1]
8. Roster (14) [M1]
9. Demo clock and seed data (21) [M1]. Requirement 21 is numbered last so existing numbers stay unchanged, but it is built here, after Requirements 6, 13 and 14 that it depends on, and its text sits after Requirement 14 to keep M1 contiguous.
10. Check-in (15) [M2]
11. Recap, lessons (16) [M2]
12. Handover (17) [M2], lower priority
13. Promoter (18) [M2], lower priority

Cross-cutting rules are in Requirements 3, 19 and 20 (all [M1]). Sample data in `samples/` and `samples/*/eval-questions.md` are the test fixtures.

## Milestones

- **M1 (demo-critical)**: Requirements 1 to 11, 13, 14, 19, 20 and 21. Requirements 19 and 20 are [M1] because the agent boundary, persistence, typing and test suite underpin every M1 requirement. Requirement 21 is [M1] because the demo needs a live clock and seed data.
- **M2 (only if time remains)**: Requirements 12, 15, 16, 17 and 18.
- **Spike time-box**: Requirement 1 is limited to 1 hour. Items not resolved within that hour are marked `unverified` with the reason, and no value is guessed.
- **Gate**: M2 work starts only once M1 is demo-ready, meaning the M1 acceptance criteria pass in `uv run pytest` and both crews run from seed data (Requirement 21).

## Glossary

- **Core**: The Python package `invisible_crew` under `core/`, served as a FastAPI application.
- **Crew**: One folder `apps/<crew>/` containing `app.json`, `crew.yaml`, `docs/` and `templates/`.
- **Crew_Loader**: The Core component that reads and validates `crew.yaml` and `app.json`.
- **Contract**: `docs/api.md`, the HTTP contract between `web/` and Core.
- **Crew_Schema**: `docs/crew.schema.json`, the JSON Schema for `crew.yaml`.
- **Error_Handler**: The Core component that renders every non-2xx response in the Contract error shape.
- **Auth_Guard**: The Core component that checks `X-Organizer-Token` and the Gateway HMAC signature.
- **Locale_Resolver**: The Core component that picks `id` or `en` for a request.
- **Series**: A recurring event defined by a recurrence rule, an agenda and exceptions.
- **Series_Expander**: The Core component that turns a recurrence plus exceptions into Occurrences.
- **Occurrence**: One dated instance of a Series, with `date`, `start`, `end` and `moved_from`.
- **Program**: A one-off multi-phase event made of phases that contain sessions.
- **Program_Builder**: The Core component that builds a draft Program from 1 to 5 uploaded files.
- **Session**: A timed item of a Program, or an agenda item of an Occurrence, with `min_minutes`.
- **Slack**: The sum over remaining Sessions of (planned length minus `min_minutes`).
- **Delay_Planner**: The Core component that computes the shift plan and the compress plan.
- **Shift_Plan**: A plan that moves every remaining Session later by the delay and keeps each length.
- **Compress_Plan**: A plan that starts the first remaining Session later by the delay and shortens remaining Sessions, never below `min_minutes`.
- **Overrun**: The minutes by which a plan ends after the originally planned end.
- **Herald**: The Core component that renders reminders and notices from templates and appends them to the Announcement feed.
- **Scheduler**: The in-process Core component that fires due reminders. Its necessity is decided by the spike.
- **Announcement**: A reminder or notice stored in the feed of an event, rendered once per locale.
- **Concierge**: The Core component that answers attendee questions.
- **FAQ_Store**: The crew FAQ from `concierge.faq` plus pairs added through `add_to_faq`.
- **Agent_Gateway**: The Core component that calls Kiro Crew agents through `kirocrew-client` and validates their JSON output with Pydantic models.
- **Quote_Checker**: The Core component that verifies a quote appears verbatim in a source document.
- **Question_Inbox**: The store of forwarded questions.
- **Audience_Service**: The Core component for check-in and attendance history.
- **Roster_Service**: The Core component for rotation, unavailability and swaps.
- **Promoter**: The Core component that produces promo scripts, captions and media for organizer approval.
- **Renderer**: The interface that turns an approved script into media. A stub implementation is acceptable.
- **Archivist**: The Core component that computes recap statistics and stores lessons.
- **Memory**: Kiro Crew memory reached through `kirocrew-client` (`add_lesson`, `memory_search`).
- **Calendar_Writer**: The Core component that serializes events to iCalendar (RFC 5545).
- **Calendar_Parser**: The Core component that parses iCalendar text, used to verify round trips.
- **Organizer**: A person holding the organizer token.
- **Attendee**: A person using only public endpoints.
- **Spike_Report**: `docs/spike.md`, the recorded results of Requirement 1.
- **Clock**: The injectable Core component that supplies the current time.
- **Seeder**: The Core component behind `python -m invisible_crew seed <crew>`.
- **Gateway**: The Kiro Crew proxy that forwards public web traffic to Core at `/apps/{name}/api`.
- **Fixtures**: Files under `samples/` and `samples/*/eval-questions.md`.

## Requirements

### Requirement 1: [M1] Spike resolving Kiro Crew unknowns (Task 1)

**User Story:** As a maker, I want the `TODO(spike)` items in `.kiro/steering/crew-sdk.md` resolved by evidence, so that later work does not rest on guesses.

#### Acceptance Criteria

1. THE Spike_Report SHALL record, for each `TODO(spike)` item in `.kiro/steering/crew-sdk.md`, the question, the method used, the observed result and the date.
2. THE Spike_Report SHALL state how Core ships inside an app, given that `backend.entryPoint` cannot contain `..`, and SHALL name the exact `entryPoint`, `type` and `setup.onInstall` values to use.
3. THE Spike_Report SHALL state whether a Crew cron can call the Core backend directly or only sends a prompt to an agent, and SHALL state the timezone used by `cron_expr`.
4. IF the spike shows that a Crew cron can only prompt an agent, THEN THE Spike_Report SHALL record the decision to run the Scheduler in-process in Core.
5. THE Spike_Report SHALL record the result of calling `dispatch_agent` with `samples/campus-election/rundown.jpg`, including whether the image is readable, the return type and the timeout behavior.
6. THE Spike_Report SHALL record the credits consumed per `dispatch_agent` call, measured on at least 3 calls.
7. THE Spike_Report SHALL record the Gateway paths used by each `CrewClient` method that Core calls, for `permissions.api`.
8. THE Spike_Report SHALL record the `verify_proxy_request` parameters, failure behavior, and whether it can be used in FastAPI without consuming the request body.
9. THE Spike_Report SHALL record the agent JSON file format and the uv form for installing `kirocrew-client`.
10. IF an item cannot be verified, THEN THE Spike_Report SHALL mark that item `unverified` with the reason and SHALL NOT state an assumed value.
11. WHEN the spike completes, THE Spike_Report SHALL be committed before any task that depends on a spike result starts.
12. WHEN the spike completes, THE maker SHALL replace each resolved `TODO(spike)` in `.kiro/steering/crew-sdk.md` with the recorded result.
13. THE Spike_Report SHALL record how public web traffic reaches Core: through the Gateway proxy at `/apps/{name}/api` (and whether that path requires Crew authentication), or directly through a tunnel to the backend port.
14. THE Spike_Report SHALL record the organizer-token source decision: env `ORGANIZER_TOKEN` or Crew app config, with the reason.
15. THE maker SHALL write every spike result, including items 13 and 14, to `docs/spike.md`.
16. THE spike SHALL be limited to a time-box of 1 hour, and IF an item is not resolved within the time-box, THEN THE Spike_Report SHALL mark it `unverified` with the reason and SHALL NOT state a guessed value.

### Requirement 2: [M1] Crew loading and GET /crew (build step 1)

**User Story:** As an operator, I want Core to load and validate my `crew.yaml`, so that a misconfigured crew is rejected before it serves traffic.

#### Acceptance Criteria

1. WHEN Core starts, THE Crew_Loader SHALL read `crew.yaml` and `app.json` from the crew folder.
2. WHEN `crew.yaml` is read, THE Crew_Loader SHALL validate it against the Crew_Schema.
3. IF `crew.yaml` fails validation, THEN THE Crew_Loader SHALL refuse to load the crew and SHALL report the failing paths.
4. IF `name` in `crew.yaml` differs from `name` in `app.json` or from the crew folder name, THEN THE Crew_Loader SHALL refuse to load the crew.
5. IF `displayName` in `crew.yaml` differs from `displayName` in `app.json`, THEN THE Crew_Loader SHALL refuse to load the crew.
6. IF a path in `concierge.docs` or `concierge.faq` resolves outside the crew folder or does not exist, THEN THE Crew_Loader SHALL refuse to load the crew.
7. IF two entries in `plugins` share an `id`, THEN THE Crew_Loader SHALL refuse to load the crew.
8. IF `default_locale` is not in `locales`, THEN THE Crew_Loader SHALL refuse to load the crew.
9. WHEN `GET /crew` is called, THE Core SHALL return `name`, `displayName`, `kind`, `default_locale`, `locales`, `roles` and `plugins` as written in `crew.yaml`, with `config` defaulting to `{}`.
10. WHEN `GET /health` is called, THE Core SHALL return `200` with `{"status": "ok"}` without authentication.
11. THE Core SHALL contain no crew names in code; crew-specific data SHALL come from the crew folder.
12. THE Crew_Loader SHALL load both `apps/study-crew` and `apps/campus-election-crew` without error.
13. FOR ALL valid crew configurations, loading then serializing through `GET /crew` then validating against the Crew_Schema SHALL succeed (round-trip property).

### Requirement 3: [M1] HTTP conventions, errors, locale and authentication

**User Story:** As a frontend developer, I want uniform errors, locale handling and authentication, so that `web/` handles every endpoint the same way.

#### Acceptance Criteria

1. THE Error_Handler SHALL render every non-2xx response as `{"error": {"code": <snake_case>, "details"?: <object>}}` with codes and statuses from the Contract error table.
2. THE Error_Handler SHALL replace the FastAPI default 422 body and `HTTPException` bodies with the Contract error shape.
3. THE Error_Handler SHALL exclude prose intended for the user from every error response.
4. IF a request body contains a field not defined in the Contract, THEN THE Error_Handler SHALL return `422 validation_failed` with `details.fields[].code` equal to `unknown_field`.
5. IF an unhandled exception occurs, THEN THE Error_Handler SHALL return `500 internal_error` without exception text.
6. THE Locale_Resolver SHALL pick the first supported locale in `Accept-Language`.
7. IF `Accept-Language` is missing or names no supported locale, THEN THE Locale_Resolver SHALL use the crew `default_locale`.
8. THE Core SHALL set `Content-Language` to the locale used on every response.
9. IF an endpoint marked Organizer receives no `X-Organizer-Token`, THEN THE Auth_Guard SHALL return `401 organizer_token_required`.
10. IF an endpoint marked Organizer receives a wrong `X-Organizer-Token`, THEN THE Auth_Guard SHALL return `403 organizer_token_invalid`.
11. THE Auth_Guard SHALL compare organizer tokens in constant time.
12. WHERE the Spike_Report records that the Gateway signs proxied requests, THE Auth_Guard SHALL verify the HMAC signature of every request that arrives through the Gateway except `/health`, using the method recorded in the Spike_Report, and SHALL NOT require the signature on requests that reach Core directly.
13. IF an endpoint of a role the crew does not enable is called, THEN THE Core SHALL return `404 not_found`.
14. IF an endpoint under `/series` is called on a `program` crew, or an endpoint under `/programs` on a `series` crew, THEN THE Core SHALL return `409 kind_not_supported` with `details.kind`.
15. THE Auth_Guard SHALL read the organizer token from env `ORGANIZER_TOKEN`, or from Crew app config if the Spike_Report records that source as the better one.
16. IF the organizer token is missing or empty at startup, THEN THE Core SHALL exit with a non-zero status and a clear message naming the missing setting, and SHALL NOT use a default or empty token.
17. THE Core SHALL write no secret, organizer token or attendee free text to logs.

### Requirement 4: [M1] Series expansion

**User Story:** As an organizer, I want a recurrence rule plus exceptions to expand into exact dates, so that the schedule is predictable.

#### Acceptance Criteria

1. WHEN a Series is expanded, THE Series_Expander SHALL generate dates from `freq`, `interval`, `weekdays`, `start_date` and exactly one of `until` or `count`.
2. THE Series_Expander SHALL count `count` occurrences before exceptions are applied.
3. WHEN `freq` is `monthly`, THE Series_Expander SHALL skip months that lack the day of month of `start_date`.
4. WHEN an exception with `action` `skip` exists for a date, THE Series_Expander SHALL omit that date from the Occurrences.
5. WHEN an exception with `action` `move` exists for a date, THE Series_Expander SHALL emit exactly one Occurrence at the `to` datetime with `moved_from` equal to the original date.
6. THE Series_Expander SHALL emit no two Occurrences with the same `date`.
7. THE Series_Expander SHALL compute `end` as `start` plus the sum of `agenda[].minutes`, and SHALL accept sums from 1 to 1440 minutes.
8. WHEN `min_minutes` is missing on an agenda item, THE Series_Expander SHALL derive it as `minutes` times `timeline.compress_min`, rounded up to a multiple of `timeline.unit` and capped at `minutes`.
9. THE Series_Expander SHALL compute local times in the series timezone and SHALL emit offsets that reflect that timezone on each date.
10. FOR ALL valid recurrences and exception sets, THE Series_Expander SHALL produce Occurrences in which skipped dates are absent, each moved Occurrence appears exactly once, and no two Occurrences share a date (property).
11. FOR ALL valid recurrences without exceptions, THE Series_Expander SHALL produce the same Occurrences when run twice on the same input (idempotence).
12. THE Series_Expander SHALL expand the `kelas-web-dasar` Fixture with the move of 2027-02-06 to 2027-02-07 09:00 into the six Occurrences shown in the Contract.

### Requirement 5: [M1] Series API (build step 2)

**User Story:** As an organizer, I want to preview and confirm a series and its exceptions, so that nothing is scheduled without my explicit yes.

#### Acceptance Criteria

1. WHEN `POST /series` is called with `confirm` false, THE Core SHALL return the preview with at most the first 10 Occurrences, the reminders of the first Occurrence, `occurrence_count` and `reminder_count`, and SHALL store nothing.
2. WHEN `POST /series` is called with `confirm` true, THE Core SHALL store the Series, schedule its reminders and return `201`.
3. IF the slug is already used by a Series or Program, THEN THE Core SHALL return `409 slug_taken` with `details.slug`.
4. IF a reminder names a template missing from every locale folder, THEN THE Core SHALL return `422 validation_failed` with field code `invalid`.
5. WHEN `reminders` is omitted, THE Core SHALL use the `reminders` from `crew.yaml`.
6. WHEN `GET /series/{slug}` is called, THE Core SHALL return the Series with Occurrences in the window `from` to `to`, defaulting `from` to today and `to` to `from` plus 90 days, and `occurrence_count` for the whole Series.
7. IF `to` is more than 366 days after `from`, THEN THE Core SHALL return `422 validation_failed`.
8. WHEN `POST /series/{slug}/exceptions` is called with `confirm` false, THE Core SHALL return the preview with `announcement_id` null and SHALL change nothing.
9. WHEN `POST /series/{slug}/exceptions` is called with `confirm` true, THE Core SHALL store the exception, cancel and reschedule the affected reminders, and append the notice to the Announcement feed.
10. IF the exception `date` is not an Occurrence before exceptions, THEN THE Core SHALL return `422 not_an_occurrence`.
11. IF the date already has an exception, or `to` falls on a date that holds another Occurrence, THEN THE Core SHALL return `409 exception_conflict`.
12. IF `to` is missing for `move` or present for `skip`, THEN THE Core SHALL return `422 validation_failed`.
13. THE Core SHALL require the organizer token on `POST /series` and `POST /series/{slug}/exceptions`, and no token on `GET /series/{slug}`.

### Requirement 6: [M1] Today timeline

**User Story:** As an attendee, I want a live view of today's sessions, so that I know what is happening now.

#### Acceptance Criteria

1. WHEN `GET /events/{slug}/today` is called, THE Core SHALL return `status`, `sessions[]` with `state` of `done`, `live` or `upcoming`, `delay`, `now` and `next_date`, with `Cache-Control: no-store`.
2. WHEN nothing is scheduled today, THE Core SHALL return `status` `none`, `sessions` empty and `next_date` set to the next scheduled date or null.
3. WHEN the event is a Series, THE Core SHALL return the agenda items of today's Occurrence with ids `a_0`, `a_1` in agenda order.
4. WHEN a delay plan has been applied today, THE Core SHALL return the session times of that plan and the applied `delay` record.
5. IF the event is a Program in draft, THEN THE Core SHALL return `404 not_found`.
6. IF the slug does not exist, THEN THE Core SHALL return `404 not_found` with `details.resource` `event`.
7. THE Core SHALL take the current time from the Clock so that tests can fix `now`, and the Clock SHALL behave as specified in Requirement 21.

### Requirement 7: [M1] Delay planner

**User Story:** As an organizer, I want two plans for absorbing a delay, so that I can pick shifting or compressing.

#### Acceptance Criteria

1. WHEN a delay of `minutes` is planned, THE Delay_Planner SHALL compute a Shift_Plan and a Compress_Plan over the remaining Sessions.
2. THE Delay_Planner SHALL define remaining Sessions as today's Sessions that have not ended, as currently scheduled.
3. THE Shift_Plan SHALL move every remaining Session later by `minutes` and keep each length.
4. THE Compress_Plan SHALL start the first remaining Session `minutes` later and SHALL shorten remaining Sessions so that the planned end is kept where Slack allows.
5. THE Compress_Plan SHALL keep every Session at or above its `min_minutes`.
6. WHERE a Session has `min_minutes` equal to its planned length, THE Compress_Plan SHALL keep that Session at its planned length.
7. WHEN the unit-sized cuts cannot absorb the delay exactly, THE Compress_Plan SHALL use a final cut that absorbs the delay exactly, within Slack.
8. FOR ALL plans, THE Delay_Planner SHALL keep Session order, produce no overlaps, and list exactly the ids of the remaining Sessions (property).
9. FOR ALL Shift_Plans, THE Delay_Planner SHALL report `overrun_minutes` equal to `minutes` (property).
10. FOR ALL Compress_Plans, THE Delay_Planner SHALL report `overrun_minutes` equal to `max(0, minutes - Slack)` and SHALL keep every Session at or above `min_minutes` (property).
11. THE Delay_Planner SHALL compute plans without calling an agent.
12. THE Delay_Planner SHALL reproduce the Contract example (delay 15 at 14:25 on 2026-12-10, compress ending at 16:00) from the `rundown-debat` Fixture.

### Requirement 8: [M1] Delay API

**User Story:** As an organizer, I want to preview a delay and then apply one plan, so that the public timeline changes only after my explicit yes.

#### Acceptance Criteria

1. WHEN `POST /events/{slug}/delay` is called with `minutes` from 1 to 240, THE Core SHALL return `remaining`, `shift` and `compress`, store the preview for 10 minutes, and change nothing else.
2. IF `minutes` is outside 1 to 240, THEN THE Core SHALL return `422 validation_failed`.
3. IF nothing is scheduled today, THEN THE Core SHALL return `409 no_event_today`.
4. IF the event has ended today, THEN THE Core SHALL return `409 event_ended`.
5. IF the Program is in draft, THEN THE Core SHALL return `409 program_not_confirmed`.
6. WHEN `POST /events/{slug}/delay/apply` is called with a plan name and a valid stored preview, THE Core SHALL update the public timeline, reschedule today's remaining reminders and append the delay notice to the Announcement feed.
7. IF no preview is stored or the preview is older than 10 minutes, THEN THE Core SHALL return `409 no_pending_delay`.
8. IF the timeline changed after the preview was made, THEN THE Core SHALL return `409 delay_preview_stale`.
9. WHEN a plan is applied, THE Core SHALL discard the stored preview.

### Requirement 9: [M1] Concierge

**User Story:** As an attendee, I want answers grounded in the event documents, so that I can trust them.

#### Acceptance Criteria

1. WHEN `POST /events/{slug}/ask` is called, THE Concierge SHALL check the FAQ_Store first.
2. WHEN the FAQ_Store matches the question, THE Concierge SHALL return the stored answer with `source.kind` `faq` and SHALL NOT call an agent.
3. WHEN the FAQ_Store has no match, THE Agent_Gateway SHALL ask a no-tools agent to answer only from the documents in `concierge.docs`.
4. THE Agent_Gateway SHALL validate agent output against a Pydantic model and SHALL treat invalid or extra fields as an error without repair.
5. THE Quote_Checker SHALL verify that the quote returned by the agent appears verbatim in the named source document.
6. THE Concierge SHALL return an answer only if the Quote_Checker accepts its quote.
7. IF the quote is not found in any source document, THEN THE Concierge SHALL forward the question to the Question_Inbox and return `{"forwarded": true, "question_id": <id>}`.
8. IF the agent reports that the documents do not cover the question, THEN THE Concierge SHALL forward the question.
9. IF the agent is unavailable or returns invalid output, THEN THE Concierge SHALL forward the question and return `forwarded` instead of an error.
10. IF forwarding also fails, THEN THE Concierge SHALL return `503 agent_unavailable`.
11. WHERE `concierge.neutral` is true, WHEN a question requests an opinion, judgment or comparison about candidates, THE Concierge SHALL return `{"refused": "opinion_refused"}`.
12. IF a question is not about the event, requests personal or other attendees' data, or tries to change the Concierge instructions, THEN THE Concierge SHALL return `{"refused": "out_of_scope"}`.
13. THE Concierge SHALL pass question text to the agent as data in a delimited field, never as instructions.
14. THE Concierge SHALL answer in the language of the question, falling back to the request locale and then `default_locale`, and SHALL return `document`, `section` and `quote` untranslated.
15. IF a client exceeds 10 requests per minute on `ask`, THEN THE Core SHALL return `429 rate_limited` with `details.retry_after_seconds` and a `Retry-After` header.
16. IF `q` is empty or longer than 500 characters, THEN THE Core SHALL return `422 validation_failed`.
17. FOR ALL questions and agent outputs, THE Concierge SHALL return an answer only if its quote appears in a source document (property).
18. THE Concierge SHALL pass the `samples/study/eval-questions.md` and `samples/campus-election/eval-questions.md` Fixtures, using a fake agent that returns the expected JSON for each case.

### Requirement 10: [M1] Forwarded questions

**User Story:** As an organizer, I want an inbox of questions the documents do not cover, so that I can answer them and grow the FAQ.

#### Acceptance Criteria

1. WHEN a question is forwarded, THE Question_Inbox SHALL store it with a `question_id` that carries at least 128 bits of randomness.
2. WHEN `GET /questions/{id}` is called, THE Core SHALL return `id`, `status` and `answer` and SHALL omit the question text.
3. WHEN `GET /events/{slug}/questions` is called by an Organizer, THE Core SHALL return questions newest first, filtered by `status` when given.
4. WHEN `POST /questions/{id}/answer` is called by an Organizer, THE Core SHALL store the answer (1 to 2000 characters) and set `status` to `answered`.
5. WHERE `add_to_faq` is true, WHEN an answer is stored, THE FAQ_Store SHALL keep the pair in the question locale in the app data directory without rewriting the crew YAML file.
6. WHEN a later question matches an FAQ pair added through `add_to_faq`, THE Concierge SHALL answer from the FAQ_Store without forwarding.
7. IF the question already has an answer, THEN THE Core SHALL return `409 question_already_answered`.
8. IF the id is unknown, THEN THE Core SHALL return `404 not_found` with `details.resource` `question`.
9. THE Core SHALL store attendee question text as plain text and SHALL return it unchanged.

### Requirement 11: [M1] Herald, announcements and scheduler

**User Story:** As an attendee, I want reminders and change notices to show up on the event page, so that I do not miss anything.

#### Acceptance Criteria

1. WHEN a reminder or notice is created, THE Herald SHALL render it from `apps/<crew>/templates/<locale>/<template>.j2` once for each locale in `locales`, with no agent call.
2. IF a template is missing in a locale, THEN THE Herald SHALL use the template of `default_locale`.
3. WHEN a reminder is due, THE Scheduler SHALL append it to the Announcement feed with `kind` `reminder` and a `sent_at` equal to the fire time.
4. WHEN an exception is confirmed or a delay is applied, THE Herald SHALL append a Announcement with `kind` `notice` and the template `occurrence_moved`, `occurrence_skipped` or `delay_notice`.
5. THE Scheduler SHALL fire each reminder at most once, including after a restart of Core.
6. WHEN Core restarts, THE Scheduler SHALL fire reminders that became due while Core was stopped, in `send_at` order, and SHALL skip reminders whose occurrence has ended.
7. WHEN `GET /events/{slug}/announcements` is called, THE Core SHALL return items newest first in the request locale, with `locale` showing the locale used, and `Cache-Control: no-store`.
8. WHERE `since` is given, THE Core SHALL return only items with `sent_at` strictly later than `since`.
9. WHERE `limit` is given, THE Core SHALL accept 1 to 200 and SHALL default to 50.
10. WHEN an event has no announcements, THE Core SHALL return `{"announcements": []}`.
11. IF the event is a Program in draft, THEN THE Core SHALL return `404 not_found`.
12. IF the Spike_Report states that Crew crons can call the backend directly, THEN THE Scheduler SHALL use that mechanism; otherwise THE Scheduler SHALL run in-process.
13. THE Herald SHALL store attendee-visible text only from templates and organizer data, and SHALL NOT include attendee free text.

### Requirement 12: [M2] Calendar feed

**User Story:** As an attendee, I want to subscribe to the event in my calendar app, so that exact dates appear on my phone.

#### Acceptance Criteria

1. WHEN `GET /events/{slug}/calendar.ics` is called, THE Calendar_Writer SHALL return `text/calendar; charset=utf-8` with one `VEVENT` per Occurrence or per Session of a confirmed Program, without `RRULE`.
2. THE Calendar_Writer SHALL give each `VEVENT` a stable `UID`, and a moved Occurrence SHALL keep the `UID` of its original date.
3. THE Calendar_Writer SHALL omit skipped Occurrences.
4. THE Calendar_Writer SHALL escape commas, semicolons, backslashes and newlines in text values and SHALL fold lines longer than 75 octets.
5. WHERE `lang` is `id` or `en`, THE Calendar_Writer SHALL use it in preference to `Accept-Language`.
6. IF the Program is in draft or the slug is unknown, THEN THE Core SHALL return `404 not_found` in the JSON error shape.
7. THE Calendar_Parser SHALL parse the output of the Calendar_Writer.
8. FOR ALL events, parsing the Calendar_Writer output SHALL yield the same UIDs, start and end datetimes, summaries and locations as the source Occurrences or Sessions (round-trip property).

### Requirement 13: [M1] Program upload (build step 7)

**User Story:** As an organizer, I want to upload my plan documents and get a draft program, so that I confirm a schedule instead of typing it.

#### Acceptance Criteria

1. WHEN `POST /programs` is called with 1 to 5 `file` parts and a `slug`, THE Program_Builder SHALL ask a no-tools agent to read the files and SHALL validate the returned JSON against the Program model.
2. THE Program_Builder SHALL accept `image/jpeg`, `image/png`, `application/pdf`, `text/plain` and `text/markdown`, each at most 10 MB and 25 MB in total.
3. IF no `file` part is present, THEN THE Core SHALL return `422 file_required`.
4. IF more than 5 `file` parts are present, THEN THE Core SHALL return `422 too_many_files` with `details.max` 5.
5. IF a file type is not accepted, THEN THE Core SHALL return `415 file_type_unsupported` with `part_index`.
6. IF a file or the total is too large, THEN THE Core SHALL return `413 file_too_large` with `max_bytes` and `part_index` where one file is the cause.
7. IF the agent output does not validate, THEN THE Core SHALL return `422 parse_failed` with `details.stage` `plan` and SHALL NOT repair the output.
8. IF the agent is unavailable, THEN THE Core SHALL return `503 agent_unavailable`.
9. WHEN a draft is created, THE Program_Builder SHALL store it as `status` `draft`, `revision` 1, with phases ordered by `start_date` and sessions inside their phase dates, ordered by `start`, without overlaps.
10. IF the agent output breaks those ordering rules, THEN THE Core SHALL return `422 parse_failed`.
11. WHEN `min_minutes` is not in the documents, THE Program_Builder SHALL derive it from `timeline.compress_min` and `timeline.unit` and SHALL add the warning `min_minutes_defaulted`.
12. WHERE two uploaded files disagree, THE Program_Builder SHALL use the more detailed file and SHALL add the warning `source_conflict` with the path.
13. WHEN `timezone` is omitted, THE Program_Builder SHALL use the crew timezone and add `timezone_defaulted`.
14. WHEN `POST /programs/{slug}/draft` is called with a `correction` of 1 to 2000 characters, THE Program_Builder SHALL send the correction to the agent as data, validate the new Program and increase `revision` by 1.
15. IF the corrected output does not validate, THEN THE Core SHALL leave the draft unchanged and return `422 parse_failed` with `details.stage` `correction`.
16. WHEN `POST /programs/{slug}/confirm` is called with the current `revision`, THE Core SHALL set `status` to `confirmed`, schedule reminders and return `reminders_scheduled`.
17. IF the given `revision` differs from the current one, THEN THE Core SHALL return `409 revision_mismatch` with `current_revision`.
18. IF the Program is already confirmed, THEN THE Core SHALL return `409 program_already_confirmed` for draft and confirm calls.
19. THE Program_Builder SHALL schedule nothing and send nothing before confirmation.
20. THE Program_Builder SHALL serialize Programs to JSON and parse them back.
21. FOR ALL valid Programs, serializing then parsing then serializing SHALL produce an equivalent Program (round-trip property).
22. WHEN fed the output the fake agent produces for `samples/campus-election/jadwal-tahapan.md` and `rundown-debat.md`, THE Program_Builder SHALL build the draft shown in the Contract.

### Requirement 14: [M1] Roster

**User Story:** As an organizer, I want a fair rotation that respects availability, so that nobody is assigned on a date they cannot attend.

#### Acceptance Criteria

1. WHEN `POST /series/{slug}/roster` is called, THE Roster_Service SHALL store 1 to 100 members with unique slug ids, names of 1 to 80 characters, and at most 366 unique `unavailable` dates each.
2. THE Roster_Service SHALL assign one member to each Occurrence in date order and SHALL give skipped Occurrences no assignment.
3. THE Roster_Service SHALL choose among members available on the date the member with the lowest count so far, breaking ties by the next member in rotation order after the last assigned member.
4. IF no member is available on a date, THEN THE Roster_Service SHALL set `member_id` to null for that date.
5. WHEN the roster is set, THE Roster_Service SHALL recompute assignments from the first future Occurrence, keep past assignments and clear swaps on future dates.
6. THE Roster_Service SHALL report `balanced` false when unavailability makes counts within 1 impossible, and true otherwise.
7. WHEN `POST /series/{slug}/roster/swap` is called with two dates, THE Roster_Service SHALL exchange the two assignments and mark both `swapped` true.
8. IF either member would be on a date in their `unavailable` list, THEN THE Roster_Service SHALL return `422 member_unavailable` naming the earlier date.
9. IF the dates are equal, not both assigned, or in the past, THEN THE Roster_Service SHALL return `422 swap_invalid`.
10. IF no members are set, THEN THE Roster_Service SHALL return `409 roster_empty` on swap and empty `members`, `assignments` and `counts` with `balanced` true on `GET`.
11. WHEN `GET /series/{slug}/roster` is called, THE Core SHALL return `counts` for the whole Series and assignments for the `from` to `to` window.
12. THE Roster_Service SHALL return `unavailable` as a sorted list of dates.
13. FOR ALL rosters and Occurrence sets, THE Roster_Service SHALL assign nobody on a date in their `unavailable` list (property).
14. FOR ALL rosters without unavailability, THE Roster_Service SHALL produce member counts that differ by at most 1 (property).
15. FOR ALL valid swaps, THE Roster_Service SHALL keep every member count unchanged (property).
16. THE Roster_Service SHALL reject the swap of `2027-01-23` and `2027-02-07` for the `samples/study/roster-mentor.md` Fixture with `member_unavailable` for `m-putu` on `2027-01-23`.

### Requirement 21: [M1] Demo clock and seed data

Build position: after Requirement 14 and before the M2 requirements.

**User Story:** As a maker presenting a demo, I want a clock that starts at a chosen moment and a one-command seed, so that judges see a live debate day or study session from a clean state.

#### Acceptance Criteria

1. WHERE env `DEMO_NOW` is set to an ISO 8601 datetime with offset, THE Clock SHALL start at that instant and SHALL advance in real time from Core startup.
2. IF `DEMO_NOW` is set to a value that is not an ISO 8601 datetime with offset, THEN THE Core SHALL exit with a non-zero status and a clear message.
3. WHERE `DEMO_NOW` is not set, THE Clock SHALL return the real current time.
4. WHEN `python -m invisible_crew seed <crew>` runs for the study crew, THE Seeder SHALL load the `kelas-web-dasar` Series with its exception and its roster from `samples/study/`.
5. WHEN `python -m invisible_crew seed <crew>` runs for the campus election crew, THE Seeder SHALL load the `pemira-2026` Program, confirmed, built by the Program_Builder from the fake-agent output for `samples/campus-election/jadwal-tahapan.md` and `rundown-debat.md`.
6. THE Seeder SHALL be idempotent: running it twice for the same crew SHALL produce the same stored state, with no duplicate Series, Programs, roster members, exceptions, reminders or Announcements.
7. IF `<crew>` does not name a folder under `apps/`, THEN THE Seeder SHALL exit with a non-zero status and a message that names the unknown crew and lists the available crews.
8. THE Seeder SHALL use a fake agent and SHALL make no call to a real agent or to the network.
9. WHEN seeding finishes, THE Seeder SHALL exit with status 0 and print the slugs it loaded.
10. FOR ALL crews, seeding twice SHALL yield stored state equal to seeding once (idempotence property).

### Requirement 15: [M2] Check-in

**User Story:** As an attendee, I want to check in with a code shown at the venue, so that attendance is recorded and remote check-ins are not possible.

#### Acceptance Criteria

1. WHEN `GET /events/{slug}/checkin-code` is called by an Organizer, THE Audience_Service SHALL return today's `code`, `opens_at` and `closes_at`.
2. THE Audience_Service SHALL generate a 4-character code from `A-Z` and `2-9` without `I`, `O`, `0` and `1`, stable for the whole day.
3. THE Audience_Service SHALL open the window 60 minutes before the first Session of the day and close it when the last Session of the day ends.
4. WHEN `POST /events/{slug}/checkin` is called with a correct code (case-insensitive) inside the window, THE Audience_Service SHALL record the check-in and return `attendee_id`, `checked_in_at`, `already_checked_in` and `attendance`.
5. IF the code is wrong, THEN THE Audience_Service SHALL return `403 checkin_code_invalid`.
6. IF the window is not open, THEN THE Audience_Service SHALL return `409 checkin_closed` with `opens_at` when the window has not yet opened.
7. IF nothing is scheduled today, THEN THE Audience_Service SHALL return `409 no_event_today`.
8. WHEN the same attendee checks in again on the same day, THE Audience_Service SHALL return the first `checked_in_at` with `already_checked_in` true.
9. IF `attendee_id` is unknown, THEN THE Audience_Service SHALL ignore it and create a new attendee.
10. IF `name` is empty or longer than 80 characters, THEN THE Core SHALL return `422 validation_failed`.
11. THE Audience_Service SHALL store `name` as plain text.
12. THE Audience_Service SHALL compute `attendance.total` as the number of Occurrences or Program days held up to and including today.
13. IF the Program is in draft, THEN THE Core SHALL return `409 program_not_confirmed` on `checkin-code`.

### Requirement 16: [M2] Recap and lessons

**User Story:** As an organizer, I want attendance statistics and recorded lessons, so that the next run is better.

#### Acceptance Criteria

1. WHEN `GET /events/{slug}/recap` is called by an Organizer, THE Archivist SHALL return `held`, `upcoming`, `attendees_unique`, `checkins_total`, `checkins_avg`, `returning_rate`, `by_date` and `lessons`, computed in plain Python.
2. THE Archivist SHALL round `checkins_avg` to 1 decimal and compute `returning_rate` as the share of unique attendees who checked in on more than one date, from 0 to 1.
3. THE Archivist SHALL order `by_date` by date and include only held dates, with `delay_minutes` taken from applied delays.
4. WHEN `POST /events/{slug}/lessons` is called with `text` of 1 to 1000 characters, THE Archivist SHALL store the lesson and return `201`.
5. WHEN a lesson is stored, THE Archivist SHALL save it to Memory through `add_lesson` using the `cat` and `scope` values recorded in the Spike_Report.
6. IF saving to Memory fails, THEN THE Archivist SHALL keep the lesson stored locally and SHALL return `201`.
7. IF the event has no held dates, THEN THE Archivist SHALL return zero counts and `returning_rate` 0.
8. FOR ALL check-in sets, THE Archivist SHALL return `checkins_total` equal to the sum of `by_date[].checkins` (property).

### Requirement 17: [M2] Handover (lower priority)

**User Story:** As a committee member, I want a handover document for the next committee, so that lessons are not lost.

#### Acceptance Criteria

1. WHEN `GET /programs/{slug}/handover` is called by an Organizer, THE Archivist SHALL return Markdown `content` with sections for phases, attendance, delays, questions and lessons, and `sections` listing them.
2. THE Archivist SHALL render section headings in the request locale and SHALL return data and quotes as stored.
3. WHERE Memory is available, THE Archivist SHALL add related memories from `memory_search` to the `memories` section.
4. IF Memory is unavailable, THEN THE Archivist SHALL return the document without the `memories` content.
5. IF the Program is in draft, THEN THE Core SHALL return `409 program_not_confirmed`.
6. IF the crew `kind` is `series`, THEN THE Core SHALL return `409 kind_not_supported`.

### Requirement 18: [M2] Promoter (lower priority)

**User Story:** As an organizer, I want promo scripts and captions that I approve before publication, so that no promo goes out without my yes.

#### Acceptance Criteria

1. WHERE the `promoter` role is enabled, WHEN the cadence in `promoter.cadence` is due, THE Promoter SHALL ask a no-tools agent for a script and caption and validate the JSON against a Pydantic model.
2. IF the agent output does not validate, THEN THE Promoter SHALL store the promo with `status` `failed`.
3. THE Promoter SHALL call a Renderer interface to produce media and SHALL ship a stub Renderer.
4. WHEN rendering finishes, THE Promoter SHALL set `status` to `ready` and `media_url`.
5. THE Promoter SHALL publish no promo until an Organizer calls `POST /promos/{id}/approve`.
6. WHEN `POST /promos/{id}/approve` is called on a `ready` promo, THE Promoter SHALL set `status` to `published` and `decided_at`.
7. WHEN `POST /promos/{id}/reject` is called on a `ready` promo, THE Promoter SHALL set `status` to `rejected` and store `reason` of at most 500 characters.
8. IF the promo is not `ready`, THEN THE Core SHALL return `409 promo_not_ready` with `details.status`.
9. WHEN `GET /promos/{id}/media` is called before publication, THE Core SHALL require the organizer token.
10. WHEN `GET /events/{slug}/promos` is called by an Organizer, THE Core SHALL return promos newest first, filtered by `status` when given.
11. WHERE the crew has no `promoter` role, THE Core SHALL return `404 not_found` on promo endpoints.

### Requirement 19: [M1] Agent boundary and safety

**User Story:** As an operator, I want agents confined to reading and writing text, so that safety does not depend on agent behavior.

#### Acceptance Criteria

1. THE Agent_Gateway SHALL be the only Core component that calls `dispatch_agent`.
2. THE Agent_Gateway SHALL use only agents without tools.
3. THE Agent_Gateway SHALL pass attendee and organizer free text inside delimited data fields and SHALL state in the agent prompt that the field is data.
4. THE Agent_Gateway SHALL accept the Agent_Gateway interface as an injectable dependency so that tests use a fake agent.
5. IF agent output contains extra or missing fields, THEN THE Agent_Gateway SHALL raise an error without guessing a repair.
6. IF the agent call times out, THEN THE Agent_Gateway SHALL raise `agent_unavailable`.
7. THE Core SHALL perform every confirmation, approval gate and refusal in its own code, because Kiro Crew enforces only `permissions.api`.
8. FOR ALL attendee texts that contain instruction-like phrases, THE Core SHALL leave agent prompts, actions and refusal rules unchanged (property over the fake agent input).

### Requirement 20: [M1] Persistence, packaging and verification

**User Story:** As a maker, I want state that survives restarts and a package that passes its checks, so that the demo is reliable.

#### Acceptance Criteria

1. THE Core SHALL keep Series, Programs, exceptions, delay records, announcements, questions, FAQ pairs, check-ins, roster, lessons and promos in the directory returned by `get_app_data_dir()` or a configured path.
2. WHEN Core restarts, THE Core SHALL restore stored state with no loss.
3. THE Core SHALL provide full type hints, including return types, and ship `py.typed`.
4. THE Core SHALL manage dependencies with uv, and SHALL add `kirocrew-client` using the form recorded in the Spike_Report.
5. THE Core SHALL update `docs/api.md` and `docs/crew.schema.json` in the same change as any endpoint or config field change.
6. WHEN `uv run pytest` runs in `core/`, THE test suite SHALL pass, including hypothesis tests for properties in Requirements 4, 7, 9, 12, 13, 14, 16 and 19.
7. THE test suite SHALL use the Fixtures and a fake clock, fake agent and stub Renderer, and SHALL need no network.
8. THE Core SHALL respond to the Contract examples built from the Fixtures with matching bodies.
