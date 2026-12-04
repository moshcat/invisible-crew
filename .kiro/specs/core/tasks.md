# Implementation Plan: core (reduced M1)

## Overview

This plan covers only the [M1] requirements of `core/`: R1 (spike), R2, R3, R4 to R11, R13, R14, R19, R20 and R21. Tasks follow the build order in the requirements so a demo works early: spike, crew loading, series and today, delay planner, concierge, Herald and scheduler, program upload, roster, seed command. Agent boundary (R19), persistence and packaging (R20) are cross-cutting. Their pieces land in the task where they are first needed, and task 12 closes the remaining gaps.

All code is Python 3.13 with full type hints, managed with uv. Run `uv run pytest` from `core/`. Pure modules (`schedule`, `delay`, `roster`, `quotes`) come before the services that use them. Four hypothesis property tests sit next to their implementations as optional sub-tasks. No task touches `web/` or any [M2] requirement.

## Tasks

- [ ] 1. Spike: resolve Kiro Crew unknowns (time-box 1 hour)
  - Stop after 1 hour. Mark every unresolved item `unverified` with the reason. Never write a guessed value.
  - Commit `docs/spike.md` before any task that depends on a spike result starts.
  - _Requirements: 1.10, 1.11, 1.15, 1.16_

  - [x] 1.1 Record platform findings in `docs/spike.md`
    - For each item write the question, method, observed result and date.
    - How `core/` ships inside an app, given `backend.entryPoint` cannot contain `..`. Name the exact `entryPoint`, `type` and `setup.onInstall` values.
    - Whether a Crew cron can call the backend or only prompts an agent, and the timezone of `cron_expr`. If it can only prompt an agent, record the decision to run the Scheduler in-process.
    - How public web traffic reaches Core: Gateway proxy at `/apps/{name}/api` (and whether it needs Crew authentication) or a tunnel to the backend port.
    - Organizer-token source decision: env `ORGANIZER_TOKEN` or Crew app config, with the reason.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.13, 1.14, 1.15, 1.16_

  - [ ] 1.2 Record agent and client findings in `docs/spike.md`
    - Call `dispatch_agent` with `samples/campus-election/rundown.jpg`. Record whether the image is readable, the return type and the timeout behavior.
    - Measure credits per `dispatch_agent` call on at least 3 calls.
    - Gateway paths used by each `CrewClient` method Core calls, for `permissions.api`.
    - `verify_proxy_request` parameters, failure behavior, and whether it works in FastAPI without consuming the body.
    - Agent JSON file format and the uv form for installing `kirocrew-client`.
    - _Requirements: 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.15, 1.16_

  - [ ] 1.3 Update `.kiro/steering/crew-sdk.md`
    - Replace each resolved `TODO(spike)` with the result recorded in `docs/spike.md`. Leave unresolved ones as `unverified`.
    - _Requirements: 1.12_

