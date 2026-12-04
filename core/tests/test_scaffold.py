from __future__ import annotations

import json
import shutil
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import pytest
import yaml

import invisible_crew.seed as seed_module
from invisible_crew.__main__ import main
from invisible_crew.crew import CrewLoader
from invisible_crew.scaffold import ScaffoldError, create_crew
from invisible_crew.seed import seed_crew
from invisible_crew.store import SqliteStore

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.parametrize(
    "name",
    [
        "",
        "Demo-Crew",
        "demo crew",
        "-demo-crew",
        "demo-crew-",
        "demo_crew",
        "../demo-crew",
        "a" * 65,
    ],
)
def test_create_crew_refuses_invalid_names(tmp_path: Path, name: str) -> None:
    with pytest.raises(ScaffoldError, match="kebab-case"):
        create_crew(name, repository_root=tmp_path)

    assert list(tmp_path.iterdir()) == []


def test_create_crew_refuses_to_overwrite_existing_directory(tmp_path: Path) -> None:
    repository_root = _copy_repository_layout(tmp_path)
    destination = repository_root / "apps" / "demo-crew"
    destination.mkdir()
    marker = destination / "keep.txt"
    marker.write_text("unchanged", encoding="utf-8")

    with pytest.raises(ScaffoldError, match="already exists"):
        create_crew("demo-crew", repository_root=repository_root)

    assert marker.read_text(encoding="utf-8") == "unchanged"
    assert sorted(path.name for path in destination.iterdir()) == ["keep.txt"]


def test_create_crew_cleans_up_when_generated_config_is_invalid(
    tmp_path: Path,
) -> None:
    repository_root = _copy_repository_layout(tmp_path)
    config_path = repository_root / "starter" / "crew.yaml"
    config = _read_yaml(config_path)
    del config["timeline"]
    config_path.write_text(
        yaml.safe_dump(config, sort_keys=False),
        encoding="utf-8",
    )

    with pytest.raises(ScaffoldError, match="timeline"):
        create_crew("demo-crew", repository_root=repository_root)

    apps_root = repository_root / "apps"
    assert not (apps_root / "demo-crew").exists()
    assert list(apps_root.iterdir()) == []


def test_new_then_generic_seed_succeeds_in_copied_repository(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    repository_root = _copy_repository_layout(tmp_path)
    (repository_root / "core").mkdir()
    monkeypatch.chdir(repository_root / "core")
    crew_name = "demo-crew"

    assert main(["new", crew_name]) == 0

    destination = repository_root / "apps" / crew_name
    manifest = _read_json(destination / "app.json")
    config = _read_yaml(destination / "crew.yaml")
    assert manifest["name"] == config["name"] == crew_name
    assert manifest["displayName"] == config["displayName"] == "Demo Crew"
    assert "# Roles enable only the features" in (
        destination / "crew.yaml"
    ).read_text(encoding="utf-8")
    assert CrewLoader(
        schema_path=repository_root / "docs" / "crew.schema.json"
    ).load(destination).name == crew_name

    original_seed_crew = seed_crew

    async def seed_from_copied_repository(
        selected_crew: str,
        *,
        data_dir: Path | None = None,
    ) -> list[str]:
        return await original_seed_crew(
            selected_crew,
            apps_root=repository_root / "apps",
            data_dir=data_dir,
        )

    data_dir = tmp_path / "data"
    monkeypatch.setenv("DATA_DIR", str(data_dir))
    monkeypatch.setattr(seed_module, "seed_crew", seed_from_copied_repository)

    assert main(["seed", crew_name]) == 0
    assert capsys.readouterr().out.splitlines() == [
        "created: apps/demo-crew",
        "loaded: weekly-book-club",
    ]

    store = SqliteStore.from_data_dir(data_dir)
    try:
        event = store.fetch_one(
            "SELECT kind, status FROM events WHERE slug = ?",
            ("weekly-book-club",),
        )
        assert event is not None
        assert dict(event) == {"kind": "series", "status": "confirmed"}
    finally:
        store.close()


def test_seed_subcommand_delegates_to_seed_cli(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    received: list[str] = []

    def fake_seed_main(argv: Sequence[str] | None = None) -> int:
        received.extend([] if argv is None else argv)
        return 7

    monkeypatch.setattr("invisible_crew.__main__.seed_main", fake_seed_main)

    assert main(["seed", "any-crew"]) == 7
    assert received == ["seed", "any-crew"]


def _copy_repository_layout(tmp_path: Path) -> Path:
    repository_root = tmp_path / "copied-repository"
    (repository_root / "apps").mkdir(parents=True)
    (repository_root / "docs").mkdir()
    shutil.copytree(ROOT / "starter", repository_root / "starter")
    shutil.copy2(
        ROOT / "docs" / "crew.schema.json",
        repository_root / "docs" / "crew.schema.json",
    )
    return repository_root


def _read_json(path: Path) -> dict[str, Any]:
    value = json.loads(path.read_text(encoding="utf-8"))
    assert isinstance(value, dict)
    return value


def _read_yaml(path: Path) -> dict[str, Any]:
    value = yaml.safe_load(path.read_text(encoding="utf-8"))
    assert isinstance(value, dict)
    return value
