# Invisible Crew

**A Kiro Crew template that runs volunteer community activities behind the scenes:** weekly study jams that don't wear organizers out, and yearly elections that don't forget.

Built for **Kiroween 2026**, category **Skeleton Crew**: one lean skeleton, two distinct apps built from it.

| | |
|---|---|
| Live demo | https://invisible-crew.pages.dev |
| Weekly crew (attendee page) | https://invisible-crew.pages.dev/study-crew/e/kelas-web-dasar |
| Yearly crew (attendee page) | https://invisible-crew.pages.dev/campus-election-crew/e/pemira-2026 |
| Weekly crew (organizer dashboard) | https://invisible-crew.pages.dev/study-crew/o/kelas-web-dasar |
| Yearly crew (organizer dashboard) | https://invisible-crew.pages.dev/campus-election-crew/o/pemira-2026 |
| Demo video (2:50) | https://youtu.be/y_5dBXi2JeU |
| License | [MIT](LICENSE) |

> The organizer dashboards need an organizer token, which judges receive in the Devpost submission form. Without it, the dashboard shows an "invalid organizer link" screen. No credentials are stored in this repository.

---

## The problem

Most community activities run on volunteers, and two patterns keep hurting them:

- **Weekly activities wear people out.** Every week the organizers send the same reminders, answer the same questions and swap mentors in a group chat.
- **Yearly activities forget everything.** A student-election committee changes every year, and the new team starts from zero.

## What it does

Invisible Crew is a **template** for "invisible crews": Kiro Crew Apps that take over the repetitive, time-bound work of a community activity. Organizers and attendees only open a web page. Nobody installs anything or creates an account.

### Two apps from one skeleton (`apps/`)

| | [`apps/study-crew/`](apps/study-crew) (weekly) | [`apps/campus-election-crew/`](apps/campus-election-crew) (yearly) |
|---|---|---|
| Shape | Recurring **series** with exceptions (one meeting moved from Saturday to Sunday) | One-off **program** with phases, ending in a debate day |
| Live day | "Running late?" Preview two plans: shift everything, or compress flexible sessions so the day still ends on time | Same planner. Candidates' speaking time is **never compressed**, as the election rules require |
| Questions | Answered from the event documents and organizer FAQ; anything else is forwarded to the organizers' inbox | The same, plus **strict neutrality**: opinions about candidates are refused |
| People | A mentor roster that respects unavailability | One tap updates the schedule and announces it to every attendee |

**Attendees** see what is happening now and up next, upcoming meetings (moved ones clearly marked), who is on duty, announcements, an iCalendar subscription link, and an "Ask" tab.
**Organizers** get a dashboard with the live schedule, a delay preview that is applied only after an explicit yes, a question inbox where one answer can become an FAQ entry, the roster, and a recap with lessons learned.

### Safety rules live in code, not in a prompt

- Nothing is scheduled or broadcast without a preview and an explicit yes. The backend enforces this, not only the UI.
- A document answer is shown only if its quote appears verbatim in the source document. Otherwise the question is forwarded instead of guessed.
- Opinions about candidates and attempts to override instructions are refused deterministically, before any agent sees the text. Attendee text is always treated as data.
- The app is bilingual: Indonesian by default and English. Answers come in the language of the question.

---

## Architecture

```text
            attendees / organizers (browser, no install)
                          │
                web/  (React + Vite, one app for every crew)
                          │  GET /api/crew → kind, roles, plugins
          ┌───────────────┴────────────────┐
   study-crew backend              campus-election-crew backend
   (core/ + apps/study-crew)       (core/ + apps/campus-election-crew)
          │                                 │
   SQLite · scheduler · Herald templates · Concierge (FAQ → quote check → agent → forward)
          │
   Kiro Crew: app.json + no-tools concierge agent, installed and trusted per app
```

- **`core/`**: the shared Python 3.12 backend (FastAPI, Pydantic, SQLite), on the same Python version Kiro Crew uses for app backends. Reminders, schedule math, the delay planner and validation are deterministic, so they cost no credits and cannot hallucinate. An in-process scheduler sends reminders, because Kiro Crew crons only prompt agents.
- **`web/`**: the one React + Vite + Tailwind app for any crew. It reads `GET /api/crew` and renders only what that crew's `kind`, roles and plugins allow. There is no crew name anywhere in `core/` or `web/` source, and [a boundary test](core/tests/test_boundary.py) enforces this.
- **`apps/<crew>/`**: configuration only: `app.json` (Kiro Crew manifest), `crew.yaml`, documents, `seed.yaml`, message templates in `id`/`en`, and `agents/concierge.json`.
- **`starter/`**: a complete example crew in English (a weekly book club). `python -m invisible_crew new <name>` copies it.

The HTTP contract between web and backend is [`docs/api.md`](docs/api.md), and the crew configuration schema is [`docs/crew.schema.json`](docs/crew.schema.json).

### Who uses it

| Layer | What they do | What they install |
|---|---|---|
| Maker | Builds new kinds of crews from `starter/` | This repository |
| Operator | Runs Kiro Crew and a crew backend for a community | Kiro Crew + a crew app |
| Organizer | Runs the activity from the web dashboard | Nothing |
| Attendee | Follows the schedule and asks questions | Nothing |

---

## How we used Kiro

The whole project was built spec-first in Kiro, by two developers working in parallel from one contract.

