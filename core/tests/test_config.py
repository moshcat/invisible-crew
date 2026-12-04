import json
from datetime import datetime
from pathlib import Path

import pytest

from invisible_crew.config import Settings


def test_settings_loads_environment_values(tmp_path: Path) -> None:
    settings = Settings.load(
        {
            "ORGANIZER_TOKEN": "operator-secret",
            "DEMO_NOW": "2027-01-01T09:00:00+07:00",
            "DATA_DIR": str(tmp_path / "data"),
            "CREW_DIR": str(tmp_path / "crew"),
            "CORS_ORIGINS": "http://localhost:5173, https://dashboard.example, http://localhost:5173",
        }
    )

    assert settings.organizer_token == "operator-secret"
    assert settings.demo_now == datetime.fromisoformat("2027-01-01T09:00:00+07:00")
    assert settings.data_dir == tmp_path / "data"
    assert settings.crew_dir == tmp_path / "crew"
    assert settings.cors_origins == (
        "http://localhost:5173",
        "https://dashboard.example",
    )


def test_settings_loads_crew_app_config(tmp_path: Path) -> None:
    config_dir = tmp_path / "apps" / "study-crew" / "data"
    config_dir.mkdir(parents=True)
    (config_dir / "config.json").write_text(
        json.dumps({"organizer_token": "crew-secret"}),
        encoding="utf-8",
    )

    settings = Settings.load(
        {
            "KIROCREW_HOME": str(tmp_path),
            "KIROCREW_APP_NAME": "study-crew",
            "ORGANIZER_TOKEN": "must-not-be-used-under-crew",
        }
    )

    assert settings.organizer_token == "crew-secret"
    assert settings.demo_now is None
    assert settings.data_dir == config_dir


@pytest.mark.parametrize("token", [None, "", "   "])
def test_settings_exits_when_organizer_token_is_missing_or_empty(
    token: str | None,
) -> None:
    environ = {} if token is None else {"ORGANIZER_TOKEN": token}

    with pytest.raises(SystemExit) as raised:
        Settings.load(environ)

    assert raised.value.code != 0
    assert "ORGANIZER_TOKEN" in str(raised.value)


def test_settings_exits_when_crew_app_token_is_missing(tmp_path: Path) -> None:
    data_dir = tmp_path / "apps" / "study-crew" / "data"
    data_dir.mkdir(parents=True)
    (data_dir / "config.json").write_text("{}", encoding="utf-8")

    with pytest.raises(SystemExit) as raised:
        Settings.load(
            {
                "KIROCREW_HOME": str(tmp_path),
                "KIROCREW_APP_NAME": "study-crew",
            }
        )

    assert raised.value.code != 0
    assert "ORGANIZER_TOKEN" in str(raised.value)


@pytest.mark.parametrize(
    "demo_now",
    ["", "not-a-datetime", "2027-01-01", "2027-01-01T09:00:00"],
)
def test_settings_rejects_demo_now_without_iso_offset(demo_now: str) -> None:
    with pytest.raises(SystemExit) as raised:
        Settings.load(
            {
                "ORGANIZER_TOKEN": "operator-secret",
                "DEMO_NOW": demo_now,
            }
        )

    assert raised.value.code != 0
    assert "DEMO_NOW" in str(raised.value)
    assert "ISO 8601 datetime with offset" in str(raised.value)
