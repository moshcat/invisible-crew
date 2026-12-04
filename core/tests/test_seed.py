from __future__ import annotations

import asyncio
from pathlib import Path

import pytest

from invisible_crew.models.program import Program
from invisible_crew.seed import SeedError, seed_crew
from invisible_crew.store import SqliteStore

_TABLES = ("events", "exceptions", "reminders", "announcements", "roster", "assignments")


def _snapshot(data_dir: Path) -> dict[str, list[tuple[object, ...]]]:
    store = SqliteStore.from_data_dir(data_dir)
    try:
        return {
            table: [tuple(row) for row in store.fetch_all(f"SELECT * FROM {table} ORDER BY 1, 2")]
            for table in _TABLES
        }
    finally:
        store.close()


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
            assert store.fetch_one("SELECT COUNT(*) AS n FROM assignments")["n"] == 6
            moved = store.fetch_one("SELECT json FROM exceptions WHERE slug = ?", (slug,))
            assert moved is not None and "2027-02-07T09:00:00+08:00" in moved["json"]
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
            assert store.fetch_one("SELECT COUNT(*) AS n FROM reminders")["n"] == 28
    finally:
        store.close()


def test_unknown_seed_lists_available_crews(tmp_path: Path) -> None:
    apps = tmp_path / "apps"
    (apps / "z-crew").mkdir(parents=True)
    (apps / "a-crew").mkdir()
    with pytest.raises(SeedError) as caught:
        asyncio.run(
            seed_crew(
                "missing",
                apps_root=apps,
                samples_root=tmp_path / "samples",
                data_dir=tmp_path / "data",
            )
        )
    assert str(caught.value).endswith("available crews: a-crew, z-crew")
