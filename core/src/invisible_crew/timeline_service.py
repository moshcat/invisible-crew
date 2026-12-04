from __future__ import annotations

import json
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta
from typing import Literal, Protocol, cast
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, ConfigDict

from invisible_crew.clock import Clock
from invisible_crew.errors import ApiError
from invisible_crew.models.series import (
    MoveException,
    SeriesDef,
    SeriesException,
    SkipException,
)
from invisible_crew.schedule import expand
from invisible_crew.store import Store


SessionState = Literal["done", "live", "upcoming"]
TimelineStatus = Literal["none", "upcoming", "live", "ended"]


class _ProgramSession(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    title: str
    start: datetime
    end: datetime
    location: str


class _ProgramPhase(BaseModel):
    model_config = ConfigDict(extra="ignore")

    sessions: list[_ProgramSession]


class _Program(BaseModel):
    model_config = ConfigDict(extra="ignore")

    slug: str
    title: str
    timezone: str
    status: Literal["draft", "confirmed"]
    phases: list[_ProgramPhase]


class _SessionOverride(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    start: datetime
    end: datetime


class _DelayRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    minutes: int
    plan: Literal["shift", "compress"]
    applied_at: datetime
    sessions: list[_SessionOverride]


@dataclass(frozen=True, slots=True)
class _TimelineSession:
    id: str
    title: str
    start: datetime
    end: datetime
    location: str


class _DepsLike(Protocol):
    clock: Clock
    store: Store


class TimelineService:
    def __init__(self, store: Store, clock: Clock) -> None:
        self.store = store
        self.clock = clock

    def get_today(self, slug: str) -> dict[str, object]:
        row = self.store.fetch_one(
            "SELECT kind, status, json FROM events WHERE slug = ?",
            (slug,),
        )
        if row is None:
            raise _event_not_found()

        kind = cast(Literal["series", "program"], row["kind"])
        if kind == "program" and row["status"] == "draft":
            raise _event_not_found()

        if kind == "series":
            event = SeriesDef.model_validate_json(row["json"])
            timezone = ZoneInfo(event.timezone)
            now = self.clock.now().astimezone(timezone)
            today = now.date()
            sessions, next_date = self._series_sessions(event, today)
            title = event.title
        else:
            event = _Program.model_validate_json(row["json"])
            if event.status == "draft":
                raise _event_not_found()
            timezone = ZoneInfo(event.timezone)
            now = self.clock.now().astimezone(timezone)
            today = now.date()
            sessions, next_date = self._program_sessions(event, today, timezone)
            title = event.title

        delay_record = self._load_delay(slug, today)
        if delay_record is not None:
            sessions = _apply_delay(sessions, delay_record)

        session_payloads = [_session_payload(session, now) for session in sessions]
        states = [cast(SessionState, session["state"]) for session in session_payloads]
        return {
            "slug": slug,
            "kind": kind,
            "title": title,
            "timezone": timezone.key,
            "date": today,
            "now": now,
            "status": _timeline_status(states),
            "sessions": session_payloads,
            "delay": _delay_payload(delay_record),
            "next_date": next_date,
        }

    def _series_sessions(
        self,
        series: SeriesDef,
        today: date,
    ) -> tuple[list[_TimelineSession], date | None]:
        occurrences = expand(series, self._load_exceptions(series.slug))
        occurrence = next((item for item in occurrences if item.date == today), None)
        next_date = next((item.date for item in occurrences if item.date > today), None)
        if occurrence is None:
            return [], next_date

        sessions: list[_TimelineSession] = []
        start = occurrence.start
        for index, item in enumerate(series.agenda):
            end = start + timedelta(minutes=item.minutes)
            sessions.append(
                _TimelineSession(
                    id=f"a_{index}",
                    title=item.title,
                    start=start,
                    end=end,
                    location=series.location,
                )
            )
            start = end
        return sessions, next_date

    def _program_sessions(
        self,
        program: _Program,
        today: date,
        timezone: ZoneInfo,
    ) -> tuple[list[_TimelineSession], date | None]:
        all_sessions = sorted(
            (session for phase in program.phases for session in phase.sessions),
            key=lambda session: session.start,
        )
        sessions = [
            _TimelineSession(
                id=session.id,
                title=session.title,
                start=session.start,
                end=session.end,
                location=session.location,
            )
            for session in all_sessions
            if session.start.astimezone(timezone).date() == today
        ]
        next_date = next(
            (
                session.start.astimezone(timezone).date()
                for session in all_sessions
                if session.start.astimezone(timezone).date() > today
            ),
            None,
        )
        return sessions, next_date

    def _load_exceptions(self, slug: str) -> list[SeriesException]:
        rows = self.store.fetch_all(
            "SELECT json FROM exceptions WHERE slug = ? ORDER BY date",
            (slug,),
        )
        exceptions: list[SeriesException] = []
        for row in rows:
            value = cast(dict[str, object], json.loads(row["json"]))
            model = MoveException if value.get("action") == "move" else SkipException
            exceptions.append(model.model_validate(value))
        return exceptions

    def _load_delay(self, slug: str, today: date) -> _DelayRecord | None:
        row = self.store.fetch_one(
            "SELECT json FROM delay_records WHERE slug = ? AND date = ?",
            (slug, today.isoformat()),
        )
        if row is None:
            return None
        return _DelayRecord.model_validate_json(row["json"])


def _apply_delay(
    sessions: list[_TimelineSession],
    record: _DelayRecord,
) -> list[_TimelineSession]:
    overrides = {item.id: item for item in record.sessions}
    return [
        replace(
            session,
            start=overrides[session.id].start,
            end=overrides[session.id].end,
        )
        if session.id in overrides
        else session
        for session in sessions
    ]


def _session_payload(
    session: _TimelineSession,
    now: datetime,
) -> dict[str, object]:
    state: SessionState
    if session.end <= now:
        state = "done"
    elif session.start <= now:
        state = "live"
    else:
        state = "upcoming"
    return {
        "id": session.id,
        "title": session.title,
        "start": session.start,
        "end": session.end,
        "location": session.location,
        "state": state,
    }


def _timeline_status(states: list[SessionState]) -> TimelineStatus:
    if not states:
        return "none"
    if "live" in states:
        return "live"
    if all(state == "done" for state in states):
        return "ended"
    return "upcoming"


def _delay_payload(record: _DelayRecord | None) -> dict[str, object] | None:
    if record is None:
        return None
    return {
        "minutes": record.minutes,
        "plan": record.plan,
        "applied_at": record.applied_at,
    }


def _event_not_found() -> ApiError:
    return ApiError(
        404,
        "not_found",
        {"resource": "event"},
        headers={"Cache-Control": "no-store"},
    )


def _service(request: Request) -> TimelineService:
    deps = cast(_DepsLike, request.app.state.deps)
    return TimelineService(deps.store, deps.clock)


router = APIRouter()


@router.get("/events/{slug}/today")
def get_today(slug: str, request: Request, response: Response) -> dict[str, object]:
    response.headers["Cache-Control"] = "no-store"
    return _service(request).get_today(slug)
