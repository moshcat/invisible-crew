from __future__ import annotations

import json
import os
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import NoReturn


@dataclass(frozen=True, slots=True)
class Settings:
    organizer_token: str
    demo_now: datetime | None
    data_dir: Path | None
    crew_dir: Path | None
    cors_origins: tuple[str, ...] = ()

    @classmethod
    def load(cls, environ: Mapping[str, str] | None = None) -> Settings:
        env = os.environ if environ is None else environ
        organizer_token = _load_organizer_token(env)
        if organizer_token is None or not organizer_token.strip():
            _setting_error("ORGANIZER_TOKEN")

        return cls(
            organizer_token=organizer_token,
            demo_now=_demo_now(env.get("DEMO_NOW")),
            data_dir=_data_dir(env),
            crew_dir=_optional_path(env.get("CREW_DIR")),
            cors_origins=_cors_origins(env.get("CORS_ORIGINS")),
        )


def _load_organizer_token(environ: Mapping[str, str]) -> str | None:
    crew_home = _optional_text(environ.get("KIROCREW_HOME"))
    app_name = _optional_text(environ.get("KIROCREW_APP_NAME"))
    if crew_home is None or app_name is None:
        return environ.get("ORGANIZER_TOKEN")

    config_path = Path(crew_home) / "apps" / app_name / "data" / "config.json"
    try:
        config = json.loads(config_path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except (OSError, json.JSONDecodeError) as exc:
        _setting_error("organizer_token", f"cannot read {config_path}", exc)

    if not isinstance(config, dict):
        _setting_error("organizer_token", f"invalid object in {config_path}")
    value = config.get("organizer_token")
    return value if isinstance(value, str) else None


def _demo_now(value: str | None) -> datetime | None:
    if value is None:
        return None

    try:
        parsed = datetime.fromisoformat(value.strip())
    except ValueError as exc:
        _setting_error("DEMO_NOW", "expected an ISO 8601 datetime with offset", exc)

    if parsed.tzinfo is None or parsed.utcoffset() is None:
        _setting_error("DEMO_NOW", "expected an ISO 8601 datetime with offset")
    return parsed


def _data_dir(environ: Mapping[str, str]) -> Path | None:
    configured = _optional_path(environ.get("DATA_DIR"))
    if configured is not None:
        return configured

    crew_home = _optional_text(environ.get("KIROCREW_HOME"))
    app_name = _optional_text(environ.get("KIROCREW_APP_NAME"))
    if crew_home is None or app_name is None:
        return None
    return Path(crew_home) / "apps" / app_name / "data"


def _cors_origins(value: str | None) -> tuple[str, ...]:
    if value is None:
        return ()
    return tuple(dict.fromkeys(origin.strip() for origin in value.split(",") if origin.strip()))


def _optional_path(value: str | None) -> Path | None:
    text = _optional_text(value)
    return Path(text) if text is not None else None


def _optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


def _setting_error(
    setting: str,
    reason: str = "missing or empty",
    cause: BaseException | None = None,
) -> NoReturn:
    error = SystemExit(f"{setting}: {reason}")
    if cause is None:
        raise error
    raise error from cause
