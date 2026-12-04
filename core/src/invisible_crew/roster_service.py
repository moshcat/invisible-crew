from __future__ import annotations

from collections import Counter
from datetime import date, timedelta
from typing import Protocol, cast
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Request

from invisible_crew.auth import require_kind, require_role
from invisible_crew.clock import Clock
from invisible_crew.crew import Crew
from invisible_crew.errors import ApiError
from invisible_crew.models.roster import Assignment, Roster, RosterResponse
from invisible_crew.models.series import SeriesDef
from invisible_crew.roster import is_balanced
from invisible_crew.store import Store


class _DepsLike(Protocol):
    crew: Crew
    clock: Clock
    store: Store


class RosterService:
    def __init__(self, store: Store, crew: Crew, clock: Clock) -> None:
        self.store = store
        self.crew = crew
        self.clock = clock

    def get(
        self,
        slug: str,
        frm: date | None = None,
        to: date | None = None,
    ) -> RosterResponse:
        series = self._load_series(slug)
        window_start = frm
        if window_start is None:
            window_start = self.clock.now().astimezone(ZoneInfo(series.timezone)).date()
        window_end = to if to is not None else window_start + timedelta(days=90)
        if window_end < window_start:
            raise _window_error("to", "invalid")
        if (window_end - window_start).days > 366:
            raise _window_error("to", "out_of_range")

        roster = self._load_roster(slug)
        if roster is None:
            return RosterResponse(
                role=self._configured_role(),
                members=[],
                assignments=[],
                counts={},
                balanced=True,
            )

        rows = self.store.fetch_all(
            "SELECT date, member_id, swapped FROM assignments "
            "WHERE slug = ? ORDER BY date",
            (slug,),
        )
        all_assignments = [
            Assignment(
                date=date.fromisoformat(row["date"]),
                member_id=row["member_id"],
                swapped=bool(row["swapped"]),
            )
            for row in rows
        ]
        counts = Counter[str]({member.id: 0 for member in roster.members})
        for assignment in all_assignments:
            if assignment.member_id in counts:
                counts[cast(str, assignment.member_id)] += 1
        assignments = [
            assignment
            for assignment in all_assignments
            if window_start <= assignment.date <= window_end
        ]
        count_map = dict(counts)
        return RosterResponse(
            role=roster.role,
            members=roster.members,
            assignments=assignments,
            counts=count_map,
            balanced=is_balanced(count_map),
        )

    def _load_series(self, slug: str) -> SeriesDef:
        row = self.store.fetch_one(
            "SELECT kind, json FROM events WHERE slug = ?",
            (slug,),
        )
        if row is None or row["kind"] != "series":
            raise ApiError(404, "not_found", {"resource": "series"})
        return SeriesDef.model_validate_json(row["json"])

    def _load_roster(self, slug: str) -> Roster | None:
        row = self.store.fetch_one("SELECT json FROM roster WHERE slug = ?", (slug,))
        if row is None:
            return None
        return Roster.model_validate_json(row["json"])

    def _configured_role(self) -> str:
        plugin = next((item for item in self.crew.plugins if item.id == "roster"), None)
        if plugin is None:
            return "member"
        role = plugin.config.get("role")
        return role if isinstance(role, str) and role else "member"


def _service(request: Request) -> RosterService:
    deps = cast(_DepsLike, request.app.state.deps)
    return RosterService(deps.store, deps.crew, deps.clock)


router = APIRouter(
    dependencies=[Depends(require_kind("series")), Depends(require_role("roster"))]
)


@router.get("/series/{slug}/roster", response_model=RosterResponse)
def get_roster(
    slug: str,
    request: Request,
    frm: date | None = Query(default=None, alias="from"),
    to: date | None = Query(default=None),
) -> RosterResponse:
    return _service(request).get(slug, frm, to)


def _window_error(path: str, code: str) -> ApiError:
    return ApiError(
        422,
        "validation_failed",
        {"fields": [{"path": path, "code": code}]},
    )
