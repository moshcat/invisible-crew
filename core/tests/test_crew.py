from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient

from invisible_crew.app import app
from invisible_crew.crew import CrewConfigError, CrewLoader

ROOT = Path(__file__).resolve().parents[2]
STUDY_CREW = ROOT / "apps" / "study-crew"
ELECTION_CREW = ROOT / "apps" / "campus-election-crew"


@pytest.mark.parametrize(
    ("crew_dir", "expected_name", "expected_kind"),
    [
        (STUDY_CREW, "study-crew", "series"),
        (ELECTION_CREW, "campus-election-crew", "program"),
    ],
)
def test_loader_loads_each_crew(
    crew_dir: Path, expected_name: str, expected_kind: str
) -> None:
    crew = CrewLoader().load(crew_dir)

    assert crew.name == expected_name
    assert crew.kind == expected_kind
    assert crew.root == crew_dir.resolve()


def test_get_crew_is_mounted_under_api_and_defaults_plugin_config(
    tmp_path: Path,
) -> None:
    crew_dir = _copy_crew(tmp_path)
    config = _read_yaml(crew_dir)
    del config["plugins"][1]["config"]
    _write_yaml(crew_dir, config)
    loaded = CrewLoader().load(crew_dir)
    previous = app.state.crew
    app.state.crew = loaded

    try:
        client = TestClient(app)
        response = client.get("/api/crew")
        unprefixed = client.get("/crew")
    finally:
        app.state.crew = previous

    assert response.status_code == 200
    assert response.json() == {
        "name": "study-crew",
        "displayName": "Study Crew",
        "kind": "series",
        "default_locale": "id",
        "locales": ["id", "en"],
        "roles": [
            "herald",
            "timekeeper",
            "concierge",
            "promoter",
            "archivist",
            "roster",
        ],
        "plugins": [
            {"id": "roster", "config": {"role": "mentor"}},
            {"id": "homework", "config": {}},
        ],
    }
    assert unprefixed.status_code == 404


def test_loader_reports_all_schema_failure_paths(tmp_path: Path) -> None:
    crew_dir = _copy_crew(tmp_path)
    config = _read_yaml(crew_dir)
    config["name"] = "Invalid Name"
    config["plugins"][0]["unexpected"] = True
    _write_yaml(crew_dir, config)

    error = _load_error(crew_dir)

    assert "name" in error.paths
    assert "plugins[0].unexpected" in error.paths


def test_loader_refuses_name_mismatch_with_app_manifest(tmp_path: Path) -> None:
    crew_dir = _copy_crew(tmp_path)
    manifest = _read_manifest(crew_dir)
    manifest["name"] = "another-crew"
    _write_manifest(crew_dir, manifest)

    assert "name" in _load_error(crew_dir).paths


def test_loader_refuses_name_mismatch_with_folder(tmp_path: Path) -> None:
    crew_dir = _copy_crew(tmp_path)
    config = _read_yaml(crew_dir)
    manifest = _read_manifest(crew_dir)
    config["name"] = "renamed-crew"
    manifest["name"] = "renamed-crew"
    _write_yaml(crew_dir, config)
    _write_manifest(crew_dir, manifest)

    assert "name" in _load_error(crew_dir).paths


def test_loader_refuses_display_name_mismatch(tmp_path: Path) -> None:
    crew_dir = _copy_crew(tmp_path)
    manifest = _read_manifest(crew_dir)
    manifest["displayName"] = "Different Display Name"
    _write_manifest(crew_dir, manifest)

    assert "displayName" in _load_error(crew_dir).paths


def test_loader_refuses_concierge_path_outside_crew(tmp_path: Path) -> None:
    crew_dir = _copy_crew(tmp_path)
    outside = tmp_path / "outside.md"
    outside.write_text("outside", encoding="utf-8")
    (crew_dir / "outside-link.md").symlink_to(outside)
    config = _read_yaml(crew_dir)
    config["concierge"]["docs"][0] = "outside-link.md"
    _write_yaml(crew_dir, config)

    assert "concierge.docs[0]" in _load_error(crew_dir).paths


def test_loader_refuses_missing_concierge_path(tmp_path: Path) -> None:
    crew_dir = _copy_crew(tmp_path)
    config = _read_yaml(crew_dir)
    config["concierge"]["faq"] = "docs/missing-faq.yaml"
    _write_yaml(crew_dir, config)

    assert "concierge.faq" in _load_error(crew_dir).paths


def test_loader_refuses_duplicate_plugin_ids(tmp_path: Path) -> None:
    crew_dir = _copy_crew(tmp_path)
    config = _read_yaml(crew_dir)
    config["plugins"].append({"id": "roster"})
    _write_yaml(crew_dir, config)

    error = _load_error(crew_dir)

    assert "plugins[0].id" in error.paths
    assert "plugins[2].id" in error.paths


def test_loader_refuses_default_locale_outside_locales(tmp_path: Path) -> None:
    crew_dir = _copy_crew(tmp_path)
    config = _read_yaml(crew_dir)
    config["locales"] = ["en"]
    _write_yaml(crew_dir, config)

    assert "default_locale" in _load_error(crew_dir).paths


def _copy_crew(tmp_path: Path) -> Path:
    destination = tmp_path / STUDY_CREW.name
    shutil.copytree(STUDY_CREW, destination)
    return destination


def _read_yaml(crew_dir: Path) -> dict[str, Any]:
    value = yaml.safe_load((crew_dir / "crew.yaml").read_text(encoding="utf-8"))
    assert isinstance(value, dict)
    return value


def _write_yaml(crew_dir: Path, config: dict[str, Any]) -> None:
    (crew_dir / "crew.yaml").write_text(
        yaml.safe_dump(config, sort_keys=False), encoding="utf-8"
    )


def _read_manifest(crew_dir: Path) -> dict[str, Any]:
    value = json.loads((crew_dir / "app.json").read_text(encoding="utf-8"))
    assert isinstance(value, dict)
    return value


def _write_manifest(crew_dir: Path, manifest: dict[str, Any]) -> None:
    (crew_dir / "app.json").write_text(
        json.dumps(manifest), encoding="utf-8"
    )


def _load_error(crew_dir: Path) -> CrewConfigError:
    with pytest.raises(CrewConfigError) as caught:
        CrewLoader().load(crew_dir)
    return caught.value
