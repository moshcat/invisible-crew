from __future__ import annotations

import asyncio
import os
import sys
from collections.abc import Sequence
from datetime import date, datetime, time
from pathlib import Path

from invisible_crew.agent import FakeAgentGateway
from invisible_crew.clock import SystemClock
from invisible_crew.crew import Crew, CrewLoader
from invisible_crew.models.roster import Member, Roster
from invisible_crew.models.series import (
    AgendaItem,
    MoveException,
    Recurrence,
    SeriesDef,
)
from invisible_crew.program_service import ProgramFile, ProgramService
from invisible_crew.roster import assign
from invisible_crew.schedule import expand
from invisible_crew.series_service import SeriesService
from invisible_crew.store import SqliteStore

_REPO_ROOT = Path(__file__).resolve().parents[3]


class SeedError(ValueError):
    pass


async def seed_crew(
    crew_name: str,
    *,
    apps_root: Path = _REPO_ROOT / "apps",
    samples_root: Path = _REPO_ROOT / "samples",
    data_dir: Path | None = None,
) -> list[str]:
    available = _available_crews(apps_root)
    if crew_name not in available:
        raise SeedError(
            f"unknown crew {crew_name!r}; available crews: {', '.join(available)}"
        )

    crew = CrewLoader().load(apps_root / crew_name)
    store = SqliteStore.from_data_dir(data_dir)
    try:
        if crew_name == "study-crew":
            _seed_study(store, crew, samples_root / "study")
            return ["kelas-web-dasar"]
        if crew_name == "campus-election-crew":
            await _seed_election(store, crew, samples_root / "campus-election")
            return ["pemira-2026"]
        raise SeedError(f"no seed fixture for crew {crew_name!r}")
    finally:
        store.close()


def _seed_study(store: SqliteStore, crew: Crew, samples: Path) -> None:
    series = _load_study_series(samples / "silabus.md")
    service = SeriesService(store, crew, SystemClock())
    if store.fetch_one("SELECT 1 FROM events WHERE slug = ?", (series.slug,)) is None:
        service.confirm_create(series)

    exception = MoveException(
        date=date(2027, 2, 6),
        action="move",
        to=datetime.fromisoformat("2027-02-07T09:00:00+08:00"),
    )
    if (
        store.fetch_one(
            "SELECT 1 FROM exceptions WHERE slug = ? AND date = ?",
            (series.slug, exception.date.isoformat()),
        )
        is None
    ):
        service.confirm_exception(series.slug, exception)

    if store.fetch_one("SELECT 1 FROM roster WHERE slug = ?", (series.slug,)) is None:
        roster = _load_study_roster(samples / "roster-mentor.md")
        occurrences = expand(series, [exception])
        assignments = assign(
            roster.members,
            [occurrence.date for occurrence in occurrences],
            [member.id for member in roster.members],
        )
        with store.transaction() as connection:
            connection.execute(
                "INSERT INTO roster(slug, json) VALUES (?, ?)",
                (series.slug, roster.model_dump_json()),
            )
            connection.executemany(
                "INSERT INTO assignments(slug, date, member_id, swapped) "
                "VALUES (?, ?, ?, ?)",
                [
                    (
                        series.slug,
                        assignment.date.isoformat(),
                        assignment.member_id,
                        int(assignment.swapped),
                    )
                    for assignment in assignments
                ],
            )


async def _seed_election(store: SqliteStore, crew: Crew, samples: Path) -> None:
    existing = store.fetch_one(
        "SELECT status, revision FROM events WHERE slug = ? AND kind = 'program'",
        ("pemira-2026",),
    )
    if existing is not None and existing["status"] == "confirmed":
        return

    fake = FakeAgentGateway()
    fixture = (samples / "program-draft.json").read_text(encoding="utf-8")
    fixture_key = "jadwal-tahapan.md+rundown-debat.md"
    fake.add_response("program-builder", fixture_key, fixture)
    service = ProgramService(store, crew, fake)
    if existing is None:
        files = [
            ProgramFile(
                filename="jadwal-tahapan.md",
                content_type="text/markdown",
                content=(samples / "jadwal-tahapan.md").read_bytes(),
            ),
            ProgramFile(
                filename="rundown-debat.md",
                content_type="text/markdown",
                content=(samples / "rundown-debat.md").read_bytes(),
            ),
        ]
        program = await service.create(
            "pemira-2026",
            files,
            timezone=crew.timezone,
        )
    else:
        row = store.fetch_one("SELECT json FROM events WHERE slug = ?", ("pemira-2026",))
        if row is None:
            raise RuntimeError("program disappeared during seed")
        from invisible_crew.models.program import Program

        program = Program.model_validate_json(row["json"])
    service.confirm(program.slug, program.revision)


def _load_study_series(path: Path) -> SeriesDef:
    source = path.read_text(encoding="utf-8")
    required = (
        "setiap Sabtu, 09:00–11:30 WITA",
        "mulai 9 Januari 2027",
        "Check-in dan setup laptop",
        "Penjelasan PR dan penutup",
    )
    if any(marker not in source for marker in required):
        raise SeedError(f"unexpected study fixture: {path}")
    return SeriesDef(
        slug="kelas-web-dasar",
        title="Kelas Web Dasar",
        timezone="Asia/Makassar",
        location="Ruang Lab Komputer 2, Gedung C lantai 2, ITNR",
        recurrence=Recurrence(
            freq="weekly",
            interval=1,
            weekdays=["sat"],
            start_date=date(2027, 1, 9),
            count=6,
        ),
        start_time=time(9, 0),
        agenda=[
            AgendaItem(title="Check-in dan setup laptop", minutes=15),
            AgendaItem(title="Review PR minggu lalu", minutes=15),
            AgendaItem(title="Materi", minutes=45),
            AgendaItem(title="Istirahat", minutes=15),
            AgendaItem(title="Hands-on dengan mentor", minutes=45),
            AgendaItem(title="Penjelasan PR dan penutup", minutes=15),
        ],
    )


def _load_study_roster(path: Path) -> Roster:
    source = path.read_text(encoding="utf-8")
    members = [
        Member(id="m-putu", name="Putu Ardana", unavailable=[date(2027, 1, 23)]),
        Member(id="m-made", name="Made Wulandari"),
        Member(id="m-rizky", name="Rizky Saputra", unavailable=[date(2027, 2, 7)]),
        Member(id="m-nadia", name="Nadia Kirana", unavailable=[date(2027, 1, 9)]),
    ]
    if any(f"`{member.id}`" not in source or member.name not in source for member in members):
        raise SeedError(f"unexpected roster fixture: {path}")
    return Roster(role="mentor", members=members)


def _available_crews(apps_root: Path) -> list[str]:
    if not apps_root.is_dir():
        return []
    return sorted(path.name for path in apps_root.iterdir() if path.is_dir())


def main(argv: Sequence[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if len(args) != 2 or args[0] != "seed":
        print("usage: python -m invisible_crew seed <crew>", file=sys.stderr)
        return 2
    data_dir_value = os.environ.get("DATA_DIR")
    data_dir = None if data_dir_value is None else Path(data_dir_value)
    try:
        slugs = asyncio.run(seed_crew(args[1], data_dir=data_dir))
    except (SeedError, OSError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print("loaded: " + ", ".join(slugs))
    return 0
