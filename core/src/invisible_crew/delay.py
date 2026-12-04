from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Protocol, Sequence, TypeVar


class SessionLike(Protocol):
    id: str
    start: datetime
    end: datetime
    min_minutes: int


SessionT = TypeVar("SessionT", bound=SessionLike)


@dataclass(frozen=True, slots=True)
class PlannedSession:
    id: str
    start: datetime
    end: datetime


@dataclass(frozen=True, slots=True)
class Plan:
    sessions: list[PlannedSession]
    ends_at: datetime | None
    overrun_minutes: int


def remaining_sessions(
    sessions: Sequence[SessionT],
    now: datetime,
) -> list[SessionT]:
    return [session for session in sessions if session.end > now]


def plan_shift(remaining: Sequence[SessionLike], minutes: int) -> Plan:
    _validate_delay(minutes)
    offset = timedelta(minutes=minutes)
    sessions = [
        PlannedSession(
            id=session.id,
            start=session.start + offset,
            end=session.end + offset,
        )
        for session in remaining
    ]
    return Plan(
        sessions=sessions,
        ends_at=sessions[-1].end if sessions else None,
        overrun_minutes=minutes,
    )


def plan_compress(remaining: Sequence[SessionLike], minutes: int) -> Plan:
    _validate_delay(minutes)

    lengths = [_length_minutes(session) for session in remaining]
    slacks = [
        _session_slack(session, length)
        for session, length in zip(remaining, lengths, strict=True)
    ]
    total_cut = min(minutes, sum(slacks))
    cuts = _cuts_in_order(slacks, total_cut)

    delay = timedelta(minutes=minutes)
    cut_before = 0
    sessions: list[PlannedSession] = []
    for session, length, cut in zip(remaining, lengths, cuts, strict=True):
        start = session.start + delay - timedelta(minutes=cut_before)
        end = start + timedelta(minutes=length - cut)
        sessions.append(PlannedSession(id=session.id, start=start, end=end))
        cut_before += cut

    return Plan(
        sessions=sessions,
        ends_at=sessions[-1].end if sessions else None,
        overrun_minutes=minutes - total_cut,
    )


def _validate_delay(minutes: int) -> None:
    if minutes < 0:
        raise ValueError("delay minutes must not be negative")


def _length_minutes(session: SessionLike) -> int:
    duration = session.end - session.start
    minute = timedelta(minutes=1)
    if duration <= timedelta(0) or duration % minute != timedelta(0):
        raise ValueError("session length must be a positive whole number of minutes")
    return duration // minute


def _session_slack(session: SessionLike, length: int) -> int:
    if not 0 < session.min_minutes <= length:
        raise ValueError("min_minutes must be positive and at most session length")
    return length - session.min_minutes


def _cuts_in_order(slacks: Sequence[int], total_cut: int) -> list[int]:
    left = total_cut
    cuts: list[int] = []
    for slack in slacks:
        cut = min(left, slack)
        cuts.append(cut)
        left -= cut
    return cuts