- [x] 2. Foundation: settings, errors, locale, crew loading, auth, store, app factory
  - [x] 2.1 Settings, error handling and locale
    - Add `config.py` (`Settings.load()` reads `ORGANIZER_TOKEN`, `DEMO_NOW`, data dir, `CREW_DIR`). Per the spike, the token source may differ. Exit non-zero with a message naming the setting when the token is missing or empty. Never use a default.
    - Add `errors.py` (`ApiError`, code-to-status table from `docs/api.md`, handlers for `ApiError`, `RequestValidationError`, `HTTPException` and unhandled exceptions). Responses use `{"error": {"code", "details"?}}`, contain no prose, and `extra_forbidden` maps to field code `unknown_field`.
    - Add `locale.py` (`resolve_locale`) and a middleware that sets `request.state.locale` and `Content-Language` on every response, including errors.
    - Add a logging filter that drops secrets and free-text fields.
    - Write unit tests for each error mapping, locale fallback and the startup failure.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.15, 3.16, 3.17_

  - [x] 2.2 Crew loader and `GET /crew`
    - Add `jsonschema` with `uv add jsonschema`.
    - Add `crew.py` with the `Crew` model and `CrewLoader.load()`. Validate `crew.yaml` against `docs/crew.schema.json` and report all failing paths. Add the checks the schema cannot express: name and displayName match `app.json`, name matches the folder, `concierge.docs` and `concierge.faq` stay inside the crew folder and exist, plugin ids are unique, `default_locale` is in `locales`.
    - Add the `GET /crew` router returning `name, displayName, kind, default_locale, locales, roles, plugins` with `config` defaulting to `{}`.
    - Write tests that load `apps/study-crew` and `apps/campus-election-crew`, and one failing test per refusal rule.
    - Keep crew names out of the code.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.11, 2.12_

  - [x] 2.3 Organizer auth, role and kind guards, proxy signature guard
    - Add `auth.py` with `OrganizerGuard` (missing header gives `401 organizer_token_required`, wrong gives `403 organizer_token_invalid`, compare with `hmac.compare_digest`).
    - Add `require_role` (`404 not_found`) and `require_kind` (`409 kind_not_supported` with `details.kind`).
    - Add `ProxySignatureGuard` using the method recorded in `docs/spike.md`. It skips `/health` and never requires a signature on direct requests. If the spike left this `unverified`, ship it disabled and leave a note in the module docstring.
    - Write tests for 401, 403, empty token header and the role and kind guards.
    - _Requirements: 3.9, 3.10, 3.11, 3.12, 3.13, 3.14_

  - [x] 2.4 SQLite store and app factory
    - Add `store.py` (`Store` protocol, `SqliteStore` using stdlib `sqlite3`, `:memory:` for tests, directory from `get_app_data_dir()` or `DATA_DIR`). Create the tables for events, exceptions, reminders, announcements, delay records and previews, questions, faq, roster and assignments from the design.
    - Add the `Deps` dataclass and `create_app(deps)` in `app.py`. Keep `GET /health` returning `{"status": "ok"}` with no auth, and keep a module-level `app` built from env so `uvicorn invisible_crew.app:app` works.
    - Add `tests/conftest.py` with fixtures: fake clock, in-memory store, `FakeAgentGateway` placeholder, and a `TestClient` built from `create_app`.
    - Write a test that data written to a file-backed store survives reopening it.
    - _Requirements: 2.10, 20.1, 20.2, 20.3, 20.7_

- [ ] 3. Checkpoint - Ensure all tests pass
  - Run `uv run pytest` in `core/`. Ensure all tests pass, ask the user if questions arise.

