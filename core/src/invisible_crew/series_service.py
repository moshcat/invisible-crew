from __future__ import annotations

import json
import secrets
import sqlite3
from collections.abc import Sequence
from datetime import date, timedelta
from pathlib import Path
from typing import Annotated, Literal, Protocol, cast
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import Field

from invisible_crew.auth import OrganizerGuard, require_kind
from invisible_crew.clock import Clock
from invisible_crew.crew import Crew
from invisible_crew.errors import ApiError
from invisible_crew.herald import HeraldService
from invisible_crew.models.series import (
    AgendaItem,
    MoveException,
    Occurrence,
    ReminderCfg,
    SeriesDef,
    SeriesException,
    SkipException,
)
from invisible_crew.schedule import base_dates, derive_min_minutes, expand
from invisible_crew.store import Store


class CreateSeriesRequest(SeriesDef):
    confirm: bool


class SkipExceptionRequest(SkipException):
    confirm: bool


class MoveExceptionRequest(MoveException):
    confirm: bool


ExceptionRequest = Annotated[
    SkipExceptionRequest | MoveExceptionRequest,
    Field(discriminator="action"),
]


class _SettingsLike(Protocol):
    organizer_token: str


class _DepsLike(Protocol):
    settings: _SettingsLike
    crew: Crew
    clock: Clock
    store: Store