- **Steering** ([`.kiro/steering/`](.kiro/steering)): `product.md`, `tech.md` and `structure.md` are always on. `crew-sdk.md` loads only for `core/`, `apps/` and `starter/`, and `web.md` only for `web/`.
- **Contract first**: before any code, Kiro produced [`docs/api.md`](docs/api.md) (29 endpoints, JSON examples, machine-readable error codes, a change log) and [`docs/crew.schema.json`](docs/crew.schema.json). Both specs build against them.
- **Specs** ([`.kiro/specs/`](.kiro/specs)): `core`, `web` and `study-crew`. Requirements are written in EARS (`WHEN … THE system SHALL …`) and split into demo-critical **M1** and optional **M2** milestones. The designs list explicit spike decision points (DP-1 to DP-10), each with a safe default while unresolved. Kiro executed the task lists task by task.
- **A spike before building** ([`docs/spike.md`](docs/spike.md)): Kiro read the installed Kiro Crew source to settle the unknowns. It found how third-party backends are launched, that they run on Python 3.12 with a stripped environment, that crons only prompt agents, and how the gateway proxies `/api`. Each answer is recorded as observed or `unverified`.
- **Property-based testing**, 14 properties:
  - Hypothesis in the core: the delay planner keeps order, has no overlaps, never goes below a session's minimum and reports exact overrun; series expansion with skipped and moved meetings is deterministic; no answer is returned without a verbatim quote.
  - fast-check in the web app: untrusted text is always rendered literally, locale resolution, and plugin rendering.
- **MCP**: fetch, to read the Kiro Crew docs for the SDK steering, and Playwright for UI checks.
- **Kiro Crew**: each crew is a Kiro Crew App with a no-tools concierge agent that Crew registers as a custom Kiro agent. Both apps are installed and trusted **per app**. Third-party code is never enabled globally.

---

## Run locally

Requirements: [uv](https://docs.astral.sh/uv/) with Python 3.12, and Node.js 20 or newer.

### Backend (one process per crew)

```sh
cd core
uv sync
DATA_DIR=.data/study-crew CREW_DIR=../apps/study-crew uv run python -m invisible_crew seed study-crew

ORGANIZER_TOKEN=dev-only-token \
CREW_DIR=../apps/study-crew \
DATA_DIR=.data/study-crew \
DEMO_NOW=2027-01-23T09:40:00+08:00 \
CORS_ORIGINS=http://localhost:5173 \
uv run uvicorn invisible_crew.app:app --port 9150
```

Repeat for `campus-election-crew` on port 9151 (for example with `DEMO_NOW=2026-12-10T14:20:00+08:00`).

| Variable | Purpose |
|---|---|
| `ORGANIZER_TOKEN` | Required. Secret for organizer endpoints (sent as `X-Organizer-Token`) |
| `CREW_DIR` | The crew folder to load (`../apps/<crew>`) |
| `DATA_DIR` | Where the SQLite store lives |
| `DEMO_NOW` | Optional. Starts the clock at a fixed moment (ISO 8601 with offset), then runs in real time |
| `CORS_ORIGINS` | Comma-separated web origins allowed to call the API |
| `AGENT_GATEWAY` | `kiro` to use the Kiro Crew agent. Anything else uses the deterministic fallback |

All API routes live under `/api`. `GET /health` stays at the root.

### Web

```sh
cd web
npm install
cp .env.example .env.local
npm run dev
```

`.env.example` starts with mock data. To use the backends, set this in `web/.env.local`:

```dotenv
VITE_CREWS='{"study-crew":"http://127.0.0.1:9150/api","campus-election-crew":"http://127.0.0.1:9151/api"}'
VITE_USE_MOCK=0
```

The organizer dashboard is at `/<crew>/o/<slug>?t=<ORGANIZER_TOKEN>`. The token is moved to session storage and removed from the URL.

### Tests

```sh
cd core && uv run pytest     # 261 tests, including Hypothesis properties
cd web && npm test           # 342 tests, including fast-check properties
cd web && npm run build && npm run lint
```

### With Kiro Crew

```sh
kirocrew app install apps/study-crew
# trust only this app: add it to agent.apps_trusted and agent.apps_trusted_local (or approve the dashboard prompt)
kirocrew app enable study-crew
```

The concierge agent then appears as `study-crew--concierge`. Kiro Crew keeps agent tasks behind operator approval. That is why the public demo answers from organizer FAQs and deterministic rules, and forwards everything else to the organizers.

---

## Create your own crew

```sh
cd core
uv run python -m invisible_crew new neighborhood-cleanup-crew
```

This copies `starter/` to `apps/neighborhood-cleanup-crew/`, sets its name, and validates `crew.yaml` against the schema. Then:

1. Edit `crew.yaml` (kind, roles, locales, timeline, reminders) and `app.json`.
2. Put your public documents in `docs/` (the concierge answers only from these).
3. Edit `seed.yaml` (series or program, agenda, roster) and the message templates in `templates/{en,id}/`.
4. Run `uv run pytest`, then seed and start the backend as shown above.

The generator never overwrites an existing crew. No code changes are needed in `core/` or `web/`.

---

## Repository map

```text
.kiro/         steering, specs (requirements, design, tasks)
apps/          study-crew/ and campus-election-crew/ (configuration only)
core/          shared Python backend and tests
web/           shared React web app and tests
starter/       the crew template copied by `new`
samples/       fictional sample documents used for seeds and tests
docs/          API contract, crew schema, spike report
```

All people, places and organizations in `samples/` and `apps/*/docs/` are fictional.

## Team

Two 5th-semester students at Universitas Primakara (Bali, Indonesia), and both of us are community organizers.

## License

[MIT](LICENSE)