- [x] 4. Clock, series and today timeline
  - [x] 4.1 Clock and `DEMO_NOW`
    - Add `clock.py` with `Clock` protocol, `SystemClock`, `OffsetClock` (starts at `DEMO_NOW` and advances with a monotonic clock) and `FixedClock`.
    - `Settings.load()` rejects a `DEMO_NOW` without an ISO 8601 offset: non-zero exit with a clear message. Without `DEMO_NOW`, use the real time.
    - Write unit tests for all three behaviors with a fake monotonic source.
    - _Requirements: 21.1, 21.2, 21.3, 6.7_

  - [x] 4.2 Series models and expansion
    - Add Pydantic models (`Recurrence`, `AgendaItem`, `SeriesDef`, `Occurrence`, exception models), all with `extra="forbid"`. Enforce `until` xor `count`, weekday rules, and an occurrence length of 1 to 1440 minutes.
    - Add pure `schedule.py`: `base_dates`, `expand`, `derive_min_minutes` (use `Fraction` to avoid float error). Compute local times with `zoneinfo` so offsets follow the timezone. Count `count` before exceptions, skip months lacking the day, give a moved Occurrence `moved_from`.
    - Write example tests, including the `kelas-web-dasar` fixture with the 2027-02-06 move to 2027-02-07 09:00, which gives the six Occurrences in `docs/api.md`.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.12_

  - [x]* 4.3 Write property test for expansion with exceptions
    - **Property 2: Series expansion excludes skips, includes moves once, never collides**
    - Hypothesis test in `tests/test_schedule_exceptions_props.py` with generated recurrences and non-conflicting exception sets, at least 100 examples.
    - **Validates: Requirements 4.4, 4.5, 4.6, 4.10**

  - [x]* 4.4 Write property test for expansion determinism
    - **Property 3: Series expansion is deterministic**
    - Hypothesis test in `tests/test_schedule_determinism_props.py`.
    - **Validates: Requirements 4.11**

  - [x]* 4.5 Write property test for `derive_min_minutes`
    - **Property 4: Derived min_minutes is bounded and unit-rounded**
    - Hypothesis test in `tests/test_schedule_min_minutes_props.py`.
    - **Validates: Requirements 4.8**

  - [x] 4.6 Series service and API
    - Implement `SeriesService` and the routers for `POST /series`, `GET /series/{slug}` and `POST /series/{slug}/exceptions`. Use `require_kind("series")`. Require the organizer token on both `POST` routes only.
    - Preview (`confirm` false) stores nothing and returns at most 10 Occurrences, `occurrence_count`, `reminder_count` and the reminder list of the first Occurrence. Confirm stores the Series and inserts reminder rows, defaulting to the `crew.yaml` reminders and checking that each template exists in some locale folder.
    - `GET` defaults `from` to today (from the Clock) and `to` to `from` + 90 days, and rejects windows over 366 days.
    - Exceptions: `422 not_an_occurrence`, `409 exception_conflict`, `422 validation_failed` for a missing or extra `to`, `409 slug_taken`. On confirm, store the exception and cancel and reschedule the affected reminder rows. The notice text is wired in task 8.1.
    - Write API tests that assert the store is unchanged after a preview.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 5.12, 5.13, 3.14_

  - [x] 4.7 Today timeline
    - Implement `TimelineService.get_today` and `GET /events/{slug}/today` with `Cache-Control: no-store`. Return `status`, `sessions[]` with `state` (`done`, `live`, `upcoming`), `delay`, `now` and `next_date`. Use ids `a_0`, `a_1` for series agenda items. Apply the stored delay record when one exists.
    - Return `status` `none` with empty `sessions` when nothing is scheduled. Return `404 not_found` for an unknown slug (`details.resource` `event`) and for a draft program.
    - Take `now` only from the injected Clock.
    - Write tests with a fixed clock on the study fixture.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_

- [x] 5. Delay planner
  - [x] 5.1 Pure delay planner
    - Add `delay.py` with `remaining_sessions`, `plan_shift` and `plan_compress`. Shift moves every session and keeps lengths. Compress starts the first session later, cuts in session order within each session's slack, never goes below `min_minutes`, leaves sessions with `min_minutes` equal to length untouched, and uses an exact final cut. Neither function calls an agent or the store.
    - Write an example test that reproduces the `docs/api.md` example from the `rundown-debat` fixture (delay 15 at 14:25 on 2026-12-10, compress ends at 16:00).
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.11, 7.12_

  - [x]* 5.2 Write property test for plan structure
    - **Property 5: Delay plans preserve order, non-overlap and the session set**
    - Hypothesis test in `tests/test_delay_structure_props.py`.
    - **Validates: Requirements 7.8**

  - [x]* 5.3 Write property test for shift overrun
    - **Property 6: Shift plan always overruns by exactly the delay**
    - Hypothesis test in `tests/test_delay_shift_props.py`.
    - **Validates: Requirements 7.9**

  - [x]* 5.4 Write property test for compress overrun and floor
    - **Property 7: Compress plan overrun and floor are exact**
    - Hypothesis test in `tests/test_delay_compress_props.py`.
    - **Validates: Requirements 7.10**

  - [x] 5.5 Delay service and API
    - Implement `DelayService` and the routers for `POST /events/{slug}/delay` and `POST /events/{slug}/delay/apply`. Both are organizer-only.
    - Preview validates `minutes` 1 to 240, stores one preview per event for 10 minutes with a timeline hash, and changes nothing else. Return `409 no_event_today`, `409 event_ended` and `409 program_not_confirmed` as specified.
    - Apply returns `409 no_pending_delay` for a missing or expired preview and `409 delay_preview_stale` when the timeline changed. On success write the delay record, reschedule today's remaining reminder rows and discard the preview. The notice text is wired in task 8.1.
    - Write API tests for each error code and the apply flow with a fixed clock.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9_

