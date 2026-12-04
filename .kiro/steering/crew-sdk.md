---
inclusion: fileMatch
fileMatchPattern: ["core/**", "apps/**", "starter/**"]
---

# Kiro Crew SDK cheat sheet

Sources: [SDK / API reference](https://kiro.dev/docs/crew/apps/sdk/), [Manifest reference](https://kiro.dev/docs/crew/apps/manifest/). Only what those pages say. Anything marked `TODO(spike)` is unverified: check it against the docs or a running Gateway before relying on it.

## app.json fields we use

Required: `name` (kebab-case, `/^[a-z0-9]+(?:-[a-z0-9]+)*$/`), `version` (semver `X.Y.Z`), `displayName`, `description`. All must be non-empty strings.

Paths in `agents`, `skills`, `sops`, `ui.entry`, `ui.pages[].entryPoint` and `backend.entryPoint` must be relative and stay inside the app root. Absolute paths and `..` are rejected at install time. Unknown fields are preserved, not rejected.

### `backend`
```json
{ "backend": { "type": "asgi", "entryPoint": "...", "port": "auto", "healthCheck": "/health", "routes": "/api/apps/<name>" } }
```
| Field | Default | Notes |
|---|---|---|
| `type` | `""` | `"python"`, `"asgi"`, `"node"`, `"exec"`, or `""` (auto-detect from `entryPoint`) |
| `entryPoint` | | Script relative to app root, or a dotted Python module path launched via `python -m` |
| `port` | `"auto"` | Number or `"auto"` |
| `healthCheck` | `"/health"` | We serve this from `invisible_crew.app` |
| `routes` | | Base route path for the backend |

- The backend is reached through the Gateway reverse proxy at `/apps/{name}/api/{path}`. Proxied requests are HMAC-signed (see `verify_proxy_request`).
- `TODO(spike)`: what `entryPoint` should be for `type: "asgi"` (module path, `module:app`, or a script), and how the Gateway starts it (uvicorn? which Python env?).
- `TODO(spike)`: `core/` lives outside `apps/<crew>/`, and `entryPoint` can't use `..`. Decide how a crew ships `invisible_crew` (installed package referenced by dotted module, `setup.onInstall`, or a copy inside the app root).

### `agents`
- `string[]` of paths to agent JSON files, relative to the app root (e.g. `"agents/concierge.json"`).
- `TODO(spike)`: the agent JSON format isn't on these pages.

### `crons`
```json
{ "crons": [{ "name": "weekly-reminder", "cron_expr": "0 9 * * 1", "message": "...", "agent": "my-agent", "enabled": false }] }
```
| Field | Notes |
|---|---|
| `name` | Job identifier |
| `every` | Interval in seconds. Mutually exclusive with `cron_expr` |
| `cron_expr` | Cron expression. Mutually exclusive with `every`. One of the two is required |
| `message` | Prompt sent to the agent on each run |
| `agent` | Optional. Default agent if omitted |
| `enabled` | JSON boolean, default `true`. `false` registers the cron paused (visible, resumable) |

- Crons send a prompt to an agent. Our reminders and schedule math are deterministic Python (see `tech.md`).
- `TODO(spike)`: whether a cron can call our backend directly instead of an agent, and which timezone `cron_expr` uses.

### `setup.onInstall`
- Shell command run after install. Default `""`. Timeout 300 s.
- Crew runs it with `set -euo pipefail`, so unset variables and pipe failures exit immediately.
- Related hooks: `onUpdate` (300 s), `onUninstall` (120 s, gets `KEEP_DATA=1|0`; skip deleting user data when `1`), `onEnable` / `onDisable` (default 30 s, set with `onEnableTimeout` / `onDisableTimeout`). A failed `onEnable` rolls back the enable.
- `TODO(spike)`: our `onInstall` command (e.g. `uv sync` for the backend), and whether `uv` is on `PATH` there (`dependencies.commands` can require it).

### `permissions`
- `permissions.api` (allowed API path prefixes) is the only permission enforced today. List every Gateway path the app calls.
- `events`, `mcpTools`, `storage`, `cron`, `memory` (`""`, `"app-scoped"`, `"shared"`), `network` and `jobs` are declared but not enforced. Our safety rules still live in our code.

## CrewClient (`kirocrew_client`)

- Python package from the KiroCrew repo at `packages/kirocrew-client-py`. The docs install it with `git clone` + `python -m pip install -e <path>`. We use uv, never pip. `TODO(spike)`: confirm the uv form (`uv add --editable <path>` or a git dependency with `subdirectory=`).
- Async client on aiohttp, used as an async context manager:
  ```python
  from kirocrew_client import CrewClient

  async with CrewClient(app_name="study-crew") as mc:
      task_id = await mc.dispatch_agent_async("my-agent", "...")
      result = await mc.get_task_result(task_id)
  ```
- Constructor: `base_url` (default `http://localhost:{KIROCREW_PORT or 5476}`), `token`, `app_name`, `timeout=30`, `max_retries=3`, `retry_base_delay=1.0`, `message_length_limit=40000`, `on_auth_expired=None`.
- With `app_name` set and no token, it reads `~/.kiro/crew/apps/{name}/.app_secret` and exchanges it at `POST /api/apps/{name}/token`. Never commit `*.app_secret`.
- Errors are `CrewError` with `code`, `message`, `status`, `body`. `RATE_LIMITED`, `SERVER_ERROR` and `NETWORK_ERROR` are retried. `AUTH_REQUIRED`, `AUTH_EXPIRED`, `VALIDATION_ERROR`, `NOT_FOUND` and `WS_DISCONNECTED` are not.
- `TODO(spike)`: the Gateway paths each method calls, to add to `permissions.api`. The docs don't map methods to paths.

| Method | Docs say | Unknown |
|---|---|---|
| `dispatch_agent(agent, prompt)` | Run agent synchronously | `TODO(spike)`: return type, timeout behavior |
| `dispatch_agent_async(agent, prompt)` | Run in background, returns a task id | |
| `get_task_result(id)` | Poll task status | `TODO(spike)`: result shape, status values |
| `add_cron(name, **opts)` | Create a scheduled job | `TODO(spike)`: opts (presumably the manifest cron fields), return value |
| `update_cron(id, **opts)` | Update a cron job | `TODO(spike)`: where `id` comes from (`list_crons()`?) |
| `list_crons()`, `remove_cron(id)`, `pause_cron(id)`, `resume_cron(id)` | List, delete, pause, resume | |
| `add_lesson(rule, cat, scope="")` | Save a learned rule | `TODO(spike)`: valid `cat` and `scope` values |
| `list_lessons()`, `remove_lesson(query)` | List, remove matching | |
| `memory_search(q, top_k=8)` | Semantic memory search | `TODO(spike)`: result shape, what it indexes |
| `send_notification(text, **opts)` | Send via Slack or dashboard | `TODO(spike)`: opts (channel, target) |
| `list_notifications()`, `ack_notifications()` | List, acknowledge all | |
| `get_app_data_dir()` | Returns a `Path` to the app-scoped data directory | |
| `get_app_config()`, `set_app_config(cfg)` | Read / write app config via REST | |

### Approvals
| Method | Docs say |
|---|---|
| `approve_action(slot, task)` | Approve a pending tool action |
| `reject_action(slot, task)` | Reject a pending tool action |
| `resolve_approval(id, ok)` | Resolve an approval by ID |
| `get_approval_mode()` / `set_approval_mode(mode)` | Mode is `"auto"` or `"interactive"` |

These approve agent tool actions. Our agents have no tools, so they don't replace our own gates (promoter video approval, confirm before scheduling or broadcasting). `TODO(spike)`: whether an app can create its own approval request.

### `verify_proxy_request`
- `verify_proxy_request(request, app_name, ...)` checks the Gateway HMAC on an aiohttp, Django or FastAPI request. `verify_proxy_request_raw(header, ...)` works from a raw header string.
- Signature: `HMAC-SHA256(timestamp:method:/api/path[?query]:sha256(body))`, keyed with the app secret. Timestamp must be within ±60 s. Constant-time comparison.
- Verify every proxied request except `/health`. `TODO(spike)`: remaining parameters, return value or exception on failure, and whether it can be used as a FastAPI dependency without consuming the body.

## Not for our backend
- `@kirocrew/app-sdk` hooks (`useAppApi`, ...) are for dashboard UI pages. Our `web/` app is separate.
- `ctx.scrub.outbound` and `ctx.audit.record` exist only in `backend.hooks.*` running inside the Gateway. A standalone backend using `kirocrew-client` doesn't get them.
