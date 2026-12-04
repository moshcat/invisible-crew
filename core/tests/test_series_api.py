from __future__ import annotations

import json
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from invisible_crew.app import Deps, create_app
from invisible_crew.store import SqliteStore

ORGANIZER_HEADERS = {"X-Organizer-Token": "test-organizer-token"}


def _series_payload(
    *,
    count: int = 3,
    reminders: list[dict[str, object]] | None = None,
    include_reminders: bool = True,
    confirm: bool = False,
) -> dict[str, object]:
    payload: dict[str, object] = {
        "slug": "weekly-lab",
        "title": "Weekly Lab",
        "timezone": "Asia/Makassar",
        "location": "Lab 2",
        "recurrence": {
            "freq": "weekly",
            "interval": 1,
            "weekdays": ["sat"],
            "start_date": "2027-01-09",
            "until": None,
            "count": count,
        },
        "start_time": "09:00",
        "agenda": [{"title": "Practice", "minutes": 30}],
        "confirm": confirm,
    }
    if include_reminders:
        payload["reminders"] = [] if reminders is None else reminders
    return payload


@contextmanager
def _client_with_templates(
    deps: Deps,
    tmp_path: Path,
    templates: Sequence[str],
) -> Iterator[TestClient]:
    crew_root = tmp_path / "crew"
    for locale in deps.crew.locales:
        locale_root = crew_root / "templates" / locale
        locale_root.mkdir(parents=True, exist_ok=True)
    for template in templates:
        (crew_root / "templates" / "id" / f"{template}.j2").write_text(
            template,
            encoding="utf-8",
        )
    crew = deps.crew.model_copy(update={"root": crew_root})
    with TestClient(create_app(replace(deps, crew=crew))) as test_client:
        yield test_client


def _store_snapshot(store: SqliteStore) -> dict[str, list[tuple[object, ...]]]:
    columns = {
        "events": "slug, kind, status, revision, json",
        "exceptions": "slug, date, json",
        "reminders": "id, slug, occurrence_date, template, send_at, state, fired_at",
        "announcements": "id, slug, kind, template, sent_at, texts, dedupe_key",
    }
    return {
        table: [tuple(row) for row in store.fetch_all(f"SELECT {fields} FROM {table}")]
        for table, fields in columns.items()
    }


def test_series_preview_is_bounded_and_leaves_store_unchanged(
    deps: Deps,
    store: SqliteStore,
    tmp_path: Path,
) -> None:
    before = _store_snapshot(store)
    payload = _series_payload(
        count=12,
        reminders=[{"template": "reminder_hour_before", "before_minutes": 60}],
    )

    with _client_with_templates(deps, tmp_path, ["reminder_hour_before"]) as client:
        response = client.post("/api/series", json=payload, headers=ORGANIZER_HEADERS)

    assert response.status_code == 200
    body = response.json()
    assert body["confirmed"] is False
    assert body["series"]["occurrence_count"] == 12
    assert len(body["series"]["occurrences"]) == 10
    assert body["series"]["agenda"] == [
        {"title": "Practice", "minutes": 30, "min_minutes": 15}
    ]
    assert body["reminders"] == [
        {
            "template": "reminder_hour_before",
            "send_at": "2027-01-09T08:00:00+08:00",
            "occurrence_date": "2027-01-09",
            "text": "reminder_hour_before",
        }
    ]
    assert body["reminder_count"] == 12
    assert _store_snapshot(store) == before


def test_confirm_uses_default_reminders_and_persists_series(
    deps: Deps,
    store: SqliteStore,
    tmp_path: Path,
) -> None:
    payload = _series_payload(
        count=2,
        include_reminders=False,
        confirm=True,
    )

    with _client_with_templates(
        deps,
        tmp_path,
        ["reminder_day_before", "reminder_hour_before"],
    ) as client:
        response = client.post("/api/series", json=payload, headers=ORGANIZER_HEADERS)
        public_response = client.get(
            "/api/series/weekly-lab?from=2027-01-01&to=2027-02-01"
        )

    assert response.status_code == 201
    assert response.json()["confirmed"] is True
    assert response.json()["reminder_count"] == 4
    assert "reminders" not in response.json()
    assert store.fetch_one("SELECT COUNT(*) AS count FROM events")["count"] == 1
    assert store.fetch_one("SELECT COUNT(*) AS count FROM reminders")["count"] == 4
    assert public_response.status_code == 200
    assert public_response.json()["start_time"] == "09:00"
    assert public_response.json()["occurrence_count"] == 2
    assert len(public_response.json()["occurrences"]) == 2