- [ ] 6. Checkpoint - Ensure all tests pass
  - Run `uv run pytest` in `core/`. Ensure all tests pass, ask the user if questions arise.

- [x] 7. Agent gateway, concierge and forwarded questions
  - [x] 7.1 Agent gateway and fake agent
    - Add `agent.py` with the `AgentGateway` protocol, `FakeAgentGateway` (canned JSON by agent name and fixture) and `KiroAgentGateway`. Only `KiroAgentGateway` imports `kirocrew-client`. Fill in its call shape from `docs/spike.md`. If the spike left it `unverified`, raise `NotImplementedError` at construction.
    - The gateway wraps free text in a delimited data block, states in the prompt that the block is data, and validates output with Pydantic `extra="forbid"` models. Extra or missing fields raise `AgentOutputError` with no repair. A timeout raises `AgentUnavailableError`, mapped to `503 agent_unavailable`.
    - Add the dependency form recorded in the spike with `uv add`. If the spike is `unverified`, use `uv add "kirocrew-client @ git+https://github.com/kirodotdev/KiroCrew#subdirectory=packages/kirocrew-client-py"` from `tech.md`.
    - Write unit tests: instruction-like attendee text stays inside the data block and the instruction part of the prompt is unchanged, extra fields are rejected, a timeout raises the right error.
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.8, 20.4_

  - [x] 7.2 Quote checker and FAQ store
    - Add pure `quotes.py` with `quote_in_document` (exact substring after normalizing line endings only).
    - Add the FAQ store: load pairs from `concierge.faq` in the crew folder, add pairs to the `faq` table, normalize (casefold, trim) for matching.
    - Write unit tests for verbatim matches, near misses and FAQ lookup.
    - _Requirements: 9.1, 9.2, 9.5, 10.5, 10.6_

  - [x]* 7.3 Write property test for the quote gate
    - **Property 8: Concierge answers only when the quote is verbatim in the source**
    - Hypothesis test in `tests/test_quotes_props.py` with true substrings and mutated non-substrings, run through the checker and the Concierge decision logic with the fake agent.
    - **Validates: Requirements 9.5, 9.6, 9.17**

  - [x] 7.4 Concierge service and ask endpoint
    - Implement `ConciergeService.ask` and `POST /events/{slug}/ask`. Order: rate limit (10 per minute per client and event, `429 rate_limited` with `details.retry_after_seconds` and `Retry-After`), length check (1 to 500, else `422 validation_failed`), FAQ, then agent.
    - Define the agent output as a discriminated union (`answer`, `not_covered`, `opinion`, `off_topic`). Accept an answer only if the Quote_Checker accepts its quote. Otherwise, and on `not_covered`, agent unavailable or invalid output, forward the question and return `{"forwarded": true, "question_id": ...}`. Return `503 agent_unavailable` only when forwarding fails.
    - Return `{"refused": "opinion_refused"}` when `concierge.neutral` is true and the agent flags an opinion. Return `{"refused": "out_of_scope"}` for off-topic or instruction-override text. Return `document`, `section` and `quote` untranslated.
    - Write tests that run every case in `samples/study/eval-questions.md` and `samples/campus-election/eval-questions.md` against the fake agent.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 9.12, 9.13, 9.14, 9.15, 9.16, 9.18_

  - [x] 7.5 Question inbox and answers
    - Add the inbox with `secrets.token_urlsafe(16)` ids. Implement `GET /questions/{id}` (returns `id`, `status`, `answer` only), `GET /events/{slug}/questions` (organizer, newest first, `status` filter) and `POST /questions/{id}/answer` (organizer, 1 to 2000 characters).
    - Return `409 question_already_answered` and `404 not_found` with `details.resource` `question`. When `add_to_faq` is true, store the pair in the question locale in the app data directory, never in the crew YAML. A later matching question is answered from the FAQ.
    - Store question text as plain text and return it unchanged.
    - Write API tests for the full forward, answer and FAQ-hit flow.
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9_

