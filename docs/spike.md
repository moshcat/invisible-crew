# Spike: Kiro Crew platform findings

Requirement 1 of `.kiro/specs/core`. Time-box: 1 hour. Every item states the question, the method, the observed result and the date. Items not confirmed inside the time-box are marked `unverified` with the reason. No value here is guessed.

Environment for every item below:
- Kiro Crew `kirocrew 0.14.1` (`kirocrew --version`), installed at `~/.kiro/crew-venv`, gateway interpreter Python 3.12.13.
- Evidence sources: [Manifest reference](https://kiro.dev/docs/crew/apps/manifest/), [SDK reference](https://kiro.dev/docs/crew/apps/sdk/), the installed gateway source under `~/.kiro/crew-venv/lib/python3.12/site-packages/kiro_crew/`, and the installed apps under `~/.kiro/crew/apps/`.
- "Source-observed" means read in the gateway code, not exercised against a running install of our app. No invisible-crew app was installed into Crew during this spike.

This file covers task 1.1 (platform). Task 1.2 (agent and client findings) appends its own sections.

---

## P1. How `core/` ships inside an app

- **Date:** 2026-12-04
- **Question:** `backend.entryPoint` must stay inside the app root (no `..`). How does an app under `apps/<crew>/` run `invisible_crew`, and what are the exact `type`, `entryPoint` and `setup.onInstall` values?
- **Method:** Read the manifest docs, then the backend launcher `kiro_crew/apps/backend.py` (`_start_app_backend_body`, the ASGI branch), `kiro_crew/apps/manifest.py` (`is_module_style_entry_point`, `file_entry_point_refusal`), `kiro_crew/apps/interpreter.py` (`resolve_app_python`), `kiro_crew/apps/backend_runtime/provisioning.py` and `kiro_crew/apps/execution.py` (`app_execution_denied`). Listed the `backend` blocks of all 14 installed apps.

### Observed result (source-observed)

1. **Dotted-module `entryPoint` is for built-ins only.** A module-style entry (no `/`, no script suffix, contains a dot, no file of that name) is run with `runpy` from the gateway's own `kiro_crew` package root, and `requirements.txt` is never provisioned for it. Every installed app that uses this form names a `kiro_crew.apps.builtins.*` module (e.g. `file-explorer`, `workflows`). So `entryPoint: "invisible_crew.app"` is not an option for a third-party app.
2. **`type: "asgi"` needs a file entry inside the app root.** The launcher takes the entry's path relative to the app root, turns it into a module path and runs:
   `<python> -I -m uvicorn <module>:app --host 127.0.0.1 --port <PORT> --log-level warning`
   with `cwd` = app root. Exception: when the path starts with `src/` and has more than two parts, `cwd` = `<root>/src` and the `src.` prefix is dropped. The attribute name is fixed to `app`.
3. **Interpreter.** If the gateway provisioned `requirements.txt`, the gateway's interpreter (Python 3.12.13) runs the backend with the deps on `PYTHONPATH`. Otherwise `<root>/.venv/bin/python3` is used only when a probe shows the same Python version, implementation and platform as the gateway, else the gateway interpreter. A uv-created `.venv` on Python 3.13 (our `.python-version`) would fail that probe.
4. **Dependencies.** On each backend start with a file entry, the gateway runs `python -m pip install --target <root>/data/.kirocrew-deps -r requirements.txt` (`cwd` = app root, gateway interpreter). There is no uv step. The gateway venv does not contain `uvicorn` or `fastapi`, so both must come from the app's `requirements.txt`.
5. **Env.** The backend receives `PORT`, `KIROCREW_APP_NAME`, `KIROCREW_HOME`, `KIROCREW_PROXY_SECRET` and a short allowlist (`HOME`, `USER`, `PATH`, `LANG`, ...). All other variables are stripped (`minimal_env`). See P4.
6. **Admission.** A non-built-in backend spawns only when the app is in `agent.apps_trusted` or `agent.apps_allow_third_party` is `true` in Crew config. Otherwise the gateway logs "Refusing to spawn third-party app ... backend".

### Values to use

| Field | Value | Status |
|---|---|---|
| `backend.type` | `"asgi"` | Source-observed |
| `backend.entryPoint` | `"backend/server.py"`, a file in `apps/<crew>/` whose module-level `app` is `invisible_crew.app.app` (launched as `backend.server:app`) | Shape source-observed. The shim file does not exist yet |
| `setup.onInstall` | `""` (dependencies come from `requirements.txt`, which the gateway provisions on each start) | Source-observed |
| `requirements.txt` line for Core | `unverified` | See below |

**Unverified: how `invisible_crew` itself gets into `requirements.txt`.** Reason: Core lives in `core/`, outside the app root, so a relative `-e ../../core` is refused by containment. Remaining forms are a VCS requirement (`invisible-crew @ git+...#subdirectory=core`) or a vendored copy inside the app root. Neither was installed through Crew inside the time-box. Also not confirmed: whether a registry or git install copies only the app subdirectory, and whether the pip sandbox (`mode="standard"`) has network access for a VCS requirement. Do not edit the `backend` section of `apps/*/app.json` until this is run end-to-end.

Local development is unaffected: `uv run uvicorn invisible_crew.app:app` from `core/`.

---

## P2. Can a Crew cron call the backend, and which timezone does `cron_expr` use?

- **Date:** 2026-12-04
- **Question:** Does an app cron only send a prompt to an agent, or can it reach Core directly? What timezone is `cron_expr` evaluated in?
- **Method:** Read the docs, then `kiro_crew/apps/manifest_sections.py` (`CronEntry`), `kiro_crew/apps/bridges_crons.py`, `kiro_crew/cron_service/schedule.py` (`resolve_timezone_name`, `default_timezone_name`, `_job_tz`). Read `timezone` in `~/.kiro/crew/config.json`.

### Observed result (source-observed)

- **The public docs list only `message` and `agent`**, which prompt an agent.
- **The manifest parser accepts more fields that the docs omit.** `CronEntry` has `command` (shell command, "bypasses LLM") and `script` (`file.py:func`, "bypasses LLM"), plus `timezone`, `skip_dates`, `timeout`, `timeout_secs`, `strict_schedule`, `env`, `agent_sequence`, `silent` and `folder`. `bridges_crons.py` forwards `command`, `script` and `timezone` to the cron service. A `command` is vetted (`_vet_shell_command`, platform refusal) and a `script` body is scanned before registration. So a cron could in principle call Core (e.g. a `script` that POSTs to the backend). Not run.
- **Timezone resolution:** the job's own `timezone` (IANA name), else the gateway config `timezone`, else `local` (the host's zone, following it if the machine moves). It falls back to UTC when the host zone was never detected or the name fails to load. This machine has `"timezone": "local"`.
- **Start jitter:** unless `strict_schedule: true`, the scheduler adds a random start delay (up to 59 minutes on a daily job).

