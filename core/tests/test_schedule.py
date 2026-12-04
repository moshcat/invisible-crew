from __future__ import annotations

from datetime import date, datetime, time

import pytest
from pydantic import ValidationError

from invisible_crew.models.series import (
    AgendaItem,
    MoveException,
    Occurrence,
    Recurrence,
    SeriesDef,
    SkipException,
)
from invisible_crew.schedule import base_dates, derive_min_minutes, expand


def test_recurrence_requires_exactly_one_limit_and_valid_weekdays() -> None:
    with pytest.raises(ValidationError):
        Recurrence(
            freq="weekly",
            interval=1,
            weekdays=["sat"],
            start_date=date(2027, 1, 9),
        )
    with pytest.raises(ValidationError):
        Recurrence(
            freq="weekly",
            interval=1,
            weekdays=["sat"],
            start_date=date(2027, 1, 9),
            until=date(2027, 2, 13),
            count=6,
        )
    with pytest.raises(ValidationError):
        Recurrence(
            freq="weekly",
            interval=1,
            start_date=date(2027, 1, 9),
            count=6,
        )
    with pytest.raises(ValidationError):
        Recurrence(
            freq="daily",
            interval=1,
            weekdays=["sat"],
            start_date=date(2027, 1, 9),
            count=6,
        )
    with pytest.raises(ValidationError):
        Recurrence(
            freq="weekly",
            interval=1,
            weekdays=["sat", "sat"],
            start_date=date(2027, 1, 9),
            count=6,
        )


def test_series_rejects_invalid_agenda_lengths_and_item_floor() -> None:
    with pytest.raises(ValidationError):
        AgendaItem(title="Materi", minutes=45, min_minutes=46)

    values = _series_values()
    values["agenda"] = []
    with pytest.raises(ValidationError):
        SeriesDef.model_validate(values)

    values["agenda"] = [{"title": "Maraton", "minutes": 1441}]
    with pytest.raises(ValidationError):
        SeriesDef.model_validate(values)


def test_series_models_forbid_unknown_fields_and_offsetless_move() -> None:
    with pytest.raises(ValidationError):
        Recurrence(
            freq="daily",
            interval=1,
            start_date=date(2027, 1, 9),
            count=1,
            extra_value=True,
        )
    with pytest.raises(ValidationError):
        MoveException(
            date=date(2027, 2, 6),
            action="move",
            to=datetime(2027, 2, 7, 9, 0),
        )
    with pytest.raises(ValidationError):
        SkipException(
            date=date(2027, 2, 6),
            action="skip",
            to=datetime.fromisoformat("2027-02-07T09:00:00+08:00"),
        )
    with pytest.raises(ValidationError):
        Occurrence(
            date=date(2027, 1, 9),
            start=datetime.fromisoformat("2027-01-09T09:00:00+08:00"),
            end=datetime.fromisoformat("2027-01-09T11:30:00+08:00"),
            unexpected=True,
        )


def test_base_dates_supports_daily_weekly_and_monthly_rules() -> None:
    daily = Recurrence(
        freq="daily",
        interval=2,
        start_date=date(2027, 1, 1),
        until=date(2027, 1, 5),
    )
    assert base_dates(daily) == [
        date(2027, 1, 1),
        date(2027, 1, 3),
        date(2027, 1, 5),
    ]

    weekly = Recurrence(
        freq="weekly",
        interval=2,
        weekdays=["fri", "mon"],
        start_date=date(2027, 1, 6),
        count=4,
    )
    assert base_dates(weekly) == [
        date(2027, 1, 8),
        date(2027, 1, 18),
        date(2027, 1, 22),
        date(2027, 2, 1),
    ]

    monthly = Recurrence(
        freq="monthly",
        interval=1,
        start_date=date(2027, 1, 31),
        count=3,
    )
    assert base_dates(monthly) == [
        date(2027, 1, 31),
        date(2027, 3, 31),
        date(2027, 5, 31),
    ]


def test_derive_min_minutes_uses_exact_ceiling_and_caps_at_length() -> None:
    assert derive_min_minutes(45, 0.75, 5) == 35
    assert derive_min_minutes(40, 0.75, 5) == 30
    assert derive_min_minutes(3, 0.75, 5) == 3


