from __future__ import annotations

import json
from dataclasses import replace
from datetime import datetime

from fastapi.testclient import TestClient

from invisible_crew.app import Deps, create_app
from invisible_crew.clock import FixedClock
from invisible_crew.models.series import AgendaItem, Recurrence, SeriesDef
from invisible_crew.store import SqliteStore


STUDY_SLUG = "weekly-study"


def _study_series() -> SeriesDef:
    return SeriesDef(
        slug=STUDY_SLUG,
        title="Weekly Study",
        timezone="Asia/Makassar",
        location="Community Room",
        recurrence=Recurrence(
            freq="weekly",
            interval=1,
            weekdays=["fri"],
            start_date="2027-01-01",
            count=2,
        ),
        start_time="09:00:00",
        agenda=[
            AgendaItem(title="Review", minutes=30, min_minutes=15),
            AgendaItem(title="Practice", minutes=30, min_minutes=15),
        ],
    )


def _insert_series(store: SqliteStore) -> None:
    series = _study_series()
    store.execute(
        "INSERT INTO events(slug, kind, status, revision, json) "
        "VALUES (?, 'series', 'confirmed', 1, ?)",
        (series.slug, series.model_dump_json()),
    )


def _client_at(deps: Deps, now: str) -> TestClient:
    clock = FixedClock(datetime.fromisoformat(now))
    return TestClient(create_app(replace(deps, clock=clock)))


def test_today_returns_generated_agenda_ids_states_and_no_store(
    deps: Deps,
    store: SqliteStore,
) -> None:
    _insert_series(store)

    with _client_at(deps, "2027-01-01T09:45:00+08:00") as client:
        response = client.get(f"/api/events/{STUDY_SLUG}/today")

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "slug": STUDY_SLUG,
        "kind": "series",
        "title": "Weekly Study",
        "timezone": "Asia/Makassar",
        "date": "2027-01-01",
        "now": "2027-01-01T09:45:00+08:00",
        "status": "live",
        "sessions": [
            {
                "id": "a_0",
                "title": "Review",
                "start": "2027-01-01T09:00:00+08:00",
                "end": "2027-01-01T09:30:00+08:00",
                "location": "Community Room",
                "state": "done",
            },
            {
                "id": "a_1",
                "title": "Practice",
                "start": "2027-01-01T09:30:00+08:00",
                "end": "2027-01-01T10:00:00+08:00",
                "location": "Community Room",
                "state": "live",
            },
        ],
        "delay": None,
        "next_date": "2027-01-08",
    }


def test_today_applies_stored_delay_before_deriving_state(
    deps: Deps,
    store: SqliteStore,
) -> None:
    _insert_series(store)
    delay = {
        "minutes": 30,
        "plan": "shift",
        "applied_at": "2027-01-01T09:25:00+08:00",
        "sessions": [
            {
                "id": "a_1",
                "start": "2027-01-01T10:00:00+08:00",
                "end": "2027-01-01T10:30:00+08:00",
            }
        ],
    }
    store.execute(
        "INSERT INTO delay_records(slug, date, json) VALUES (?, ?, ?)",
        (STUDY_SLUG, "2027-01-01", json.dumps(delay)),
    )

    with _client_at(deps, "2027-01-01T09:45:00+08:00") as client:
        response = client.get(f"/api/events/{STUDY_SLUG}/today")

    body = response.json()
    assert response.status_code == 200
    assert body["status"] == "upcoming"
    assert body["sessions"][1]["start"] == "2027-01-01T10:00:00+08:00"
    assert body["sessions"][1]["end"] == "2027-01-01T10:30:00+08:00"
    assert body["sessions"][1]["state"] == "upcoming"
    assert body["delay"] == {
        "minutes": 30,
        "plan": "shift",
        "applied_at": "2027-01-01T09:25:00+08:00",
    }


def test_today_returns_none_and_the_next_scheduled_date(
    deps: Deps,
    store: SqliteStore,
) -> None:
    _insert_series(store)

    with _client_at(deps, "2027-01-02T12:00:00+08:00") as client:
        response = client.get(f"/api/events/{STUDY_SLUG}/today")

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["status"] == "none"
    assert response.json()["sessions"] == []
    assert response.json()["next_date"] == "2027-01-08"


def test_today_hides_unknown_events_and_draft_programs(
    deps: Deps,
    store: SqliteStore,
) -> None:
    draft = {
        "slug": "draft-event",
        "title": "Draft Event",
        "timezone": "Asia/Makassar",
        "status": "draft",
        "revision": 1,
        "phases": [],
        "warnings": [],
    }
    store.execute(
        "INSERT INTO events(slug, kind, status, revision, json) "
        "VALUES (?, 'program', 'draft', 1, ?)",
        (draft["slug"], json.dumps(draft)),
    )

    with _client_at(deps, "2027-01-01T09:45:00+08:00") as client:
        unknown = client.get("/api/events/missing/today")
        hidden_draft = client.get("/api/events/draft-event/today")

    assert unknown.status_code == 404
    assert unknown.headers["cache-control"] == "no-store"
    assert unknown.json()["error"]["code"] == "not_found"
    assert unknown.json()["error"]["details"] == {"resource": "event"}
    assert hidden_draft.status_code == 404
    assert hidden_draft.headers["cache-control"] == "no-store"
    assert hidden_draft.json()["error"]["code"] == "not_found"
    assert hidden_draft.json()["error"]["details"] == {"resource": "event"}


def test_today_collects_confirmed_program_sessions_across_phases(
    deps: Deps,
    store: SqliteStore,
) -> None:
    program = {
        "slug": "workshop-day",
        "title": "Workshop Day",
        "timezone": "Asia/Makassar",
        "status": "confirmed",
        "revision": 2,
        "phases": [
            {
                "id": "ph_1",
                "title": "Morning",
                "start_date": "2027-01-01",
                "end_date": "2027-01-01",
                "sessions": [
                    {
                        "id": "s_1",
                        "title": "Opening",
                        "start": "2027-01-01T09:00:00+08:00",
                        "end": "2027-01-01T09:30:00+08:00",
                        "min_minutes": 20,
                        "location": "Hall",
                    }
                ],
            },
            {
                "id": "ph_2",
                "title": "Afternoon",
                "start_date": "2027-01-01",
                "end_date": "2027-01-02",
                "sessions": [
                    {
                        "id": "s_2",
                        "title": "Workshop",
                        "start": "2027-01-01T10:00:00+08:00",
                        "end": "2027-01-01T11:00:00+08:00",
                        "min_minutes": 45,
                        "location": "Lab",
                    },
                    {
                        "id": "s_3",
                        "title": "Follow-up",
                        "start": "2027-01-02T10:00:00+08:00",
                        "end": "2027-01-02T11:00:00+08:00",
                        "min_minutes": 45,
                        "location": "Lab",
                    },
                ],
            },
        ],
        "warnings": [],
    }
    store.execute(
        "INSERT INTO events(slug, kind, status, revision, json) "
        "VALUES (?, 'program', 'confirmed', 2, ?)",
        (program["slug"], json.dumps(program)),
    )

    with _client_at(deps, "2027-01-01T09:45:00+08:00") as client:
        response = client.get("/api/events/workshop-day/today")

    body = response.json()
    assert response.status_code == 200
    assert body["status"] == "upcoming"
    assert [session["id"] for session in body["sessions"]] == ["s_1", "s_2"]
    assert [session["state"] for session in body["sessions"]] == [
        "done",
        "upcoming",
    ]
    assert body["next_date"] == "2027-01-02"