### Decision

The Scheduler runs **in-process in Core**. This does not rest on "crons can only prompt an agent", which turned out to be false in source. The reasons:
- `command`/`script` crons are undocumented, were not exercised, and pass through vetting rules this spike did not test.
- Reminder times are deterministic schedule math that Core owns and tests (`tech.md`: reminders are plain Python, not agents).
- Default jitter of up to 59 minutes and a host-dependent default zone don't fit announcement times shown to attendees. Core evaluates times in the crew's own configured zone.

Revisit only if Core must fire while its process is down.

---

## P3. How public web traffic reaches Core

- **Date:** 2026-12-04
- **Question:** Does the organizer/attendee web app reach Core through the Gateway proxy at `/apps/{name}/api/{path}`, and does that need Crew authentication? Or through a tunnel to the backend port?
- **Method:** Read the docs, then `kiro_crew/apps/routes_proxy.py` (`handle_app_api_proxy`, strip lists), `kiro_crew/dashboard/token_auth_paths.py` (auth bypass rules) and the ASGI launch command in `kiro_crew/apps/backend.py`.

### Observed result (source-observed)

- **The proxy requires Crew authentication.** `token_auth_paths.py` exempts only `/apps/{name}/ui/...` (static bundles). Its comment says `/apps/{name}/api/...` "is the gateway-authenticated reverse proxy to the app backend ... and continues to require a valid token". Accepted credentials are a dashboard session cookie, a `?token=` link, an app token or internal auth. Attendees and organizers have none of these, and must not install anything (`product.md`).
- **What the proxy does to a request:** it strips `Cookie`, `Authorization`, the Crew internal headers and any `token` query parameter, then adds the `X-KiroCrew-Proxy*` HMAC headers. A custom `X-Organizer-Token` header is not on the strip list, so it passes through. Proxy timeout is 30 s total, with a 60 s idle limit on streams.
- **The backend binds `127.0.0.1` on an auto-assigned port** (`--host 127.0.0.1 --port <PORT>`). It is not reachable from other machines without something in front of it.
- **Tunnel:** no tunnel feature for app backends was found in the gateway package (searched for `tunnel`, `cloudflared`, `ngrok`).

### Result

- Gateway proxy for public users: **not usable without Crew auth** (source-observed).
- Tunnel to the backend port: `unverified`. Reason: no tunnel was set up or tested inside the time-box, and the port is auto-assigned unless `backend.port` is fixed. Which tunnel, the fixed port, and how `web/` learns the public URL (`VITE_API_URL`) are still open.
- Consequence for Core: a request may arrive without the proxy HMAC (direct or tunnelled), so `ProxySignatureGuard` must never require a signature (already in task 2.3).

---

## P4. Organizer-token source

- **Date:** 2026-12-04
- **Question:** Does Core read the organizer token from env `ORGANIZER_TOKEN` or from Crew app config?
- **Method:** Read `minimal_env` and `_SAFE_ENV_KEYS` in `kiro_crew/apps/registry_pipeline/subprocess_env.py`, the env build in `kiro_crew/apps/backend.py`, and `handle_app_config` in `kiro_crew/apps/routes_listing.py`.

### Observed result (source-observed)

- A Crew-spawned backend gets only allowlisted variables plus Crew's own. An `ORGANIZER_TOKEN` exported in the operator's shell or the gateway's environment **does not reach the backend**. There is no manifest field that forwards arbitrary env. The only forwarding hook admits `KIROCREW_*` names declared by built-in host grants.
- App config is a JSON file at `$KIROCREW_HOME/apps/<name>/data/config.json`, read and written through `GET/PUT /api/apps/{name}/config` (dashboard-authenticated). `setup.configSchema` declares its shape. The file is stored in plain text, and agents can read the app data folder (the manifest docs describe `agentReadOnlyDirs` as blocking writes only).

### Decision

- **Under Crew: Crew app config**, key `organizer_token` in `data/config.json`, set by the operator from the dashboard. Reason: env is stripped from Crew-spawned backends, so `ORGANIZER_TOKEN` would always be empty there and Core would refuse to start (Req 3.16).
- **Outside Crew** (`uv run uvicorn ...` for development and tests): env `ORGANIZER_TOKEN`.
- Both sources follow the same rule: missing or empty means exit non-zero, never a default.
- `unverified`: whether Core should read the file directly (`KIROCREW_HOME` is in the backend env) or call `CrewClient.get_app_config()`. Reason: `CrewClient` paths and auth are task 1.2.
- Risk to note: because agents can read `data/`, the token is readable by agents running on this gateway. Our agents have no tools, which limits this, but it is not a secret store.