def test_expand_skips_an_occurrence_and_tracks_timezone_offset_changes() -> None:
    series = SeriesDef(
        slug="dst-class",
        title="DST Class",
        timezone="America/New_York",
        location="Room 1",
        recurrence=Recurrence(
            freq="daily",
            interval=1,
            start_date=date(2027, 3, 13),
            count=3,
        ),
        start_time=time(9, 0),
        agenda=[AgendaItem(title="Session", minutes=60)],
    )

    occurrences = expand(
        series,
        [SkipException(date=date(2027, 3, 14), action="skip")],
    )

    assert [item.date for item in occurrences] == [
        date(2027, 3, 13),
        date(2027, 3, 15),
    ]
    assert [item.start.isoformat() for item in occurrences] == [
        "2027-03-13T09:00:00-05:00",
        "2027-03-15T09:00:00-04:00",
    ]


def test_kelas_web_dasar_move_matches_six_occurrence_contract() -> None:
    series = SeriesDef.model_validate(_series_values())
    moved = MoveException(
        date=date(2027, 2, 6),
        action="move",
        to=datetime.fromisoformat("2027-02-07T09:00:00+08:00"),
    )

    occurrences = expand(series, [moved])

    assert [item.model_dump(mode="json") for item in occurrences] == [
        {
            "date": "2027-01-09",
            "start": "2027-01-09T09:00:00+08:00",
            "end": "2027-01-09T11:30:00+08:00",
            "moved_from": None,
        },
        {
            "date": "2027-01-16",
            "start": "2027-01-16T09:00:00+08:00",
            "end": "2027-01-16T11:30:00+08:00",
            "moved_from": None,
        },
        {
            "date": "2027-01-23",
            "start": "2027-01-23T09:00:00+08:00",
            "end": "2027-01-23T11:30:00+08:00",
            "moved_from": None,
        },
        {
            "date": "2027-01-30",
            "start": "2027-01-30T09:00:00+08:00",
            "end": "2027-01-30T11:30:00+08:00",
            "moved_from": None,
        },
        {
            "date": "2027-02-07",
            "start": "2027-02-07T09:00:00+08:00",
            "end": "2027-02-07T11:30:00+08:00",
            "moved_from": "2027-02-06",
        },
        {
            "date": "2027-02-13",
            "start": "2027-02-13T09:00:00+08:00",
            "end": "2027-02-13T11:30:00+08:00",
            "moved_from": None,
        },
    ]


def test_expand_rejects_a_move_that_collides_with_an_occurrence_date() -> None:
    series = SeriesDef.model_validate(_series_values())
    moved = MoveException(
        date=date(2027, 2, 6),
        action="move",
        to=datetime.fromisoformat("2027-02-13T09:00:00+08:00"),
    )

    with pytest.raises(ValueError, match="unique dates"):
        expand(series, [moved])


def _series_values() -> dict[str, object]:
    return {
        "slug": "kelas-web-dasar",
        "title": "Kelas Web Dasar",
        "timezone": "Asia/Makassar",
        "location": "Ruang Lab Komputer 2, Gedung C lantai 2, ITNR",
        "recurrence": {
            "freq": "weekly",
            "interval": 1,
            "weekdays": ["sat"],
            "start_date": "2027-01-09",
            "until": None,
            "count": 6,
        },
        "start_time": "09:00",
        "agenda": [
            {"title": "Check-in dan setup laptop", "minutes": 15, "min_minutes": 10},
            {"title": "Review PR minggu lalu", "minutes": 15, "min_minutes": 10},
            {"title": "Materi", "minutes": 45, "min_minutes": 35},
            {"title": "Istirahat", "minutes": 15, "min_minutes": 10},
            {"title": "Hands-on dengan mentor", "minutes": 45, "min_minutes": 35},
            {"title": "Penjelasan PR dan penutup", "minutes": 15, "min_minutes": 10},
        ],
        "reminders": [
            {"template": "reminder_day_before", "before_minutes": 1440},
            {"template": "reminder_hour_before", "before_minutes": 60},
        ],
    }
