from __future__ import annotations

import asyncio
import shutil
from pathlib import Path

import pytest
import yaml

import invisible_crew.seed as seed_module
from invisible_crew.models.program import Program
from invisible_crew.seed import SeedError, main, seed_crew
from invisible_crew.store import SqliteStore

_ROOT = Path(__file__).resolve().parents[2]
_TABLES = (
    "events",
    "exceptions",
    "reminders",
    "announcements",
    "roster",
    "assignments",
)
_FORBIDDEN_SEED_TEXT = (
    "study-crew",
    "campus-election-crew",
    "kelas-web-dasar",
    "pemira-2026",
)


def _snapshot(data_dir: Path) -> dict[str, list[tuple[object, ...]]]:
    store = SqliteStore.from_data_dir(data_dir)
    try:
        return {
            table: [
                tuple(row)
                for row in store.fetch_all(f"SELECT * FROM {table} ORDER BY 1, 2")
            ]
            for table in _TABLES
        }
    finally:
        store.close()


def test_seed_manifests_use_shared_schema_and_relative_sources() -> None:
    for crew_name in ("study-crew", "campus-election-crew"):
        app_root = _ROOT / "apps" / crew_name
        manifest = yaml.safe_load((app_root / "seed.yaml").read_text(encoding="utf-8"))
        assert isinstance(manifest, dict)
        assert manifest["kind"] in {"series", "program"}
        assert isinstance(manifest["slug"], str)

        sources = manifest["source_files"]
        assert isinstance(sources, list) and sources
        for source in sources:
            relative_path = source if isinstance(source, str) else source["path"]
            assert not Path(relative_path).is_absolute()
            assert (app_root / relative_path).is_file()

        if manifest["kind"] == "series":
            series = manifest["series"]
            assert isinstance(series, dict)
            assert series["slug"] == manifest["slug"]
            roster = manifest["roster"]
            assert isinstance(roster, dict)
            assert roster["role"] and roster["members"]
        else:
            fixture = manifest["fixture"]
            assert isinstance(fixture, str)
            assert not Path(fixture).is_absolute()
            assert (app_root / fixture).is_file()


def test_seed_module_contains_no_crew_fixture_names() -> None:
    module_path = Path(seed_module.__file__)
    source = module_path.read_text(encoding="utf-8")
    assert all(value not in source for value in _FORBIDDEN_SEED_TEXT)


@pytest.mark.parametrize(
    ("crew_name", "slug"),
    [("study-crew", "kelas-web-dasar"), ("campus-election-crew", "pemira-2026")],
)
def test_seed_is_idempotent(tmp_path: Path, crew_name: str, slug: str) -> None:
    data_dir = tmp_path / crew_name
    assert asyncio.run(seed_crew(crew_name, data_dir=data_dir)) == [slug]
    first = _snapshot(data_dir)
    assert asyncio.run(seed_crew(crew_name, data_dir=data_dir)) == [slug]
    assert _snapshot(data_dir) == first

    store = SqliteStore.from_data_dir(data_dir)
    try:
        event = store.fetch_one(
            "SELECT status, json FROM events WHERE slug = ?",
            (slug,),
        )
        assert event is not None
        assert event["status"] == "confirmed"
        if crew_name == "study-crew":
            assignment_count = store.fetch_one(
                "SELECT COUNT(*) AS n FROM assignments"
            )
            assert assignment_count is not None
            assert assignment_count["n"] == 6
            moved = store.fetch_one(
                "SELECT json FROM exceptions WHERE slug = ?", (slug,)
            )
            assert moved is not None
            assert "2027-02-07T09:00:00+08:00" in moved["json"]
        else:
            program = Program.model_validate_json(event["json"])
            debate = next(phase for phase in program.phases if phase.id == "ph_5")
            protected = {"s_4", "s_5", "s_7", "s_8", "s_9"}
            assert all(
                session.min_minutes
                == int((session.end - session.start).total_seconds() // 60)
                for session in debate.sessions
                if session.id in protected
            )
            rows = store.fetch_all(
                "SELECT occurrence_date, session_id, template FROM reminders "
                "ORDER BY occurrence_date, template, session_id"
            )
            assert len(rows) == 18
            day_rows = [
                row for row in rows if row["template"] == "reminder_day_before"
            ]
            session_rows = [
                row for row in rows if row["template"] == "reminder_session_start"
            ]
            assert [row["occurrence_date"] for row in day_rows] == [
                "2026-11-26",
                "2026-12-10",
                "2026-12-15",
                "2026-12-18",
            ]
            assert all(row["session_id"] is None for row in day_rows)
            assert len(session_rows) == 14
            assert all(row["session_id"] is not None for row in session_rows)
    finally:
        store.close()


def test_seed_dispatches_an_arbitrary_series_crew(tmp_path: Path) -> None:
    fixture_root = tmp_path / "fixture"
    apps_root = fixture_root / "apps"
    app_root = apps_root / "custom-series"
    shutil.copytree(_ROOT / "apps" / "study-crew", app_root)
    shutil.copytree(_ROOT / "samples" / "study", fixture_root / "samples" / "study")
    (fixture_root / "docs").mkdir()
    shutil.copy2(
        _ROOT / "docs" / "crew.schema.json",
        fixture_root / "docs" / "crew.schema.json",
    )

    for filename in ("app.json", "crew.yaml"):
        path = app_root / filename
        path.write_text(
            path.read_text(encoding="utf-8").replace("study-crew", "custom-series"),
            encoding="utf-8",
        )

    assert asyncio.run(
        seed_crew(
            "custom-series",
            apps_root=apps_root,
            data_dir=tmp_path / "data",
        )
    ) == ["kelas-web-dasar"]


def test_unknown_seed_lists_available_crews(tmp_path: Path) -> None:
    apps = tmp_path / "apps"
    (apps / "z-crew").mkdir(parents=True)
    (apps / "a-crew").mkdir()
    with pytest.raises(SeedError) as caught:
        asyncio.run(
            seed_crew(
                "missing",
                apps_root=apps,
                data_dir=tmp_path / "data",
            )
        )
    assert str(caught.value).endswith("available crews: a-crew, z-crew")


def test_seed_announcement_uses_demo_now(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configured_now = "2027-01-02T09:15:00+08:00"
    monkeypatch.setenv("DEMO_NOW", configured_now)
    data_dir = tmp_path / "demo-now"

    asyncio.run(seed_crew("study-crew", data_dir=data_dir))

    store = SqliteStore.from_data_dir(data_dir)
    try:
        announcement = store.fetch_one(
            "SELECT sent_at FROM announcements WHERE kind = 'notice'"
        )
        assert announcement is not None
        assert announcement["sent_at"] == configured_now
    finally:
        store.close()


def test_main_keeps_seed_cli(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setenv("DATA_DIR", str(tmp_path / "cli"))

    assert main(["seed", "study-crew"]) == 0

    captured = capsys.readouterr()
    assert captured.err == ""
    assert captured.out == "loaded: kelas-web-dasar\n"
