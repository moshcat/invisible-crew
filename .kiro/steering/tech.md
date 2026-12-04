---
inclusion: always
---

# Tech Stack

## Backend (`core/`)
- Python 3.13 (`.python-version`), `requires-python >=3.11`
- Package/env manager: **uv** (build backend `uv_build`, lockfile `uv.lock`). Don't use pip or poetry.
- FastAPI + Uvicorn, Pydantic v2 for models
- Jinja2 (templating), PyYAML (config/docs), icalendar (.ics generation)
- Dev: pytest, hypothesis (property-based tests), httpx (needed by FastAPI `TestClient`)
- Package is typed (`py.typed`). Use full type hints on all functions, including return types (e.g. `-> dict[str, str]`, `-> None` on tests).

### Kiro Crew integration
- `core/` runs as a Kiro Crew App backend. A crew's `app.json` declares backend type `asgi` with `healthCheck` `/health` (served by `invisible_crew.app`). The current `apps/*/app.json` files don't include this backend section yet.
- `kirocrew-client` comes from source, not PyPI: `packages/kirocrew-client-py` in github.com/kirodotdev/KiroCrew. It isn't in `pyproject.toml` yet. Add it as a uv git dependency (`uv add "kirocrew-client @ git+https://github.com/kirodotdev/KiroCrew#subdirectory=packages/kirocrew-client-py"`). Never `pip install kirocrew-client`.

### Deterministic first
- Reminders, schedule math and validation are plain Python. Don't route them through an agent.
- Agents only do four things: read documents, parse free text, answer from documents, and write scripts.
- Agents have no tools. They return JSON, and the backend validates it (Pydantic models) before using it. Treat invalid or extra output as an error, not something to repair by guessing.
- Kiro Crew enforces only `permissions.api`. All other safety (confirmation, approval gates, refusing to invent answers, treating attendee text as data) must be implemented and tested in our code.

### Locales (`id`, `en`)
- Every API request carries the user's locale in `Accept-Language`. The backend uses it to pick templates and the agent reply language. Fall back to the crew's `default_locale` when the header is missing or unsupported.
- API errors return machine-readable codes, not prose. The UI translates them.
- Message templates are per locale: `apps/<crew>/templates/{id,en}/`. A template missing in the requested locale falls back to the crew's `default_locale`.
- Agents reply in the language of the user's message. If that's unclear, they use the crew's `default_locale`. Quoted sources (rule articles, document names) are not translated.

## Frontend (`web/`)
- React 19 + TypeScript (~7.0), Vite 8, npm (`package-lock.json`)
- Tailwind CSS v4 through `@tailwindcss/vite`. Import it with `@import "tailwindcss";`. There is no `tailwind.config.js`.
- TanStack React Query for server state, React Router v7 (`react-router-dom`)
- MSW (Mock Service Worker) for API mocking. The worker lives in `public/mockServiceWorker.js`.
- Linting: **oxlint** (not ESLint). Rules: `react/rules-of-hooks` error, `react/only-export-components` warn.
- TS is strict about unused code (`noUnusedLocals`, `noUnusedParameters`), uses `verbatimModuleSyntax` (use `import type` for type-only imports) and `erasableSyntaxOnly` (no enums, namespaces or parameter properties).
- Code style: 2-space indent, single quotes, no semicolons, trailing commas, function components with default export for pages/components.

## Environment
- `web/.env.example`: `VITE_CREWS` (JSON map of crew name to absolute API base URL, e.g. `{"study-crew":"http://localhost:8000"}`; the crew name prefixes every route), `VITE_USE_MOCK=1` (enable MSW mocks). Copy it to `.env.local`.
- Never commit `.env`, `.env.local`, `*.app_secret` or `.kiro/settings/mcp.json` (all gitignored).

## Common Commands

Backend (run from `core/`):
```sh
uv sync                                  # install deps incl. dev group
uv run pytest                            # run tests
uv run uvicorn invisible_crew.app:app --reload   # dev server
uv add <pkg>        /  uv add --dev <pkg>       # add dependency
```

Frontend (run from `web/`):
```sh
npm install
npm run dev        # Vite dev server
npm run build      # tsc -b && vite build (type-check + bundle)
npm run lint       # oxlint
npm run preview    # serve production build
```

Run `uv run pytest` (backend) and `npm run build && npm run lint` (frontend) to validate changes.
