from __future__ import annotations

import asyncio
from collections.abc import Iterator
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from icalendar import Calendar

from conftest import ROOT, FakeClock
from invisible_crew.agent import FakeAgentGateway
from invisible_crew.app import Deps, create_app
from invisible_crew.config import Settings
from invisible_crew.crew import CrewLoader
from invisible_crew.scheduler import ManualScheduler
from invisible_crew.seed import seed_crew
from invisible_crew.store import SqliteStore

TOKEN = {"X-Organizer-Token": "test-organizer-token"}


def _seeded_client(crew_name: str, data_dir: Path, now: datetime) -> Iterator[TestClient]:
    asyncio.run(seed_crew(crew_name, data_dir=data_dir, clock=FakeClock(now)))
    store = SqliteStore.from_data_dir(data_dir)
    crew_dir = ROOT / "apps" / crew_name
    deps = Deps(
        settings=Settings(
            organizer_token="test-organizer-token",
            demo_now=None,
            data_dir=data_dir,
            crew_dir=crew_dir,
        ),
        crew=CrewLoader().load(crew_dir),
        clock=FakeClock(now),
        store=store,
        agent=FakeAgentGateway(),
        memory=object(),
        renderer=object(),
        scheduler=ManualScheduler(store),
    )
    with TestClient(create_app(deps)) as client:
        yield client
    store.close()


@pytest.fixture
def study(tmp_path: Path) -> Iterator[TestClient]:
    now = datetime(2027, 1, 23, 12, 0, tzinfo=timezone.utc)
    yield from _seeded_client("study-crew", tmp_path, now)


@pytest.fixture
def election(tmp_path: Path) -> Iterator[TestClient]:
    now = datetime(2026, 12, 10, 6, 20, tzinfo=timezone.utc)
    yield from _seeded_client("campus-election-crew", tmp_path, now)


def test_series_calendar_round_trip_keeps_moved_uid(study: TestClient) -> None:
    response = study.get("/api/events/kelas-web-dasar/calendar.ics?lang=en")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/calendar")

    events = Calendar.from_ical(response.content).walk("VEVENT")
    assert len(events) == 6
    uids = [str(event["UID"]) for event in events]
    assert len(set(uids)) == 6
    moved = next(event for event in events if event.decoded("DTSTART").date().isoformat() == "2027-02-07")
    assert str(moved["UID"]).startswith("kelas-web-dasar-20270206@")
    assert all(str(event["SUMMARY"]) == "Kelas Web Dasar" for event in events)


def test_program_calendar_lists_confirmed_sessions(election: TestClient) -> None:
    response = election.get("/api/events/pemira-2026/calendar.ics")
    assert response.status_code == 200
    events = Calendar.from_ical(response.content).walk("VEVENT")
    assert events
    assert all(event.decoded("DTEND") > event.decoded("DTSTART") for event in events)


def test_calendar_unknown_slug_is_not_found(study: TestClient) -> None:
    response = study.get("/api/events/nope/calendar.ics")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"


def test_recap_counts_held_dates_and_lessons(study: TestClient) -> None:
    assert study.get("/api/events/kelas-web-dasar/recap").status_code == 401

    created = study.post(
        "/api/events/kelas-web-dasar/lessons",
        json={"text": "Start check-in 15 minutes earlier."},
        headers=TOKEN,
    )
    assert created.status_code == 201
    assert created.json()["text"] == "Start check-in 15 minutes earlier."

    recap = study.get("/api/events/kelas-web-dasar/recap", headers=TOKEN).json()
    assert recap["held"] == 3
    assert recap["upcoming"] == 3
    assert [item["date"] for item in recap["by_date"]] == ["2027-01-09", "2027-01-16", "2027-01-23"]
    assert recap["checkins_total"] == 0
    assert [lesson["text"] for lesson in recap["lessons"]] == ["Start check-in 15 minutes earlier."]


def test_lesson_text_is_validated(study: TestClient) -> None:
    response = study.post("/api/events/kelas-web-dasar/lessons", json={"text": ""}, headers=TOKEN)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_failed"