- [x] 8. Herald, announcements and scheduler
  - [x] 8.1 Herald rendering and notices
    - Add `herald.py`. Render `apps/<crew>/templates/<locale>/<template>.j2` once per crew locale with no agent call, using a Jinja2 environment with `StrictUndefined` and autoescape off. Fall back to the `default_locale` template when one is missing.
    - Pass only the variables in the Template variables table: `title`, `location`, `date_text`, `old_date_text`, `new_date_text`, `start_time`, `end_time`, `tz_label`, `delay_minutes`, `first_session_title`, `first_session_start`, `ends_at`, `overrun_minutes`. Pre-format dates and times as strings in the render locale and event timezone. `delay_minutes` and `overrun_minutes` are integers. A missing or extra variable raises an error naming the template, locale and variable.
    - Wire notices (`occurrence_moved`, `occurrence_skipped`, `delay_notice`) into the exception confirm of 4.6 and the delay apply of 5.5. Add rendered reminder text to the series preview. Never include attendee free text.
    - Write tests with templates in a temp crew folder for both locales, the fallback, and the strict-variable failure.
    - _Requirements: 11.1, 11.2, 11.4, 11.13, 5.9, 8.6_

  - [x] 8.2 Scheduler and announcements API
    - Add `scheduler.py` with a `Scheduler` protocol, `ManualScheduler` for tests and `InProcessScheduler` (asyncio loop calling `tick`). Per `docs/spike.md`, if crons can call the backend, add a tick endpoint that reuses the same `tick`. Otherwise the in-process scheduler is the only mode.
    - `tick(now)` marks due `pending` reminders `fired` in one atomic update, appends a `kind` `reminder` announcement with `sent_at` equal to the fire time, and fires each reminder at most once. After a restart it catches up due reminders in `send_at` order and marks reminders of ended occurrences `cancelled` instead of firing them.
    - Implement `GET /events/{slug}/announcements`: newest first, request locale with `locale` field, `since` (strictly later), `limit` 1 to 200 default 50, `{"announcements": []}` when empty, `Cache-Control: no-store`, `404 not_found` for a draft program.
    - Start and stop the scheduler in the app lifespan.
    - Write tests with `ManualScheduler`: single fire, restart catch-up order, skipped ended occurrence, `since` and `limit`.
    - _Requirements: 11.3, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11, 11.12, 1.4_