def test_get_series_uses_clock_defaults_and_rejects_oversized_window(
    deps: Deps,
    tmp_path: Path,
) -> None:
    payload = _series_payload(count=100, reminders=[], confirm=True)

    with _client_with_templates(deps, tmp_path, []) as client:
        assert (
            client.post("/api/series", json=payload, headers=ORGANIZER_HEADERS).status_code
            == 201
        )
        default_response = client.get("/api/series/weekly-lab")
        oversized_response = client.get(
            "/api/series/weekly-lab?from=2027-01-01&to=2028-01-03"
        )

    assert default_response.status_code == 200
    dates = [item["date"] for item in default_response.json()["occurrences"]]
    assert dates[0] == "2027-01-09"
    assert dates[-1] == "2027-03-27"
    assert oversized_response.status_code == 422
    assert oversized_response.json() == {
        "error": {
            "code": "validation_failed",
            "details": {"fields": [{"path": "to", "code": "out_of_range"}]},
        }
    }


def test_series_routes_enforce_auth_kind_slug_and_template_guards(
    deps: Deps,
    tmp_path: Path,
) -> None:
    payload = _series_payload(reminders=[])
    with _client_with_templates(deps, tmp_path, []) as client:
        missing = client.post("/api/series", json=payload)
        invalid = client.post(
            "/api/series",
            json=payload,
            headers={"X-Organizer-Token": "wrong"},
        )
        confirmed_payload = {**payload, "confirm": True}
        first = client.post(
            "/api/series", json=confirmed_payload, headers=ORGANIZER_HEADERS
        )
        duplicate = client.post(
            "/api/series", json=confirmed_payload, headers=ORGANIZER_HEADERS
        )

    program_crew = deps.crew.model_copy(update={"kind": "program"})
    with TestClient(create_app(replace(deps, crew=program_crew))) as program_client:
        unsupported = program_client.post(
            "/api/series", json=payload, headers=ORGANIZER_HEADERS
        )

    assert missing.status_code == 401
    assert missing.json() == {"error": {"code": "organizer_token_required"}}
    assert invalid.status_code == 403
    assert invalid.json() == {"error": {"code": "organizer_token_invalid"}}
    assert first.status_code == 201
    assert duplicate.status_code == 409
    assert duplicate.json() == {
        "error": {"code": "slug_taken", "details": {"slug": "weekly-lab"}}
    }
    assert unsupported.status_code == 409
    assert unsupported.json() == {
        "error": {"code": "kind_not_supported", "details": {"kind": "program"}}
    }


def test_missing_reminder_template_returns_invalid_field(
    client: TestClient,
) -> None:
    payload = _series_payload(
        reminders=[{"template": "missing_template", "before_minutes": 10}]
    )

    response = client.post("/api/series", json=payload, headers=ORGANIZER_HEADERS)

    assert response.status_code == 422
    assert response.json() == {
        "error": {
            "code": "validation_failed",
            "details": {
                "fields": [
                    {"path": "reminders[0].template", "code": "invalid"}
                ]
            },
        }
    }


