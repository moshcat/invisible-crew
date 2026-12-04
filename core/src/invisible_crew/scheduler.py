from __future__ import annotations

import asyncio
import json
import secrets
import sqlite3
from contextlib import suppress
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Protocol, cast

from fastapi import APIRouter, Query, Request, Response

from invisible_crew.clock import Clock
from invisible_crew.crew import Crew
from invisible_crew.errors import ApiError
from invisible_crew.store import Store


@dataclass(frozen=True, slots=True)
class FiredReminder:
    reminder_id: str
    announcement_id: str
    slug: str
    template: str
    send_at: datetime
    fired_at: datetime


class Scheduler(Protocol):
    async def start(self) -> None: ...

    async def stop(self) -> None: ...

    def tick(self, now: datetime) -> list[FiredReminder]: ...


class ManualScheduler:
    def __init__(self, store: Store) -> None:
        self.store = store
        self.running = False

    async def start(self) -> None:
        self.running = True

    async def stop(self) -> None:
        self.running = False

    def tick(self, now: datetime) -> list[FiredReminder]:
        return _fire_due_reminders(self.store, now)


class InProcessScheduler:
    def __init__(
        self,
        store: Store,
        clock: Clock,
        *,
        interval_seconds: float = 30.0,
    ) -> None:
        if interval_seconds <= 0:
            raise ValueError('interval_seconds must be greater than zero')
        self.store = store
        self.clock = clock
        self.interval_seconds = interval_seconds
        self._task: asyncio.Task[None] | None = None

    async def start(self) -> None:
        if self._task is not None:
            return
        self.tick(self.clock.now())
        self._task = asyncio.create_task(self._run(), name='invisible-crew-scheduler')

    async def stop(self) -> None:
        task = self._task
        if task is None:
            return
        self._task = None
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task

    def tick(self, now: datetime) -> list[FiredReminder]:
        return _fire_due_reminders(self.store, now)

    async def _run(self) -> None:
        while True:
            await asyncio.sleep(self.interval_seconds)
            self.tick(self.clock.now())


class AnnouncementService:
    def __init__(self, store: Store, crew: Crew) -> None:
        self.store = store
        self.crew = crew

    def list(
        self,
        slug: str,
        locale: str,
        *,
        since: datetime | None = None,
        limit: int = 50,
    ) -> dict[str, object]:
        event = self.store.fetch_one(
            'SELECT kind, status FROM events WHERE slug = ?',
            (slug,),
        )
        if event is None or (
            event['kind'] == 'program' and event['status'] == 'draft'
        ):
            raise ApiError(404, 'not_found', {'resource': 'event'})
        if since is not None:
            _require_aware(since, 'since')

        rows = self.store.fetch_all(
            'SELECT id, kind, template, sent_at, texts '
            'FROM announcements WHERE slug = ?',
            (slug,),
        )
        ordered = sorted(
            rows,
            key=lambda row: (_stored_datetime(row['sent_at']), str(row['id'])),
            reverse=True,
        )
        announcements: list[dict[str, object]] = []
        for row in ordered:
            sent_at = _stored_datetime(row['sent_at'])
            if since is not None and sent_at <= since:
                continue
            texts = _stored_texts(row['texts'])
            used_locale = locale if locale in texts else self.crew.default_locale
            text = texts.get(used_locale)
            if text is None:
                raise RuntimeError(
                    f"announcement {row['id']} has no text for locale {used_locale}"
                )
            announcements.append(
                {
                    'id': row['id'],
                    'kind': row['kind'],
                    'template': row['template'],
                    'text': text,
                    'locale': used_locale,
                    'sent_at': sent_at,
                }
            )
            if len(announcements) == limit:
                break
        return {'announcements': announcements}


def _fire_due_reminders(store: Store, now: datetime) -> list[FiredReminder]:
    _require_aware(now, 'now')
    fired: list[FiredReminder] = []
    with store.transaction() as connection:
        rows = connection.execute(
            "SELECT id, slug, occurrence_date, occurrence_start, occurrence_end, "
            "template, send_at, texts FROM reminders WHERE state = 'pending'"
        ).fetchall()
        due = [
            row
            for row in rows
            if _stored_datetime(row['send_at']) <= now
        ]
        due.sort(key=lambda row: (_stored_datetime(row['send_at']), str(row['id'])))

        for row in due:
            send_at = _stored_datetime(row['send_at'])
            occurrence_start = row['occurrence_start']
            occurrence_end = row['occurrence_end']
            already_started = (
                occurrence_start is not None
                and _stored_datetime(occurrence_start) <= now
            )
            already_ended = (
                occurrence_end is not None
                and _stored_datetime(occurrence_end) <= now
            )
            too_overdue = now - send_at > timedelta(minutes=30)
            if already_started or already_ended or too_overdue:
                connection.execute(
                    "UPDATE reminders SET state = 'cancelled' "
                    "WHERE id = ? AND state = 'pending'",
                    (row['id'],),
                )
                continue

            texts = _stored_texts(row['texts'])
            updated = connection.execute(
                "UPDATE reminders SET state = 'fired', fired_at = ? "
                "WHERE id = ? AND state = 'pending'",
                (now.isoformat(), row['id']),
            )
            if updated.rowcount != 1:
                continue

            announcement_id = _new_id('an')
            connection.execute(
                'INSERT INTO announcements'
                '(id, slug, kind, template, sent_at, texts, dedupe_key) '
                "VALUES (?, ?, 'reminder', ?, ?, ?, ?)",
                (
                    announcement_id,
                    row['slug'],
                    row['template'],
                    now.isoformat(),
                    json.dumps(texts, ensure_ascii=False, sort_keys=True),
                    f"reminder:{row['id']}",
                ),
            )
            fired.append(
                FiredReminder(
                    reminder_id=row['id'],
                    announcement_id=announcement_id,
                    slug=row['slug'],
                    template=row['template'],
                    send_at=_stored_datetime(row['send_at']),
                    fired_at=now,
                )
            )
    return fired


def _stored_datetime(value: object) -> datetime:
    if not isinstance(value, str):
        raise RuntimeError('stored datetime must be a string')
    parsed = datetime.fromisoformat(value)
    _require_aware(parsed, 'stored datetime')
    return parsed


def _stored_texts(value: object) -> dict[str, str]:
    if not isinstance(value, str):
        raise RuntimeError('reminder or announcement has no rendered texts')
    loaded = json.loads(value)
    if not isinstance(loaded, dict) or not loaded:
        raise RuntimeError('rendered texts must be a non-empty object')
    if not all(isinstance(key, str) and isinstance(text, str) for key, text in loaded.items()):
        raise RuntimeError('rendered texts must map locales to strings')
    return cast(dict[str, str], loaded)


def _require_aware(value: datetime, path: str) -> None:
    if value.utcoffset() is None:
        raise ApiError(
            422,
            'validation_failed',
            {'fields': [{'path': path, 'code': 'invalid'}]},
        )


def _new_id(prefix: str) -> str:
    return f'{prefix}_{secrets.token_urlsafe(8)}'


def _service(request: Request) -> AnnouncementService:
    deps = request.app.state.deps
    return AnnouncementService(deps.store, deps.crew)


router = APIRouter()


@router.get('/events/{slug}/announcements')
def list_announcements(
    slug: str,
    request: Request,
    response: Response,
    since: datetime | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
) -> dict[str, object]:
    response.headers['Cache-Control'] = 'no-store'
    return _service(request).list(
        slug,
        request.state.locale,
        since=since,
        limit=limit,
    )
