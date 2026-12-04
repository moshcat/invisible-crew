from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import date, datetime, timezone
from typing import Literal, Protocol, cast
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Request, Response
from icalendar import Calendar, Event
from pydantic import BaseModel, ConfigDict, Field

from invisible_crew.auth import OrganizerGuard, require_role
from invisible_crew.clock import Clock
from invisible_crew.config import Settings
from invisible_crew.crew import Crew
from invisible_crew.errors import ApiError
from invisible_crew.models.series import SeriesDef
from invisible_crew.schedule import expand
from invisible_crew.store import Store
from invisible_crew.timeline_service import TimelineService, _Program


_LESSONS_TABLE = """
CREATE TABLE IF NOT EXISTS lessons (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL
)
"""


class _DepsLike(Protocol):
    settings: Settings
    crew: Crew
    clock: Clock
    store: Store


@dataclass(frozen=True, slots=True)
class CalendarItem:
    uid_key: str
    title: str
    start: datetime
    end: datetime
    location: str


@dataclass(frozen=True, slots=True)
class _EventData:
    slug: str
    kind: Literal["series", "program"]
    title: str
    tz: ZoneInfo
    items: list[CalendarItem]


class LessonIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1, max_length=1000)


class ArchiveService:
    def __init__(self, store: Store, clock: Clock, crew: Crew) -> None:
        self.store = store
        self.clock = clock
        self.crew = crew
        self.timeline = TimelineService(store, clock)
        self.store.execute(_LESSONS_TABLE)

    def load_event(self, slug: str) -> _EventData:
        row = self.store.fetch_one(
            "SELECT kind, status, json FROM events WHERE slug = ?",
            (slug,),
        )
        if row is None:
            raise ApiError(404, "not_found", {"resource": "event"})
        kind = cast(Literal["series", "program"], row["kind"])
        if kind == "series":
            series = SeriesDef.model_validate_json(row["json"])
            occurrences = expand(series, self.timeline._load_exceptions(slug))
            items = [
                CalendarItem(
                    uid_key=(occurrence.moved_from or occurrence.date).strftime("%Y%m%d"),
                    title=series.title,
                    start=occurrence.start,
                    end=occurrence.end,
                    location=series.location,
                )
                for occurrence in occurrences
            ]
            return _EventData(slug, kind, series.title, ZoneInfo(series.timezone), items)

        program = _Program.model_validate_json(row["json"])
        if row["status"] == "draft" or program.status == "draft":
            raise ApiError(404, "not_found", {"resource": "event"})
        tz = ZoneInfo(program.timezone)
        items = []
        for session in sorted(
            (session for phase in program.phases for session in phase.sessions),
            key=lambda session: session.start,
        ):
            start, end = session.start, session.end
            record = self.timeline._load_delay(slug, start.astimezone(tz).date())
            if record is not None:
                override = next((item for item in record.sessions if item.id == session.id), None)
                if override is not None:
                    start, end = override.start, override.end
            items.append(
                CalendarItem(
                    uid_key=session.id,
                    title=session.title,
                    start=start,
                    end=end,
                    location=session.location,
                )
            )
        return _EventData(slug, kind, program.title, tz, items)

    def calendar(self, slug: str) -> bytes:
        event = self.load_event(slug)
        calendar = Calendar()
        calendar.add("prodid", f"-//invisible-crew//{self.crew.name}//EN")
        calendar.add("version", "2.0")
        calendar.add("x-wr-calname", event.title)
        calendar.add("x-wr-timezone", event.tz.key)
        stamp = self.clock.now().astimezone(timezone.utc)
        for item in event.items:
            entry = Event()
            entry.add("uid", f"{slug}-{item.uid_key}@{self.crew.name}")
            entry.add("dtstamp", stamp)
            entry.add("dtstart", item.start.astimezone(event.tz))
            entry.add("dtend", item.end.astimezone(event.tz))
            entry.add("summary", item.title)
            if item.location:
                entry.add("location", item.location)
            calendar.add_component(entry)
        return calendar.to_ical()

    def recap(self, slug: str) -> dict[str, object]:
        event = self.load_event(slug)
        now = self.clock.now()
        days: dict[date, datetime] = {}
        for item in event.items:
            day = item.start.astimezone(event.tz).date()
            days[day] = max(days.get(day, item.end), item.end)
        held = sorted(day for day, last_end in days.items() if last_end <= now)
        by_date = [
            {
                "date": day,
                "checkins": 0,
                "delay_minutes": self._delay_minutes(slug, day),
            }
            for day in held
        ]
        return {
            "slug": slug,
            "held": len(held),
            "upcoming": len(days) - len(held),
            "attendees_unique": 0,
            "checkins_total": 0,
            "checkins_avg": 0.0,
            "returning_rate": 0.0,
            "by_date": by_date,
            "lessons": self.lessons(slug),
        }

    def lessons(self, slug: str) -> list[dict[str, object]]:
        rows = self.store.fetch_all(
            "SELECT id, text, created_at FROM lessons WHERE slug = ? ORDER BY created_at",
            (slug,),
        )
        return [
            {"id": row["id"], "text": row["text"], "created_at": datetime.fromisoformat(row["created_at"])}
            for row in rows
        ]

    def add_lesson(self, slug: str, text: str) -> dict[str, object]:
        self.load_event(slug)
        lesson_id = f"les_{secrets.token_urlsafe(9)}"
        created_at = self.clock.now()
        self.store.execute(
            "INSERT INTO lessons (id, slug, text, created_at) VALUES (?, ?, ?, ?)",
            (lesson_id, slug, text, created_at.isoformat()),
        )
        return {"id": lesson_id, "text": text, "created_at": created_at}

    def _delay_minutes(self, slug: str, day: date) -> int:
        record = self.timeline._load_delay(slug, day)
        return 0 if record is None else record.minutes


def _service(request: Request) -> ArchiveService:
    current = getattr(request.app.state, "archive_service", None)
    if isinstance(current, ArchiveService):
        return current
    deps = cast(_DepsLike, request.app.state.deps)
    service = ArchiveService(deps.store, deps.clock, deps.crew)
    request.app.state.archive_service = service
    return service


def _require_organizer(request: Request) -> None:
    deps = cast(_DepsLike, request.app.state.deps)
    OrganizerGuard(deps.settings.organizer_token)(request)


router = APIRouter()


@router.get(
    "/events/{slug}/calendar.ics",
    dependencies=[Depends(require_role("herald"))],
)
def get_calendar(
    slug: str,
    request: Request,
    lang: Literal["id", "en"] | None = Query(default=None),
) -> Response:
    body = _service(request).calendar(slug)
    headers = {"Cache-Control": "no-store"}
    if lang is not None:
        headers["Content-Language"] = lang
    return Response(content=body, media_type="text/calendar; charset=utf-8", headers=headers)


@router.get(
    "/events/{slug}/recap",
    dependencies=[Depends(_require_organizer), Depends(require_role("archivist"))],
)
def get_recap(slug: str, request: Request) -> dict[str, object]:
    return _service(request).recap(slug)


@router.post(
    "/events/{slug}/lessons",
    status_code=201,
    dependencies=[Depends(_require_organizer), Depends(require_role("archivist"))],
)
def post_lesson(slug: str, body: LessonIn, request: Request) -> dict[str, object]:
    return _service(request).add_lesson(slug, body.text)


__all__ = ["ArchiveService", "CalendarItem", "router"]
