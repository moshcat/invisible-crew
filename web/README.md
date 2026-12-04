# Invisible Crew web app

React + Vite + TypeScript single-page app for the Invisible Crew backends. Every route starts with the crew name (`/:crew/...`), and each crew name maps to its own API base URL through `VITE_CREWS`.

## Local development

```sh
cd web
npm install
cp .env.example .env.local   # then edit the values
npm run dev
```

### Environment variables

| Variable | Meaning |
| --- | --- |
| `VITE_CREWS` | One-line JSON object mapping each crew name to its absolute `http(s)` API base URL, e.g. `'{"study-crew":"http://localhost:8000","campus-election-crew":"http://localhost:8001"}'` |
| `VITE_USE_MOCK` | `1` starts the MSW mock API before rendering. Any other value, or unset, uses the real backends and leaves the mock code out of the build. |

Put local values in `.env.local`. It is gitignored and must never be committed.

### Demo without a backend

Set `VITE_USE_MOCK=1` in `.env.local` and run `npm run dev`. The mock API serves both sample crews (`study-crew`, `campus-election-crew`). For organizer pages, open `/:crew/o/:slug?t=demo-organizer-token` (the demo organizer token is `demo-organizer-token`). The app stores the token in `sessionStorage` and removes `t` from the URL.

### Tests and lint

```sh
npm test       # vitest --run
npm run lint   # oxlint
```

## Deploying to Cloudflare Pages

Create a Pages project connected to this repository with these build settings:

| Setting | Value |
| --- | --- |
| Root directory | `web` |
| Build command | `npm run build` |
| Build output directory | `dist` |

Environment variables (Settings → Environment variables):

| Variable | Value |
| --- | --- |
| `VITE_CREWS` | JSON map of crew name to the deployed backend base URL |
| `VITE_USE_MOCK` | Leave unset for a real deployment. Set to `1` only for a mock-only demo site. |

Notes:

- `public/_redirects` contains `/* /index.html 200`. Vite copies it to `dist`, so Cloudflare Pages serves the app on deep links such as `/:crew/e/:slug`.
- When `VITE_USE_MOCK` is not `1`, the build excludes the mock layer and a Vite plugin removes `mockServiceWorker.js` from `dist`. That plugin deletes only that one file.
- `VITE_*` values are embedded in the public bundle. Do not put tokens or other secrets in them. Organizer tokens arrive at runtime through the organizer link (`?t=...`), never at build time.