- [ ] 9. Program upload
  - [x] 9.1 Program models and builder service
    - Add Pydantic models (`Session`, `Phase`, `ProgramDraft`, `Program`, warnings) with `extra="forbid"`.
    - Implement `ProgramService.create`: accept 1 to 5 files of the allowed types, at most 10 MB each and 25 MB total, send them to the no-tools agent through the gateway, validate the JSON, check phase and session ordering with no overlaps, add the warnings `min_minutes_defaulted`, `timezone_defaulted` and `source_conflict`, and store the draft with `status` `draft` and `revision` 1. Schedule and send nothing.
    - Implement the correction call: 1 to 2000 characters sent as data, `revision` plus 1, draft unchanged on failure.
    - Write tests with the fake agent on `samples/campus-election/jadwal-tahapan.md` and `rundown-debat.md`, producing the draft in `docs/api.md`.
    - _Requirements: 13.1, 13.2, 13.7, 13.8, 13.9, 13.10, 13.11, 13.12, 13.13, 13.14, 13.15, 13.19, 13.20, 13.22_

  - [ ] 9.2 Program endpoints and confirm
    - Add `POST /programs` (multipart, organizer, `require_kind("program")`), `POST /programs/{slug}/draft` and `POST /programs/{slug}/confirm`.
    - Return `422 file_required`, `422 too_many_files` with `details.max` 5, `415 file_type_unsupported` and `413 file_too_large` with `part_index`, `422 parse_failed` with `details.stage`, `409 slug_taken`.
    - Confirm checks the `revision` (`409 revision_mismatch` with `current_revision`), rejects already-confirmed programs (`409 program_already_confirmed` for draft and confirm), sets `confirmed`, inserts reminder rows for every session and returns `reminders_scheduled`.
    - Write API tests for each error and the confirm flow.
    - _Requirements: 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.16, 13.17, 13.18, 13.19, 5.3_

- [ ] 10. Roster
  - [x] 10.1 Pure roster module
    - Add `roster.py` with `assign` (lowest count among available members, ties broken by the next member in rotation after the last assigned, `None` when nobody is available), `swap` (raises on unavailable member or invalid swap, marks both rows `swapped`) and `is_balanced`.
    - Write example tests, including rejecting the swap of 2027-01-23 and 2027-02-07 for the `samples/study/roster-mentor.md` fixture with `member_unavailable` for `m-putu` on `2027-01-23`.
    - _Requirements: 14.2, 14.3, 14.4, 14.6, 14.7, 14.8, 14.16_

  - [ ]* 10.2 Write property test for unavailability
    - **Property 11: Roster never assigns an unavailable member**
    - Hypothesis test in `tests/test_roster_unavailable_props.py`.
    - **Validates: Requirements 14.13**

  - [ ]* 10.3 Write property test for balance
    - **Property 12: Roster without unavailability stays balanced**
    - Hypothesis test in `tests/test_roster_balance_props.py`.
    - **Validates: Requirements 14.14**

  - [ ]* 10.4 Write property test for swap counts
    - **Property 13: Swap preserves member counts**
    - Hypothesis test in `tests/test_roster_swap_props.py`.
    - **Validates: Requirements 14.15**

  - [x] 10.5a Roster read service and API
    - Implement `GET /series/{slug}/roster` as a public route for series crews with the `roster` role.
    - Return whole-series `counts`, windowed assignments and sorted `unavailable`. With no roster, return empty lists and `balanced` true.
    - Write essential API tests.
    - _Requirements: 14.10, 14.11, 14.12_

  - [ ] 10.5b Roster write and swap API (deferred)
    - Implement `POST /series/{slug}/roster` and `POST /series/{slug}/roster/swap`. Organizer token on both routes.
    - Setting the roster stores 1 to 100 members (slug ids, names 1 to 80 characters, at most 366 unique `unavailable` dates), keeps past assignments and recomputes from the first future Occurrence, clearing future swaps. Skipped Occurrences get no assignment.
    - Return `422 swap_invalid` for equal, unassigned or past dates, naming the earlier date for `member_unavailable`, and `409 roster_empty`.
    - Write API tests.
    - _Requirements: 14.1, 14.2, 14.5, 14.6, 14.8, 14.9_

- [x] 11. Checkpoint - Ensure all tests pass
  - Run `uv run pytest` in `core/`. Ensure all tests pass, ask the user if questions arise.

