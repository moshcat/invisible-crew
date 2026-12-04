---
inclusion: fileMatch
fileMatchPattern: "web/**"
---

# Web (`web/`)

One shared frontend serves every crew. Organizers and attendees use it only through the browser, so everything they do must be possible in the web app.

## No crew-specific code
- Never reference a crew by name in `web/` (no `study-crew`, `campus-election-crew`, no `if (crew === ...)`).
- The UI learns what to show from `GET /crew`, which returns the crew's `kind` and its `plugins`. The exact response shape is defined in `docs/api.md`.
- A plugin registry maps each plugin id to the React component(s) that render it. The app renders only the plugins listed in `GET /crew`. Unknown plugin ids are skipped (log a warning in dev) instead of crashing the page.
- New UI features are added as a plugin in the registry, not as special cases in pages or routes.
- Fetch `GET /crew` with TanStack React Query and read the crew's API base URL from `VITE_CREWS` (a JSON map of crew name to base URL; the crew name is the first route segment).

## Mobile first
- Design for a phone screen first. Unprefixed Tailwind classes are the mobile layout. Add `sm:`, `md:` and `lg:` only to adapt for larger screens.
- Single-column layouts by default, no horizontal scrolling, and tap targets large enough for a thumb.

## i18n
Supported locales are `id` (default) and `en`. Code, identifiers and comments stay in English.
- No hardcoded user-facing strings in components (labels, buttons, errors, empty states, confirmations). All text comes from the message catalogs `src/i18n/id.json` and `src/i18n/en.json` through a `t()` helper.
- Both catalogs must have exactly the same keys. Keep a test that fails when a key is missing from either catalog. `web/` has no test runner yet, so adding one is part of building this.
- Initial locale, in order: the user's saved choice, else the crew's `default_locale` (from `GET /crew`), else the browser language if it is supported, else `id`. Set `<html lang>` to the active locale whenever it changes.
- Format dates, times and numbers with `Intl` using the active locale (`id` → `id-ID`, `en` → `en-US`). Never format them by hand.
- A language switcher is visible on every page. Offer only the locales in the crew's `locales`.
- Send the active locale on every API request as `Accept-Language`.
- API errors arrive as machine-readable codes. Translate them through the catalogs, and show a generic translated error for unknown codes.

## Mocks
- MSW mocks run only when `VITE_USE_MOCK=1`. Start the worker conditionally before rendering, and load the mock modules with a dynamic `import()` so they stay out of production bundles when mocks are off.
- Mock handlers return the same shapes as `docs/api.md`. Don't add mock-only fields or endpoints.
- Don't edit `public/mockServiceWorker.js` by hand.

## Shared contract
- `docs/api.md` is the source of truth for endpoints and payloads. Keep TypeScript types, MSW handlers and backend Pydantic models consistent with it.
- If a feature needs an endpoint or field the contract doesn't have, update `docs/api.md` in the same change instead of inventing it in the frontend.

## UX rules that the UI must enforce
- Before any scheduling or broadcasting action, show what will be sent or scheduled and wait for an explicit yes.
- Render attendee-submitted text as plain text. Never use `dangerouslySetInnerHTML` on it.

## Not built yet
`GET /crew`, the plugin registry, the i18n catalogs and `t()` helper, the language switcher, the MSW setup and `docs/api.md` don't exist yet. Create them following the rules above when they are first needed. Suggested locations: `src/plugins/` for the registry and plugin components, `src/mocks/` for MSW handlers, `src/i18n/` for catalogs and the helper.
## Design tokens
- Colors come from the semantic tokens in `src/index.css`: `bg-page/panel/card/sunken`, `text-fg/fg-secondary/fg-muted`, `border-line/line-strong`, `ring-focus`, `bg-accent`. Status colors are `info/success/warning/danger`; use `/10` to `/60` opacity for soft fills and borders.
- Never use raw Tailwind palette colors (`gray-*`, `blue-*`, etc.) in components.
- Dark is the default; light follows the system (`prefers-color-scheme`).
- Fonts: Geist (body), Sometype Mono (display), Fragment Mono (code).
- No Kiro brand assets (logo, ghost, wordmark, AWS Diatype fonts).
