from __future__ import annotations

import hashlib
import json
import sqlite3
from collections.abc import Mapping
from datetime import date, datetime, timedelta
from typing import Literal, Protocol, cast
from uuid import uuid4

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field

from invisible_crew.auth import OrganizerGuard
from invisible_crew.clock import Clock
from invisible_crew.config import Settings
from invisible_crew.crew import Crew
from invisible_crew.delay import Plan, SessionLike, plan_compress, plan_shift
from invisible_crew.errors import ApiError
from invisible_crew.herald import HeraldService
from invisible_crew.models.series import SeriesDef
from invisible_crew.schedule import derive_min_minutes
from invisible_crew.store import Store
from invisible_crew.timeline_service import TimelineService


class DelayPreviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    minutes: int = Field(ge=1, le=240, strict=True)


class DelayApplyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    plan: Literal["shift", "compress"]


class _DelaySession(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    title: str
    start: datetime
    end: datetime
    min_minutes: int = Field(ge=1)
    location: str


class _PlannedSession(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    start: datetime
    end: datetime


class _StoredPlan(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sessions: list[_PlannedSession]
    ends_at: datetime | None
    overrun_minutes: int


class _StoredPreview(BaseModel):
    model_config = ConfigDict(extra="forbid")

    minutes: int
    expires_at: datetime
    date: date
    remaining: list[_DelaySession]
    shift: _StoredPlan
    compress: _StoredPlan


class _ProgramDelaySession(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    min_minutes: int = Field(ge=1)


class _ProgramDelayPhase(BaseModel):
    model_config = ConfigDict(extra="ignore")

    sessions: list[_ProgramDelaySession]


class _ProgramDelayData(BaseModel):
    model_config = ConfigDict(extra="ignore")

    phases: list[_ProgramDelayPhase]


class _DepsLike(Protocol):
    settings: Settings
    crew: Crew
    clock: Clock
    store: Store


class DelayService:
    def __init__(self, store: Store, crew: Crew, clock: Clock) -> None:
        self.store = store
        self.crew = crew
        self.clock = clock
        self.timeline = TimelineService(store, clock)
        self.herald = HeraldService(crew)

    def preview(self, slug: str, minutes: int) -> dict[str, object]:
        event_row = self._event_row(slug)
        self._ensure_confirmed(event_row)
        timeline = self.timeline.get_today(slug)
        status = timeline["status"]
        if status == "none":
            details = (
                {"next_date": cast(date, timeline["next_date"]).isoformat()}
                if timeline["next_date"] is not None
                else None
            )
            raise ApiError(409, "no_event_today", details)
        if status == "ended":
            raise ApiError(409, "event_ended")

        remaining = self._remaining_sessions(event_row, timeline)
        shift = _stored_plan(plan_shift(remaining, minutes))
        compress = _stored_plan(plan_compress(remaining, minutes))
        created_at = cast(datetime, timeline["now"])
        preview = _StoredPreview(
            minutes=minutes,
            expires_at=created_at + timedelta(minutes=10),
            date=cast(date, timeline["date"]),
            remaining=remaining,
            shift=shift,
            compress=compress,
        )
        timeline_hash = _timeline_hash(remaining)
        self.store.execute(
            "INSERT INTO delay_previews(slug, created_at, timeline_hash, json) "
            "VALUES (?, ?, ?, ?) "
            "ON CONFLICT(slug) DO UPDATE SET "
            "created_at = excluded.created_at, "
            "timeline_hash = excluded.timeline_hash, json = excluded.json",
            (
                slug,
                created_at.isoformat(),
                timeline_hash,
                preview.model_dump_json(),
            ),
        )
        return _preview_payload(preview)

    def apply(
        self,
        slug: str,
        plan_name: Literal["shift", "compress"],
        locale: str | None = None,
    ) -> dict[str, object]:
        preview_row = self.store.fetch_one(
            "SELECT created_at, timeline_hash, json FROM delay_previews WHERE slug = ?",
            (slug,),
        )
        if preview_row is None:
            raise ApiError(409, "no_pending_delay")

        created_at = datetime.fromisoformat(preview_row["created_at"])
        if self.clock.now() >= created_at + timedelta(minutes=10):
            self.store.execute("DELETE FROM delay_previews WHERE slug = ?", (slug,))
            raise ApiError(409, "no_pending_delay")

        preview = _StoredPreview.model_validate_json(preview_row["json"])
        event_row = self._event_row(slug)
        self._ensure_confirmed(event_row)
        timeline = self.timeline.get_today(slug)
        current_remaining = self._remaining_sessions(event_row, timeline)
        if _timeline_hash(current_remaining) != preview_row["timeline_hash"]:
            raise ApiError(409, "delay_preview_stale")

        plan = preview.shift if plan_name == "shift" else preview.compress
        if plan.ends_at is None:
            raise RuntimeError("a delay plan must have an end time")
        applied_at = cast(datetime, timeline["now"])
        contexts = self.herald.delay_context(
            title=cast(str, timeline["title"]),
            timezone_name=cast(str, timeline["timezone"]),
            delay_minutes=preview.minutes,
            first_session_title=preview.remaining[0].title,
            first_session_start=plan.sessions[0].start,
            ends_at=plan.ends_at,
            overrun_minutes=plan.overrun_minutes,
        )
        notice_texts = self.herald.render_all("delay_notice", contexts)
        announcement_id = _new_id("an")
        reminders_rescheduled = self._persist_apply(
            slug=slug,
            occurrence_date=preview.date,
            preview=preview,
            plan=plan,
            plan_name=plan_name,
            applied_at=applied_at,
            announcement_id=announcement_id,
            notice_texts=notice_texts,
        )

        applied_timeline = self.timeline.get_today(slug)
        planned_ids = {session.id for session in plan.sessions}
        sessions = [
            session
            for session in cast(list[dict[str, object]], applied_timeline["sessions"])
            if session["id"] in planned_ids
        ]
        return {
            "applied": {
                "minutes": preview.minutes,
                "plan": plan_name,
                "applied_at": applied_at,
            },
            "sessions": sessions,
            "reminders_rescheduled": reminders_rescheduled,
            "notice": {
                "template": "delay_notice",
                "text": notice_texts[locale or self.crew.default_locale],
                "announcement_id": announcement_id,
            },
        }

    def _persist_apply(
        self,
        *,
        slug: str,
        occurrence_date: date,
        preview: _StoredPreview,
        plan: _StoredPlan,
        plan_name: Literal["shift", "compress"],
        applied_at: datetime,
        announcement_id: str,
        notice_texts: Mapping[str, str],
    ) -> int:
        record = {
            "minutes": preview.minutes,
            "plan": plan_name,
            "applied_at": applied_at.isoformat(),
            "sessions": [
                session.model_dump(mode="json") for session in plan.sessions
            ],
        }
        offset = plan.sessions[0].start - preview.remaining[0].start
        with self.store.transaction() as connection:
            connection.execute(
                "INSERT INTO delay_records(slug, date, json) VALUES (?, ?, ?) "
                "ON CONFLICT(slug, date) DO UPDATE SET json = excluded.json",
                (slug, occurrence_date.isoformat(), json.dumps(record)),
            )
            reminders_rescheduled = _reschedule_reminders(
                connection,
                slug,
                occurrence_date,
                offset,
            )
            connection.execute(
                "INSERT INTO announcements"
                "(id, slug, kind, template, sent_at, texts, dedupe_key) "
                "VALUES (?, ?, 'notice', 'delay_notice', ?, ?, ?)",
                (
                    announcement_id,
                    slug,
                    applied_at.isoformat(),
                    json.dumps(notice_texts, ensure_ascii=False, sort_keys=True),
                    f"delay:{announcement_id}",
                ),
            )
            connection.execute("DELETE FROM delay_previews WHERE slug = ?", (slug,))
        return reminders_rescheduled

    def _event_row(self, slug: str) -> sqlite3.Row:
        row = self.store.fetch_one(
            "SELECT kind, status, json FROM events WHERE slug = ?",
            (slug,),
        )
        if row is None:
            raise ApiError(404, "not_found", {"resource": "event"})
        return row

    @staticmethod
    def _ensure_confirmed(event_row: sqlite3.Row) -> None:
        if event_row["kind"] == "program" and event_row["status"] == "draft":
            raise ApiError(409, "program_not_confirmed")

    def _remaining_sessions(
        self,
        event_row: sqlite3.Row,
        timeline: dict[str, object],
    ) -> list[_DelaySession]:
        minima = self._minimums(event_row)
        now = cast(datetime, timeline["now"])
        sessions = [
            _DelaySession.model_validate(
                {
                    **session,
                    "min_minutes": minima[cast(str, session["id"])],
                }
            )
            for session in cast(list[dict[str, object]], timeline["sessions"])
        ]
        return [session for session in sessions if session.end > now]

    def _minimums(self, event_row: sqlite3.Row) -> dict[str, int]:
        if event_row["kind"] == "series":
            series = SeriesDef.model_validate_json(event_row["json"])
            return {
                f"a_{index}": (
                    item.min_minutes
                    if item.min_minutes is not None
                    else derive_min_minutes(
                        item.minutes,
                        self.crew.timeline.compress_min,
                        self.crew.timeline.unit,
                    )
                )
                for index, item in enumerate(series.agenda)
            }

        program = _ProgramDelayData.model_validate_json(event_row["json"])
        return {
            session.id: session.min_minutes
            for phase in program.phases
            for session in phase.sessions
        }


def _stored_plan(plan: Plan) -> _StoredPlan:
    return _StoredPlan(
        sessions=[
            _PlannedSession(id=session.id, start=session.start, end=session.end)
            for session in plan.sessions
        ],
        ends_at=plan.ends_at,
        overrun_minutes=plan.overrun_minutes,
    )


def _timeline_hash(sessions: list[_DelaySession]) -> str:
    payload = [
        {
            "id": session.id,
            "start": session.start.isoformat(),
            "end": session.end.isoformat(),
        }
        for session in sessions
    ]
    serialized = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


def _preview_payload(preview: _StoredPreview) -> dict[str, object]:
    return {
        "minutes": preview.minutes,
        "expires_at": preview.expires_at,
        "remaining": [
            session.model_dump(exclude={"location"}) for session in preview.remaining
        ],
        "shift": preview.shift.model_dump(),
        "compress": preview.compress.model_dump(),
    }


def _reschedule_reminders(
    connection: sqlite3.Connection,
    slug: str,
    occurrence_date: date,
    offset: timedelta,
) -> int:
    rows = connection.execute(
        "SELECT id, send_at FROM reminders "
        "WHERE slug = ? AND occurrence_date = ? AND state = 'pending'",
        (slug, occurrence_date.isoformat()),
    ).fetchall()
    for row in rows:
        send_at = datetime.fromisoformat(row["send_at"]) + offset
        connection.execute(
            "UPDATE reminders SET send_at = ? WHERE id = ? AND state = 'pending'",
            (send_at.isoformat(), row["id"]),
        )
    return len(rows)


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid4().hex[:8]}"


def _service(request: Request) -> DelayService:
    deps = cast(_DepsLike, request.app.state.deps)
    return DelayService(deps.store, deps.crew, deps.clock)


def _require_organizer(request: Request) -> None:
    deps = cast(_DepsLike, request.app.state.deps)
    OrganizerGuard(deps.settings.organizer_token)(request)


router = APIRouter()


@router.post("/events/{slug}/delay", dependencies=[Depends(_require_organizer)])
def preview_delay(
    slug: str,
    payload: DelayPreviewRequest,
    request: Request,
) -> dict[str, object]:
    return _service(request).preview(slug, payload.minutes)


@router.post(
    "/events/{slug}/delay/apply",
    dependencies=[Depends(_require_organizer)],
)
def apply_delay(
    slug: str,
    payload: DelayApplyRequest,
    request: Request,
) -> dict[str, object]:
    return _service(request).apply(slug, payload.plan, request.state.locale)