- [ ] 12. Seed command and cross-cutting wiring
  - [x] 12.1 Seed command
    - Add `seed.py` and `__main__.py` for `python -m invisible_crew seed <crew>`. The study crew loads the `kelas-web-dasar` series with its exception and roster from `samples/study/`. The campus election crew loads `pemira-2026`, confirmed, built through `ProgramService` with `FakeAgentGateway`. Make no network or real agent call.
    - Make it idempotent with existence checks or `ON CONFLICT DO NOTHING` on slug, date and template keys: no duplicate series, programs, members, exceptions, reminders or announcements.
    - An unknown crew exits non-zero and lists the folders under `apps/`. Success exits 0 and prints the loaded slugs.
    - Write tests that seed twice and compare stored state, and that cover the unknown crew case.
    - _Requirements: 21.4, 21.5, 21.6, 21.7, 21.8, 21.9, 21.10_

  - [ ] 12.2 Restart and contract-example tests
    - Add tests that reopen a file-backed store and confirm series, programs, announcements, questions and roster are intact.
    - Add contract tests that call each M1 endpoint with fixture data and compare bodies to the examples in `docs/api.md`.
    - Use only the fake clock, fake agent and in-memory or temp-file store, with no network.
    - _Requirements: 20.2, 20.7, 20.8_

  - [ ] 12.3 Packaging, typing and contract docs
    - Confirm `py.typed` ships, every function has type hints including return types, and `pyproject.toml` lists the new dependencies (`jsonschema`, `python-multipart`, `kirocrew-client` in the form from the spike). Use `uv add`, not pip.
    - Update `docs/api.md` and `docs/crew.schema.json` for any endpoint or config field that changed during implementation, and keep the MSW mocks in `web/` consistent only if the contract changed.
    - Do not edit the backend section of `apps/*/app.json` until `docs/spike.md` records the entry point.
    - Run `uv run pytest` and make sure the whole suite passes.
    - _Requirements: 20.3, 20.4, 20.5, 20.6_

- [x] 13. Final checkpoint - Ensure all tests pass
  - Run `uv run pytest` in `core/`. Ensure all tests pass and both crews run from seed data, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. Each is a Hypothesis property test, at least 100 examples, tagged `Feature: core, Property N`.
- Tasks 4.6 and 5.5 store reminder rows and notices first. Task 8.1 adds the rendered text, so there is no orphaned code.
- Properties 1, 9, 10, 14 and 15 from the design belong to Requirements 2.13, 12.8, 13.21, 19.8 and 16.8. Property 14 is covered by unit tests in 7.1. Properties 9 and 15 are [M2]. Properties 1 and 10 have no property sub-task in this reduced scope.
- The M1 gate is task 11 plus `uv run pytest` passing, then both crews running from seed data.
- Deferred, not planned here: [M2] items (R12 calendar, R15 check-in, R16 recap and lessons, R17 handover, R18 promoter) wait until M1 is demo-ready.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["2.1"] },
    { "id": 4, "tasks": ["2.2", "2.3"] },
    { "id": 5, "tasks": ["2.4"] },
    { "id": 6, "tasks": ["3"] },
    { "id": 7, "tasks": ["4.1", "4.2"] },
    { "id": 8, "tasks": ["4.3", "4.4", "4.5", "4.6"] },
    { "id": 9, "tasks": ["4.7"] },
    { "id": 10, "tasks": ["5.1"] },
    { "id": 11, "tasks": ["5.2", "5.3", "5.4", "5.5"] },
    { "id": 12, "tasks": ["6"] },
    { "id": 13, "tasks": ["7.1", "7.2"] },
    { "id": 14, "tasks": ["7.3", "7.4"] },
    { "id": 15, "tasks": ["7.5"] },
    { "id": 16, "tasks": ["8.1"] },
    { "id": 17, "tasks": ["8.2"] },
    { "id": 18, "tasks": ["9.1"] },
    { "id": 19, "tasks": ["9.2"] },
    { "id": 20, "tasks": ["10.1"] },
    { "id": 21, "tasks": ["10.2", "10.3", "10.4", "10.5"] },
    { "id": 22, "tasks": ["11"] },
    { "id": 23, "tasks": ["12.1"] },
    { "id": 24, "tasks": ["12.2", "12.3"] },
    { "id": 25, "tasks": ["13"] }
  ]
}
```
