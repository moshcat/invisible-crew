---
inclusion: always
---

# Project Structure

Monorepo with no root-level build tooling. Each part has its own toolchain, so run commands from inside `core/` or `web/`.

```
apps/                 One folder per crew (e.g. study-crew/, campus-election-crew/)
  <crew>/app.json     Crew manifest: name (kebab-case, = folder name), version, displayName, description
  <crew>/crew.yaml    (planned) Operator-editable crew config
  <crew>/agents/*.json (planned) Agent definitions
  <crew>/templates/   (planned) Message/document templates
    id/, en/          (planned) One folder per locale. Missing templates fall back to default_locale
  <crew>/plugins/     (planned) Crew-specific extensions
core/                 Shared Python backend (package name: invisible-crew)
  src/invisible_crew/ Source, src-layout. app.py holds the FastAPI `app`
  tests/              pytest tests, named test_<feature>.py
  pyproject.toml, uv.lock
web/                  Shared React + Vite frontend
  src/main.tsx        Entry point (StrictMode, mounts <App/>)
  src/App.tsx         Root component
  src/AppShell.tsx    Crew registry, QueryClient, routes (testable without a router)
  src/index.css       Tailwind import
  src/i18n/           id.json, en.json message catalogs and the t() helper
  src/lib/            Non-UI code, one subfolder per area:
    api/              apiClient, contractApi (endpoint wrappers), contractTypes, queryClient
    crew/             Crew registry (VITE_CREWS), crew context, useCrewConfig
    auth/             Organizer token store and auth-error handling
    hooks/            React Query hooks (useToday, useAnnouncements, useSeries, ...)
    validation/       Pure form and upload validators
    model/            Pure domain logic (announcement merge, ask classifier, check-in storage)
  src/components/     Shared UI (ErrorState, LoadingState, ConfirmStep, PageLayout, LanguageSwitcher)
  src/pages/          Route pages; PublicEventPage/ and OrganizerDashboard/ hold their sections and panels
  src/plugins/        Plugin registry and plugin panels (roster, phases, handover, promos)
  src/mocks/          MSW handlers and seed data (loaded only when VITE_USE_MOCK=1)
  tests/              Vitest tests, never inside src/. Subfolders mirror src/:
    unit/             Single function or component
    property/         fast-check property tests, named property<N>.<topic>.test.ts(x)
    integration/      Pages, panels or AppShell against MSW; mock handler and build checks
    support/          setup.ts, MSW test server, render harnesses
  public/             Static assets and MSW worker (don't edit mockServiceWorker.js by hand)
starter/              Template to copy when creating a new crew
samples/              Public sample documents (rundowns, rules, syllabi) for demos and tests
docs/                 Documentation. kiro-log.md is a running log of Kiro work. Images go in docs/img/
  api.md              (planned) Shared HTTP API contract between core/ and web/
  crew.schema.json    (planned) JSON Schema for crew.yaml. Must include default_locale and locales
```

Items marked (planned) don't exist yet. Create them in these locations when needed.

## Shared contract
`docs/api.md` and `docs/crew.schema.json` are the contract between `core/`, `web/` and the crews. When an endpoint or a crew config field changes, update the contract in the same change. Keep the MSW mocks in `web/` and the Pydantic models in `core/` consistent with it.

## Conventions
- **Shared vs. crew-specific**: put reusable logic in `core/` and `web/`. Keep crew-specific data and config in `apps/<crew>/`. Don't hardcode crew names in core code.
- **New crew**: copy `starter/` to `apps/<crew-name>/` and add an `app.json` following the existing manifest shape.
- **Python imports**: absolute imports from the package (`from invisible_crew.app import app`).
- **API tests**: use `fastapi.testclient.TestClient(app)`. Use hypothesis for parsing and scheduling logic where properties apply.
- **Frontend imports**: include the `.tsx` extension in relative imports (`import App from './App.tsx'`), since `allowImportingTsExtensions` is enabled.
- **Generated media** goes in `renders/` (gitignored). Don't commit it.
- Commit messages follow Conventional Commits (`chore: ...`, `feat: ...`, `fix: ...`).