def test_exception_preview_is_unchanged_and_confirm_reschedules_reminders(
    deps: Deps,
    store: SqliteStore,
    tmp_path: Path,
) -> None:
    payload = _series_payload(
        reminders=[{"template": "reminder_hour_before", "before_minutes": 60}],
        confirm=True,
    )
    exception = {
        "date": "2027-01-16",
        "action": "move",
        "to": "2027-01-17T09:00:00+08:00",
        "confirm": False,
    }

    with _client_with_templates(
        deps,
        tmp_path,
        ["reminder_hour_before", "occurrence_moved"],
    ) as client:
        assert (
            client.post("/api/series", json=payload, headers=ORGANIZER_HEADERS).status_code
            == 201
        )
        before = _store_snapshot(store)
        preview = client.post(
            "/api/series/weekly-lab/exceptions",
            json=exception,
            headers=ORGANIZER_HEADERS,
        )
        assert _store_snapshot(store) == before
        confirmed = client.post(
            "/api/series/weekly-lab/exceptions",
            json={**exception, "confirm": True},
            headers=ORGANIZER_HEADERS,
        )

    assert preview.status_code == 200
    assert preview.json()["confirmed"] is False
    assert preview.json()["notice"] == {
        "template": "occurrence_moved",
        "text": "occurrence_moved",
        "announcement_id": None,
    }
    assert preview.json()["reminders_cancelled"] == 1
    assert preview.json()["reminders_scheduled"] == 1
    assert confirmed.status_code == 201
    assert confirmed.json()["confirmed"] is True
    assert confirmed.json()["occurrence"]["date"] == "2027-01-17"
    assert confirmed.json()["notice"]["announcement_id"].startswith("an_")
    assert confirmed.json()["notice"]["text"] == "occurrence_moved"
    old_reminder = store.fetch_one(
        "SELECT state FROM reminders WHERE slug = ? AND occurrence_date = ?",
        ("weekly-lab", "2027-01-16"),
    )
    new_reminder = store.fetch_one(
        "SELECT state, send_at FROM reminders WHERE slug = ? AND occurrence_date = ?",
        ("weekly-lab", "2027-01-17"),
    )
    assert old_reminder["state"] == "cancelled"
    assert tuple(new_reminder) == ("pending", "2027-01-17T08:00:00+08:00")
    assert store.fetch_one("SELECT COUNT(*) AS count FROM exceptions")["count"] == 1
    announcement = store.fetch_one(
        "SELECT kind, template, texts FROM announcements WHERE slug = ?",
        ("weekly-lab",),
    )
    assert tuple(announcement)[:2] == ("notice", "occurrence_moved")
    assert json.loads(announcement["texts"]) == {
        "en": "occurrence_moved",
        "id": "occurrence_moved",
    }


@pytest.mark.parametrize(
    ("body", "expected_code"),
    [
        (
            {
                "date": "2027-01-10",
                "action": "skip",
                "confirm": False,
            },
            "not_an_occurrence",
        ),
        (
            {
                "date": "2027-01-16",
                "action": "move",
                "to": "2027-01-23T09:00:00+08:00",
                "confirm": False,
            },
            "exception_conflict",
        ),
        (
            {
                "date": "2027-01-16",
                "action": "move",
                "confirm": False,
            },
            "validation_failed",
        ),
        (
            {
                "date": "2027-01-16",
                "action": "skip",
                "to": "2027-01-17T09:00:00+08:00",
                "confirm": False,
            },
            "validation_failed",
        ),
    ],
)
def test_exception_errors(
    deps: Deps,
    tmp_path: Path,
    body: dict[str, object],
    expected_code: str,
) -> None:
    payload = _series_payload(reminders=[], confirm=True)
    with _client_with_templates(deps, tmp_path, []) as client:
        assert (
            client.post("/api/series", json=payload, headers=ORGANIZER_HEADERS).status_code
            == 201
        )
        response = client.post(
            "/api/series/weekly-lab/exceptions",
            json=body,
            headers=ORGANIZER_HEADERS,
        )

    assert response.json()["error"]["code"] == expected_code
    assert response.status_code == (409 if expected_code == "exception_conflict" else 422)


def test_exception_rejects_second_change_for_same_date(
    deps: Deps,
    tmp_path: Path,
) -> None:
    payload = _series_payload(reminders=[], confirm=True)
    with _client_with_templates(deps, tmp_path, ["occurrence_skipped"]) as client:
        assert (
            client.post("/api/series", json=payload, headers=ORGANIZER_HEADERS).status_code
            == 201
        )
        first = client.post(
            "/api/series/weekly-lab/exceptions",
            json={
                "date": "2027-01-16",
                "action": "skip",
                "confirm": True,
            },
            headers=ORGANIZER_HEADERS,
        )
        second = client.post(
            "/api/series/weekly-lab/exceptions",
            json={
                "date": "2027-01-16",
                "action": "skip",
                "confirm": False,
            },
            headers=ORGANIZER_HEADERS,
        )

    assert first.status_code == 201
    assert first.json()["notice"]["template"] == "occurrence_skipped"
    assert first.json()["notice"]["text"] == "occurrence_skipped"
    assert second.status_code == 409
    assert second.json() == {
        "error": {
            "code": "exception_conflict",
            "details": {"date": "2027-01-16"},
        }
    }