class SeriesService:
    def __init__(self, store: Store, crew: Crew, clock: Clock) -> None:
        self.store = store
        self.crew = crew
        self.clock = clock
        self.herald = HeraldService(crew)

    def preview_create(
        self,
        requested: SeriesDef,
        locale: str | None = None,
    ) -> dict[str, object]:
        self._ensure_slug_available(requested.slug)
        series = self._resolve_series(requested)
        self._validate_templates(series.reminders or [])
        occurrences = expand(series)
        return self._create_result(
            series,
            occurrences,
            confirmed=False,
            locale=locale or self.crew.default_locale,
        )

    def confirm_create(self, requested: SeriesDef) -> dict[str, object]:
        series = self._resolve_series(requested)
        self._validate_templates(series.reminders or [])
        occurrences = expand(series)

        with self.store.transaction() as connection:
            if self._slug_exists(connection, series.slug):
                raise ApiError(409, "slug_taken", {"slug": series.slug})
            connection.execute(
                "INSERT INTO events(slug, kind, status, revision, json) "
                "VALUES (?, 'series', 'confirmed', 1, ?)",
                (series.slug, series.model_dump_json()),
            )
            for occurrence in occurrences:
                self._insert_reminders(connection, series, occurrence)

        return self._create_result(series, occurrences, confirmed=True)

    def get(
        self,
        slug: str,
        frm: date | None = None,
        to: date | None = None,
    ) -> dict[str, object]:
        series = self._load_series(slug)
        exceptions = self._load_exceptions(slug)
        all_occurrences = expand(series, exceptions)

        window_start = frm
        if window_start is None:
            window_start = self.clock.now().astimezone(ZoneInfo(series.timezone)).date()
        window_end = to if to is not None else window_start + timedelta(days=90)
        if window_end < window_start:
            raise _window_error("to", "invalid")
        if (window_end - window_start).days > 366:
            raise _window_error("to", "out_of_range")

        occurrences = [
            occurrence
            for occurrence in all_occurrences
            if window_start <= occurrence.date <= window_end
        ]
        return _series_payload(series, exceptions, occurrences, len(all_occurrences))

    def preview_exception(
        self,
        slug: str,
        requested: SeriesException,
        locale: str | None = None,
    ) -> dict[str, object]:
        series, occurrence = self._validate_exception(slug, requested)
        notice_texts = self._render_exception_notice(series, requested, occurrence)
        selected_locale = locale or self.crew.default_locale
        return self._exception_result(
            requested,
            occurrence,
            confirmed=False,
            reminders_cancelled=self._pending_reminder_count(slug, requested.date),
            reminders_scheduled=(
                len(series.reminders or []) if isinstance(requested, MoveException) else 0
            ),
            notice_text=(
                None if notice_texts is None else notice_texts[selected_locale]
            ),
        )

    def confirm_exception(
        self,
        slug: str,
        requested: SeriesException,
        locale: str | None = None,
    ) -> dict[str, object]:
        series, occurrence = self._validate_exception(slug, requested)
        announcement_id: str | None = None
        template = _notice_template(requested)
        notice_texts = self._render_exception_notice(series, requested, occurrence)

        with self.store.transaction() as connection:
            if connection.execute(
                "SELECT 1 FROM exceptions WHERE slug = ? AND date = ?",
                (slug, requested.date.isoformat()),
            ).fetchone() is not None:
                raise ApiError(
                    409,
                    "exception_conflict",
                    {"date": requested.date.isoformat()},
                )

            connection.execute(
                "INSERT INTO exceptions(slug, date, json) VALUES (?, ?, ?)",
                (
                    slug,
                    requested.date.isoformat(),
                    requested.model_dump_json(),
                ),
            )
            cancelled = connection.execute(
                "UPDATE reminders SET state = 'cancelled' "
                "WHERE slug = ? AND occurrence_date = ? AND state = 'pending'",
                (slug, requested.date.isoformat()),
            ).rowcount

            scheduled = 0
            if occurrence is not None:
                scheduled = self._insert_reminders(connection, series, occurrence)

            if notice_texts is not None:
                announcement_id = _new_id("an")
                connection.execute(
                    "INSERT INTO announcements"
                    "(id, slug, kind, template, sent_at, texts, dedupe_key) "
                    "VALUES (?, ?, 'notice', ?, ?, ?, ?)",
                    (
                        announcement_id,
                        slug,
                        template,
                        self.clock.now().isoformat(),
                        json.dumps(notice_texts, ensure_ascii=False, sort_keys=True),
                        f"exception:{requested.date.isoformat()}",
                    ),
                )

        return self._exception_result(
            requested,
            occurrence,
            confirmed=True,
            reminders_cancelled=cancelled,
            reminders_scheduled=scheduled,
            announcement_id=announcement_id,
            notice_text=(
                None
                if notice_texts is None
                else notice_texts[locale or self.crew.default_locale]
            ),
        )

    def _resolve_series(self, requested: SeriesDef) -> SeriesDef:
        reminders = requested.reminders
        if reminders is None:
            reminders = [
                ReminderCfg.model_validate(reminder.model_dump())
                for reminder in self.crew.reminders
            ]

        agenda = [
            item
            if item.min_minutes is not None
            else AgendaItem(
                title=item.title,
                minutes=item.minutes,
                min_minutes=derive_min_minutes(
                    item.minutes,
                    self.crew.timeline.compress_min,
                    self.crew.timeline.unit,
                ),
            )
            for item in requested.agenda
        ]
        return requested.model_copy(update={"agenda": agenda, "reminders": reminders})

    def _create_result(
        self,
        series: SeriesDef,
        occurrences: Sequence[Occurrence],
        *,
        confirmed: bool,
        locale: str | None = None,
    ) -> dict[str, object]:
        reminders = series.reminders or []
        result: dict[str, object] = {
            "confirmed": confirmed,
            "series": _series_payload(
                series,
                [],
                list(occurrences if confirmed else occurrences[:10]),
                len(occurrences),
            ),
            "reminder_count": len(occurrences) * len(reminders),
        }
        if not confirmed:
            first = occurrences[0] if occurrences else None
            result["reminders"] = (
                []
                if first is None
                else _reminder_previews(
                    reminders,
                    first,
                    series,
                    self.herald,
                    locale or self.crew.default_locale,
                )
            )
        return result

    def _validate_exception(
        self,
        slug: str,
        requested: SeriesException,
    ) -> tuple[SeriesDef, Occurrence | None]:
        series = self._load_series(slug)
        exceptions = self._load_exceptions(slug)
        source_dates = set(base_dates(series.recurrence))
        if requested.date not in source_dates:
            raise ApiError(
                422,
                "not_an_occurrence",
                {"date": requested.date.isoformat()},
            )
        if any(item.date == requested.date for item in exceptions):
            raise ApiError(
                409,
                "exception_conflict",
                {"date": requested.date.isoformat()},
            )

        if isinstance(requested, MoveException):
            target_date = requested.to.astimezone(ZoneInfo(series.timezone)).date()
            occupied_dates = {item.date for item in expand(series, exceptions)}
            if target_date in occupied_dates:
                raise ApiError(
                    409,
                    "exception_conflict",
                    {
                        "date": requested.date.isoformat(),
                        "conflicts_with": target_date.isoformat(),
                    },
                )

        expanded = expand(series, [*exceptions, requested])
        occurrence = next(
            (
                item
                for item in expanded
                if item.moved_from == requested.date
                or (
                    not isinstance(requested, MoveException)
                    and item.date == requested.date
                )
            ),
            None,
        )
        return series, occurrence

    def _render_exception_notice(
        self,
        series: SeriesDef,
        requested: SeriesException,
        occurrence: Occurrence | None,
    ) -> dict[str, str] | None:
        template = _notice_template(requested)
        if not self._template_exists(template):
            return None
        contexts = {
            locale: self.herald.exception_context(
                series,
                requested,
                occurrence,
                locale,
            )
            for locale in self.crew.locales
        }
        return self.herald.render_all(template, contexts)

    def _exception_result(
        self,
        requested: SeriesException,
        occurrence: Occurrence | None,
        *,
        confirmed: bool,
        reminders_cancelled: int,
        reminders_scheduled: int,
        announcement_id: str | None = None,
        notice_text: str | None = None,
    ) -> dict[str, object]:
        template = _notice_template(requested)
        notice: dict[str, object] | None = None
        if self._template_exists(template):
            notice = {
                "template": template,
                "text": notice_text,
                "announcement_id": announcement_id,
            }
        return {
            "confirmed": confirmed,
            "exception": requested.model_dump(mode="json"),
            "occurrence": (
                None if occurrence is None else occurrence.model_dump(mode="json")
            ),
            "reminders_cancelled": reminders_cancelled,
            "reminders_scheduled": reminders_scheduled,
            "notice": notice,
        }

    def _ensure_slug_available(self, slug: str) -> None:
        if self.store.fetch_one("SELECT 1 FROM events WHERE slug = ?", (slug,)):
            raise ApiError(409, "slug_taken", {"slug": slug})

    def _load_series(self, slug: str) -> SeriesDef:
        row = self.store.fetch_one(
            "SELECT kind, json FROM events WHERE slug = ?",
            (slug,),
        )
        if row is None or row["kind"] != "series":
            raise ApiError(404, "not_found", {"resource": "series"})
        return SeriesDef.model_validate_json(row["json"])

    def _load_exceptions(self, slug: str) -> list[SeriesException]:
        rows = self.store.fetch_all(
            "SELECT json FROM exceptions WHERE slug = ? ORDER BY date",
            (slug,),
        )
        result: list[SeriesException] = []
        for row in rows:
            value = cast(dict[str, object], json.loads(row["json"]))
            if value.get("action") == "move":
                result.append(MoveException.model_validate(value))
            else:
                result.append(SkipException.model_validate(value))
        return result

    def _validate_templates(self, reminders: Sequence[ReminderCfg]) -> None:
        for index, reminder in enumerate(reminders):
            if not self._template_exists(reminder.template):
                raise ApiError(
                    422,
                    "validation_failed",
                    {
                        "fields": [
                            {
                                "path": f"reminders[{index}].template",
                                "code": "invalid",
                            }
                        ]
                    },
                )

    def _template_exists(self, template: str) -> bool:
        return any(
            _safe_template_path(self.crew.root, locale, template).is_file()
            for locale in self.crew.locales
        )

    def _pending_reminder_count(self, slug: str, occurrence_date: date) -> int:
        row = self.store.fetch_one(
            "SELECT COUNT(*) AS count FROM reminders "
            "WHERE slug = ? AND occurrence_date = ? AND state = 'pending'",
            (slug, occurrence_date.isoformat()),
        )
        return 0 if row is None else int(row["count"])

    def _insert_reminders(
        self,
        connection: sqlite3.Connection,
        series: SeriesDef,
        occurrence: Occurrence,
    ) -> int:
        reminders = series.reminders or []
        contexts = {
            locale: self.herald.reminder_context(series, occurrence, locale)
            for locale in self.crew.locales
        }
        for reminder in reminders:
            texts = self.herald.render_all(reminder.template, contexts)
            connection.execute(
                "INSERT INTO reminders"
                "(id, slug, occurrence_date, occurrence_start, occurrence_end, template, "
                "send_at, state, fired_at, texts) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?)",
                (
                    _new_id("rm"),
                    series.slug,
                    occurrence.date.isoformat(),
                    occurrence.start.isoformat(),
                    occurrence.end.isoformat(),
                    reminder.template,
                    (
                        occurrence.start
                        - timedelta(minutes=reminder.before_minutes)
                    ).isoformat(),
                    json.dumps(texts, ensure_ascii=False, sort_keys=True),
                ),
            )
        return len(reminders)

    @staticmethod
    def _slug_exists(connection: sqlite3.Connection, slug: str) -> bool:
        return connection.execute(
            "SELECT 1 FROM events WHERE slug = ?",
            (slug,),
        ).fetchone() is not None


