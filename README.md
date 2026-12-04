# invisible-crew

invisible-crew is a Kiro Crew template for recurring volunteer and community activities. It keeps schedules, reminders, rosters, document-based questions, recaps, and handovers in one reusable backend and web app. Each activity lives in its own crew folder as configuration, documents, and message templates.

## Who uses it

| Layer | What they do | What they install |
| --- | --- | --- |
| Maker | Builds the shared backend, web app, and crew templates. | This repository and its development tools. |
| Operator | Installs Kiro Crew and configures a crew for a community. | Kiro Crew and a crew app. |
| Organizer | Runs the activity, confirms schedules, answers forwarded questions, and approves broadcasts. | Nothing. Organizers use the web app. |
| Attendee | Checks the schedule, reads updates, and asks questions. | Nothing. Attendees use the web app. |

## Repository map

```text
core/       Shared Python 3.12 backend, API, scheduling logic, and tests
web/        Shared React frontend for organizers and attendees
apps/       Configured crew apps
starter/    Complete recurring-activity scaffold used by the crew generator
```

Shared behavior belongs in `core/` or `web/`. Crew-specific schedules, documents, templates, and agent definitions belong in `apps/<crew>/`.

## Included crews

`apps/study-crew/` runs a weekly community study group. It demonstrates a recurring series, reminders, a mentor roster, document-based questions, and recaps.

`apps/campus-election-crew/` runs a yearly campus election. It demonstrates program phases, debate timing, election-rules questions, delay handling, and committee handover.

Both crews use the same backend and frontend. Their differences stay in configuration and content.

## Create a crew

Install [uv](https://docs.astral.sh/uv/) and Python 3.12, then sync the backend environment:

```sh
cd core
uv sync
```

The generator command is `python -m invisible_crew new <name>`. Run it through the project environment from `core/`:

```sh
uv run python -m invisible_crew new neighborhood-cleanup-crew
```

This copies `starter/` to `apps/neighborhood-cleanup-crew/`, rewrites the crew name and display name, and validates the result. Crew names must use lowercase kebab-case and may contain digits.

To turn this scaffold into a monthly street-cleanup crew:

1. Update the descriptions in `app.json` and the settings in `crew.yaml`.
2. Edit `seed.yaml` with a monthly recurrence, meeting point, cleanup agenda, and volunteer rotation.
3. Replace `docs/example.md` with public cleanup instructions. Do not add private or personal data.
4. Edit the English and Indonesian messages under `templates/`.
5. Review `agents/concierge.json` so answers stay grounded in the crew documents.
6. Run the backend tests, then seed a local database.

```sh
uv run pytest
DATA_DIR=.data/neighborhood-cleanup-crew \
  uv run python -m invisible_crew seed neighborhood-cleanup-crew
```

The generator refuses to overwrite an existing crew. The generated `README.md` contains a file-by-file setup checklist.

## Run locally

### Backend

From `core/`, install dependencies, seed the example data, and start FastAPI:

```sh
uv sync
DATA_DIR=.data/study-crew uv run python -m invisible_crew seed study-crew

ORGANIZER_TOKEN=dev-only-token \
CREW_DIR=../apps/study-crew \
DATA_DIR=.data/study-crew \
uv run uvicorn invisible_crew.app:app --reload
```

The API listens on `http://localhost:8000` by default. Use a development token only for local work. Do not commit tokens, `.env` files, or app secrets.

### Frontend

The default environment file enables the mock API for both included crews:

```sh
cd web
npm install
cp .env.example .env.local
npm run dev
```

To use the live backend instead, set these values in `web/.env.local` and restart Vite:

```dotenv
VITE_CREWS='{"study-crew":"http://localhost:8000"}'
VITE_USE_MOCK=0
```

Run frontend checks with:

```sh
npm test
npm run build
npm run lint
```

## Work with Kiro

The repository records its development rules and decisions so Kiro can work within the same boundaries as a maker:

- `.kiro/steering/` defines the product, repository structure, toolchains, web conventions, and Kiro Crew SDK constraints.
- `.kiro/specs/` holds requirements-first specs. Acceptance criteria use EARS-style statements such as `WHEN ... THE ... SHALL ...`, and milestone labels separate demo-critical work from later work.
- `docs/spike.md` records time-boxed platform research. Unverified behavior stays marked as unverified rather than being guessed.
- `core/tests/` uses pytest and Hypothesis for backend examples and properties. `web/tests/property/` uses Vitest and fast-check for frontend properties.
- `.kiro/hooks/` is the place for workspace hooks that run focused checks on prompt, file, or task events. Keep hook commands narrow and do not use them to bypass the normal test commands.

Before sharing a change, run `uv run pytest` from `core/`, then run `npm test`, `npm run build`, and `npm run lint` from `web/`.
