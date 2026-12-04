from __future__ import annotations

import json
from dataclasses import replace
from datetime import datetime

from fastapi.testclient import TestClient

from invisible_crew.app import Deps, create_app
from invisible_crew.clock import FixedClock
from invisible_crew.models.series import AgendaItem, Recurrence, SeriesDef
from invisible_crew.store import SqliteStore

ORGANIZER_HEADERS = {"X-Organizer-Token": "test-organizer-token"}
SLUG = "weekly-study"
TODAY = "2027-01-01"


def _series(*, start_time: str = "09:00:00") -> SeriesDef:
    return SeriesDef(
        slug=SLUG,
        title="Weekly Study",
        timezone="Asia/Makassar",
        location="Community Room",
        recurrence=Recurrence(
            freq="weekly",
            interval=1,
            weekdays=["fri"],
            start_date=TODAY,
            count=2,
        ),
        start_time=start_time,
        agenda=[
            AgendaItem(title="Review", minutes=30, min_minutes=15),
            AgendaItem(title="Practice", minutes=30, min_minutes=15),
        ],
    )


def _insert_series(store: SqliteStore, series: SeriesDef | None = None) -> None:
    value = series or _series()
    store.execute(
        "INSERT INTO events(slug, kind, status, revision, json) "
        "VALUES (?, 'series', 'confirmed', 1, ?)",
        (value.slug, value.model_dump_json()),
    )


def _client_at(deps: Deps, now: str) -> TestClient:
    return TestClient(
        create_app(replace(deps, clock=FixedClock(datetime.fromisoformat(now))))
    )


def _error_code(response: object) -> str:
    return response.json()["error"]["code"]  # type: ignore[no-any-return, union-attr]


def test_delay_routes_require_organizer_and_validate_payloads(
    deps: Deps,
    store: SqliteStore,
) -> None:
    _insert_series(store)
    with _client_at(deps, "2027-01-01T09:30:00+08:00") as client:
        missing_token = client.post(f"/api/events/{SLUG}/delay", json={"minutes": 15})
        bad_minutes = client.post(
            f"/api/events/{SLUG}/delay",
            json={"minutes": 0},
            headers=ORGANIZER_HEADERS,
        )
        bad_plan = client.post(
            f"/api/events/{SLUG}/delay/apply",
            json={"plan": "other"},
            headers=ORGANIZER_HEADERS,
        )

    assert missing_token.status_code == 401
    assert _error_code(missing_token) == "organizer_token_required"
    assert bad_minutes.status_code == 422
    assert _error_code(bad_minutes) == "validation_failed"
    assert bad_minutes.json()["error"]["details"]["fields"] == [
        {"path": "minutes", "code": "out_of_range"}
    ]
    assert bad_plan.status_code == 422
    assert _error_code(bad_plan) == "validation_failed"


