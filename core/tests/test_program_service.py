from __future__ import annotations

import asyncio
from pathlib import Path

import pytest

from invisible_crew.agent import FakeAgentGateway
from invisible_crew.crew import CrewLoader
from invisible_crew.errors import ApiError
from invisible_crew.program_service import ProgramFile, ProgramService
from invisible_crew.store import SqliteStore

ROOT = Path(__file__).resolve().parents[2]
SAMPLES = ROOT / "samples" / "campus-election"


def _files() -> list[ProgramFile]:
    return [
        ProgramFile(
            "jadwal-tahapan.md",
            "text/markdown",
            (SAMPLES / "jadwal-tahapan.md").read_bytes(),
        ),
        ProgramFile(
            "rundown-debat.md",
            "text/markdown",
            (SAMPLES / "rundown-debat.md").read_bytes(),
        ),
    ]


def test_program_builder_stores_strict_draft_without_side_effects() -> None:
    store = SqliteStore(":memory:")
    fake = FakeAgentGateway()
    fake.add_response(
        "program-builder",
        "jadwal-tahapan.md+rundown-debat.md",
        (SAMPLES / "program-draft.json").read_text(encoding="utf-8"),
    )
    crew = CrewLoader().load(ROOT / "apps" / "campus-election-crew")
    service = ProgramService(store, crew, fake)
    try:
        program = asyncio.run(
            service.create("pemira-2026", _files(), timezone="Asia/Makassar")
        )

        assert program.status == "draft"
        assert program.revision == 1
        assert {warning.code for warning in program.warnings} == {
            "min_minutes_defaulted",
            "source_conflict",
        }
        debate = next(phase for phase in program.phases if phase.id == "ph_5")
        non_compressible = {"s_4", "s_5", "s_7", "s_8", "s_9"}
        for session in debate.sessions:
            duration = int((session.end - session.start).total_seconds() // 60)
            if session.id in non_compressible:
                assert session.min_minutes == duration
        assert store.fetch_one("SELECT COUNT(*) AS n FROM reminders")["n"] == 0
        assert store.fetch_one("SELECT COUNT(*) AS n FROM announcements")["n"] == 0
        assert program == type(program).model_validate_json(program.model_dump_json())
    finally:
        store.close()


def test_program_builder_rejects_bad_agent_output_without_storing() -> None:
    store = SqliteStore(":memory:")
    fake = FakeAgentGateway()
    fake.add_response(
        "program-builder",
        "jadwal-tahapan.md+rundown-debat.md",
        '{"title":"Bad","timezone":"Asia/Makassar","phases":[],"warnings":[],"extra":true}',
    )
    crew = CrewLoader().load(ROOT / "apps" / "campus-election-crew")
    service = ProgramService(store, crew, fake)
    try:
        with pytest.raises(ApiError) as caught:
            asyncio.run(service.create("pemira-2026", _files()))
        assert caught.value.code == "parse_failed"
        assert caught.value.details == {"stage": "plan"}
        assert store.fetch_one("SELECT 1 FROM events") is None
    finally:
        store.close()