def _service(request: Request) -> SeriesService:
    deps = cast(_DepsLike, request.app.state.deps)
    return SeriesService(deps.store, deps.crew, deps.clock)


def _require_organizer(request: Request) -> None:
    deps = cast(_DepsLike, request.app.state.deps)
    OrganizerGuard(deps.settings.organizer_token)(request)


router = APIRouter(dependencies=[Depends(require_kind("series"))])


@router.post("/series", dependencies=[Depends(_require_organizer)])
def create_series(
    payload: CreateSeriesRequest,
    request: Request,
    response: Response,
) -> dict[str, object]:
    service = _service(request)
    series = SeriesDef.model_validate(payload.model_dump(exclude={"confirm"}))
    if payload.confirm:
        response.status_code = 201
        return service.confirm_create(series)
    return service.preview_create(series, request.state.locale)


@router.get("/series/{slug}")
def get_series(
    slug: str,
    request: Request,
    frm: date | None = Query(default=None, alias="from"),
    to: date | None = Query(default=None),
) -> dict[str, object]:
    return _service(request).get(slug, frm, to)


@router.post(
    "/series/{slug}/exceptions",
    dependencies=[Depends(_require_organizer)],
)
def create_exception(
    slug: str,
    payload: ExceptionRequest,
    request: Request,
    response: Response,
) -> dict[str, object]:
    service = _service(request)
    if isinstance(payload, MoveExceptionRequest):
        exception: SeriesException = MoveException.model_validate(
            payload.model_dump(exclude={"confirm"})
        )
    else:
        exception = SkipException.model_validate(
            payload.model_dump(exclude={"confirm"})
        )
    if payload.confirm:
        response.status_code = 201
        return service.confirm_exception(slug, exception, request.state.locale)
    return service.preview_exception(slug, exception, request.state.locale)