def test_delay_preview_reports_event_state_errors(
    deps: Deps,
    store: SqliteStore,
) -> None:
    _insert_series(store)
    draft = {
        "slug": "draft-program",
        "title": "Draft Program",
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

    with _client_at(deps, "2027-01-02T09:30:00+08:00") as no_event_client:
        no_event = no_event_client.post(
            f"/api/events/{SLUG}/delay",
            json={"minutes": 15},
            headers=ORGANIZER_HEADERS,
        )
    with _client_at(deps, "2027-01-01T10:00:00+08:00") as ended_client:
        ended = ended_client.post(
            f"/api/events/{SLUG}/delay",
            json={"minutes": 15},
            headers=ORGANIZER_HEADERS,
        )
        draft_response = ended_client.post(
            "/api/events/draft-program/delay",
            json={"minutes": 15},
            headers=ORGANIZER_HEADERS,
        )
        missing = ended_client.post(
            "/api/events/missing/delay",
            json={"minutes": 15},
            headers=ORGANIZER_HEADERS,
        )

    assert no_event.status_code == 409
    assert no_event.json() == {
        "error": {
            "code": "no_event_today",
            "details": {"next_date": "2027-01-08"},
        }
    }
    assert ended.status_code == 409
    assert _error_code(ended) == "event_ended"
    assert draft_response.status_code == 409
    assert _error_code(draft_response) == "program_not_confirmed"
    assert missing.status_code == 404
    assert missing.json()["error"] == {
        "code": "not_found",
        "details": {"resource": "event"},
    }


def test_delay_preview_persists_one_ten_minute_preview_only(
    deps: Deps,
    store: SqliteStore,
) -> None:
    _insert_series(store)
    store.execute(
        "INSERT INTO reminders"
        "(id, slug, occurrence_date, template, send_at, state, fired_at) "
        "VALUES ('rm_1', ?, ?, 'reminder', ?, 'pending', NULL)",
        (SLUG, TODAY, "2027-01-01T09:20:00+08:00"),
    )

    with _client_at(deps, "2027-01-01T09:30:00+08:00") as client:
        first = client.post(
            f"/api/events/{SLUG}/delay",
            json={"minutes": 15},
            headers=ORGANIZER_HEADERS,
        )
        second = client.post(
            f"/api/events/{SLUG}/delay",
            json={"minutes": 20},
            headers=ORGANIZER_HEADERS,
        )

    assert first.status_code == 200
    assert first.json()["expires_at"] == "2027-01-01T09:40:00+08:00"
    assert first.json()["remaining"] == [
        {
            "id": "a_1",
            "title": "Practice",
            "start": "2027-01-01T09:30:00+08:00",
            "end": "2027-01-01T10:00:00+08:00",
            "min_minutes": 15,
        }
    ]
    assert first.json()["shift"]["sessions"][0]["start"] == (
        "2027-01-01T09:45:00+08:00"
    )
    assert first.json()["compress"]["overrun_minutes"] == 0
    assert second.status_code == 200
    assert store.fetch_one("SELECT COUNT(*) AS count FROM delay_previews")["count"] == 1
    stored = store.fetch_one("SELECT json FROM delay_previews WHERE slug = ?", (SLUG,))
    assert json.loads(stored["json"])["minutes"] == 20
    assert store.fetch_one("SELECT send_at FROM reminders WHERE id = 'rm_1'")["send_at"] == (
        "2027-01-01T09:20:00+08:00"
    )
    assert store.fetch_one("SELECT COUNT(*) AS count FROM delay_records")["count"] == 0
    assert store.fetch_one("SELECT COUNT(*) AS count FROM announcements")["count"] == 0


def test_delay_apply_rejects_missing_and_expired_previews(
    deps: Deps,
    store: SqliteStore,
) -> None:
    _insert_series(store)
    with _client_at(deps, "2027-01-01T09:30:00+08:00") as client:
        missing = client.post(
            f"/api/events/{SLUG}/delay/apply",
            json={"plan": "shift"},
            headers=ORGANIZER_HEADERS,
        )
        assert (
            client.post(
                f"/api/events/{SLUG}/delay",
                json={"minutes": 15},
                headers=ORGANIZER_HEADERS,
            ).status_code
            == 200
        )

    with _client_at(deps, "2027-01-01T09:40:01+08:00") as expired_client:
        expired = expired_client.post(
            f"/api/events/{SLUG}/delay/apply",
            json={"plan": "shift"},
            headers=ORGANIZER_HEADERS,
        )

    assert missing.status_code == 409
    assert _error_code(missing) == "no_pending_delay"
    assert expired.status_code == 409
    assert _error_code(expired) == "no_pending_delay"
    assert store.fetch_one("SELECT 1 FROM delay_previews WHERE slug = ?", (SLUG,)) is None


def test_delay_apply_rejects_stale_timeline(
    deps: Deps,
    store: SqliteStore,
) -> None:
    _insert_series(store)
    with _client_at(deps, "2027-01-01T09:30:00+08:00") as client:
        preview = client.post(
            f"/api/events/{SLUG}/delay",
            json={"minutes": 15},
            headers=ORGANIZER_HEADERS,
        )
        assert preview.status_code == 200
        changed = _series(start_time="09:05:00")
        store.execute(
            "UPDATE events SET revision = 2, json = ? WHERE slug = ?",
            (changed.model_dump_json(), SLUG),
        )
        stale = client.post(
            f"/api/events/{SLUG}/delay/apply",
            json={"plan": "shift"},
            headers=ORGANIZER_HEADERS,
        )

    assert stale.status_code == 409
    assert _error_code(stale) == "delay_preview_stale"
    assert store.fetch_one("SELECT 1 FROM delay_records WHERE slug = ?", (SLUG,)) is None
    assert store.fetch_one("SELECT 1 FROM delay_previews WHERE slug = ?", (SLUG,)) is not None


def test_delay_apply_stores_plan_reschedules_pending_reminders_and_notice(
    deps: Deps,
    store: SqliteStore,
) -> None:
    _insert_series(store)
    store.execute(
        "INSERT INTO reminders"
        "(id, slug, occurrence_date, template, send_at, state, fired_at) "
        "VALUES ('rm_pending', ?, ?, 'pending_template', ?, 'pending', NULL)",
        (SLUG, TODAY, "2027-01-01T09:20:00+08:00"),
    )
    store.execute(
        "INSERT INTO reminders"
        "(id, slug, occurrence_date, template, send_at, state, fired_at) "
        "VALUES ('rm_fired', ?, ?, 'fired_template', ?, 'fired', ?)",
        (
            SLUG,
            TODAY,
            "2027-01-01T08:00:00+08:00",
            "2027-01-01T08:00:00+08:00",
        ),
    )

    with _client_at(deps, "2027-01-01T09:30:00+08:00") as client:
        preview = client.post(
            f"/api/events/{SLUG}/delay",
            json={"minutes": 15},
            headers=ORGANIZER_HEADERS,
        )
        applied = client.post(
            f"/api/events/{SLUG}/delay/apply",
            json={"plan": "shift"},
            headers={**ORGANIZER_HEADERS, "Accept-Language": "en"},
        )
        today = client.get(f"/api/events/{SLUG}/today")
        repeated = client.post(
            f"/api/events/{SLUG}/delay/apply",
            json={"plan": "shift"},
            headers=ORGANIZER_HEADERS,
        )

    assert preview.status_code == 200
    assert applied.status_code == 200
    assert applied.json()["applied"] == {
        "minutes": 15,
        "plan": "shift",
        "applied_at": "2027-01-01T09:30:00+08:00",
    }
    assert applied.json()["sessions"] == [
        {
            "id": "a_1",
            "title": "Practice",
            "start": "2027-01-01T09:45:00+08:00",
            "end": "2027-01-01T10:15:00+08:00",
            "location": "Community Room",
            "state": "upcoming",
        }
    ]
    assert applied.json()["reminders_rescheduled"] == 1
    assert applied.json()["notice"]["template"] == "delay_notice"
    assert applied.json()["notice"]["text"] == (
        "Weekly Study is delayed by 15 minutes. Practice starts at 09:45 WITA. "
        "The event ends at 10:15 WITA, 15 minutes late."
    )
    assert today.json()["sessions"][1]["start"] == "2027-01-01T09:45:00+08:00"
    record = store.fetch_one(
        "SELECT json FROM delay_records WHERE slug = ? AND date = ?",
        (SLUG, TODAY),
    )
    assert json.loads(record["json"])["plan"] == "shift"
    assert store.fetch_one("SELECT send_at FROM reminders WHERE id = 'rm_pending'")[
        "send_at"
    ] == "2027-01-01T09:35:00+08:00"
    assert store.fetch_one("SELECT send_at FROM reminders WHERE id = 'rm_fired'")[
        "send_at"
    ] == "2027-01-01T08:00:00+08:00"
    notice = store.fetch_one(
        "SELECT kind, template, texts FROM announcements WHERE slug = ?",
        (SLUG,),
    )
    assert tuple(notice)[:2] == ("notice", "delay_notice")
    assert json.loads(notice["texts"]) == {
        "en": (
            "Weekly Study is delayed by 15 minutes. Practice starts at 09:45 WITA. "
            "The event ends at 10:15 WITA, 15 minutes late."
        ),
        "id": (
            "Weekly Study mundur 15 menit. Practice mulai 09:45 WITA. "
            "Acara selesai 10:15 WITA, molor 15 menit."
        ),
    }
    assert store.fetch_one("SELECT 1 FROM delay_previews WHERE slug = ?", (SLUG,)) is None
    assert repeated.status_code == 409
    assert _error_code(repeated) == "no_pending_delay"
