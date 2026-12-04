from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from invisible_crew.delay import plan_compress, plan_shift, remaining_sessions


@dataclass(frozen=True, slots=True)
class Session:
    id: str
    start: datetime
    end: datetime
    min_minutes: int


def _at(value: str) -> datetime:
    return datetime.fromisoformat(value)


def _debate_remaining() -> list[Session]:
    return [
        Session(
            id="s_7",
            start=_at("2026-12-10T14:25:00+08:00"),
            end=_at("2026-12-10T14:55:00+08:00"),
            min_minutes=25,
        ),
        Session(
            id="s_8",
            start=_at("2026-12-10T14:55:00+08:00"),
            end=_at("2026-12-10T15:30:00+08:00"),
            min_minutes=30,
        ),
        Session(
            id="s_9",
            start=_at("2026-12-10T15:30:00+08:00"),
            end=_at("2026-12-10T15:40:00+08:00"),
            min_minutes=10,
        ),
        Session(
            id="s_10",
            start=_at("2026-12-10T15:40:00+08:00"),
            end=_at("2026-12-10T16:00:00+08:00"),
            min_minutes=15,
        ),
    ]


def test_rundown_debat_delay_contract_example() -> None:
    now = _at("2026-12-10T14:25:00+08:00")
    ended = Session(
        id="s_6",
        start=_at("2026-12-10T14:15:00+08:00"),
        end=now,
        min_minutes=10,
    )
    remaining = remaining_sessions([ended, *_debate_remaining()], now)

    assert [session.id for session in remaining] == ["s_7", "s_8", "s_9", "s_10"]

    shift = plan_shift(remaining, 15)
    assert [
        (session.id, session.start.isoformat(), session.end.isoformat())
        for session in shift.sessions
    ] == [
        ("s_7", "2026-12-10T14:40:00+08:00", "2026-12-10T15:10:00+08:00"),
        ("s_8", "2026-12-10T15:10:00+08:00", "2026-12-10T15:45:00+08:00"),
        ("s_9", "2026-12-10T15:45:00+08:00", "2026-12-10T15:55:00+08:00"),
        ("s_10", "2026-12-10T15:55:00+08:00", "2026-12-10T16:15:00+08:00"),
    ]
    assert shift.ends_at == _at("2026-12-10T16:15:00+08:00")
    assert shift.overrun_minutes == 15

    compress = plan_compress(remaining, 15)
    assert [
        (session.id, session.start.isoformat(), session.end.isoformat())
        for session in compress.sessions
    ] == [
        ("s_7", "2026-12-10T14:40:00+08:00", "2026-12-10T15:05:00+08:00"),
        ("s_8", "2026-12-10T15:05:00+08:00", "2026-12-10T15:35:00+08:00"),
        ("s_9", "2026-12-10T15:35:00+08:00", "2026-12-10T15:45:00+08:00"),
        ("s_10", "2026-12-10T15:45:00+08:00", "2026-12-10T16:00:00+08:00"),
    ]
    assert compress.ends_at == _at("2026-12-10T16:00:00+08:00")
    assert compress.overrun_minutes == 0


def test_compress_keeps_fixed_length_session_and_reports_unabsorbed_delay() -> None:
    remaining = [
        Session(
            id="flexible",
            start=_at("2027-01-01T09:00:00+08:00"),
            end=_at("2027-01-01T09:10:00+08:00"),
            min_minutes=5,
        ),
        Session(
            id="fixed",
            start=_at("2027-01-01T09:10:00+08:00"),
            end=_at("2027-01-01T09:20:00+08:00"),
            min_minutes=10,
        ),
    ]

    plan = plan_compress(remaining, 8)

    assert plan.sessions[0].end - plan.sessions[0].start == timedelta(minutes=5)
    assert plan.sessions[1].end - plan.sessions[1].start == timedelta(minutes=10)
    assert plan.ends_at == _at("2027-01-01T09:23:00+08:00")
    assert plan.overrun_minutes == 3