def _series_payload(
    series: SeriesDef,
    exceptions: Sequence[SeriesException],
    occurrences: Sequence[Occurrence],
    occurrence_count: int,
) -> dict[str, object]:
    payload = series.model_dump(mode="json", exclude={"reminders"})
    payload["start_time"] = series.start_time.isoformat(timespec="minutes")
    payload["exceptions"] = [item.model_dump(mode="json") for item in exceptions]
    payload["occurrences"] = [
        item.model_dump(mode="json") for item in occurrences
    ]
    payload["occurrence_count"] = occurrence_count
    return payload


def _reminder_previews(
    reminders: Sequence[ReminderCfg],
    occurrence: Occurrence,
    series: SeriesDef,
    herald: HeraldService,
    locale: str,
) -> list[dict[str, object]]:
    context = herald.reminder_context(series, occurrence, locale)
    return [
        {
            "template": reminder.template,
            "send_at": (
                occurrence.start - timedelta(minutes=reminder.before_minutes)
            ).isoformat(),
            "occurrence_date": occurrence.date.isoformat(),
            "text": herald.render(reminder.template, locale, context),
        }
        for reminder in reminders
    ]


def _safe_template_path(root: Path, locale: str, template: str) -> Path:
    locale_root = (root / "templates" / locale).resolve()
    candidate = (locale_root / f"{template}.j2").resolve()
    if not candidate.is_relative_to(locale_root):
        return locale_root / "__invalid_template__"
    return candidate


def _notice_template(exception: SeriesException) -> Literal[
    "occurrence_moved", "occurrence_skipped"
]:
    if isinstance(exception, MoveException):
        return "occurrence_moved"
    return "occurrence_skipped"


def _new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_urlsafe(8)}"


def _window_error(path: str, code: str) -> ApiError:
    return ApiError(
        422,
        "validation_failed",
        {"fields": [{"path": path, "code": code}]},
    )
