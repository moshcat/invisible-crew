from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

from fastapi.testclient import TestClient

from invisible_crew.agent import FakeAgentGateway
from invisible_crew.app import Deps, create_app
from invisible_crew.crew import CrewLoader
from invisible_crew.models.program import Program
from invisible_crew.program_service import ProgramService
from invisible_crew.scheduler import ManualScheduler
from invisible_crew.store import SqliteStore

ROOT = Path(__file__).resolve().parents[2]


def _insert_event(
    store: SqliteStore,
    slug: str = 'weekly-lab',
    *,
    kind: str = 'series',
    status: str = 'confirmed',
) -> None:
    store.execute(
        'INSERT INTO events(slug, kind, status, revision, json) '
        'VALUES (?, ?, ?, 1, ?)',
        (slug, kind, status, '{}'),
    )


def _insert_reminder(
    store: SqliteStore,
    reminder_id: str,
    send_at: str,
    occurrence_end: str,
    *,
    occurrence_start: str | None = None,
    slug: str = 'weekly-lab',
    template: str = 'reminder_hour_before',
) -> None:
    store.execute(
        'INSERT INTO reminders'
        '(id, slug, occurrence_date, occurrence_start, occurrence_end, template, '
        'send_at, state, fired_at, texts) '
        "VALUES (?, ?, '2027-01-09', ?, ?, ?, ?, 'pending', NULL, ?)",
        (
            reminder_id,
            slug,
            occurrence_start,
            occurrence_end,
            template,
            send_at,
            json.dumps({'id': f'Pengingat {reminder_id}', 'en': f'Reminder {reminder_id}'}),
        ),
    )


def _insert_announcement(
    store: SqliteStore,
    announcement_id: str,
    sent_at: str,
    texts: dict[str, str],
    *,
    slug: str = 'weekly-lab',
) -> None:
    store.execute(
        'INSERT INTO announcements'
        '(id, slug, kind, template, sent_at, texts, dedupe_key) '
        "VALUES (?, ?, 'notice', 'delay_notice', ?, ?, ?)",
        (
            announcement_id,
            slug,
            sent_at,
            json.dumps(texts),
            f'test:{announcement_id}',
        ),
    )


def test_manual_scheduler_fires_due_reminder_atomically_at_most_once(
    store: SqliteStore,
) -> None:
    _insert_event(store)
    _insert_reminder(
        store,
        'rm_due',
        '2027-01-09T08:00:00+08:00',
        '2027-01-09T10:00:00+08:00',
    )
    scheduler = ManualScheduler(store)
    now = datetime.fromisoformat('2027-01-09T08:01:00+08:00')

    first = scheduler.tick(now)
    second = scheduler.tick(now)

    assert [item.reminder_id for item in first] == ['rm_due']
    assert second == []
    reminder = store.fetch_one(
        'SELECT state, fired_at FROM reminders WHERE id = ?',
        ('rm_due',),
    )
    assert reminder is not None
    assert dict(reminder) == {'state': 'fired', 'fired_at': now.isoformat()}
    announcement = store.fetch_one(
        'SELECT kind, sent_at, texts FROM announcements WHERE slug = ?',
        ('weekly-lab',),
    )
    assert announcement is not None
    assert announcement['kind'] == 'reminder'
    assert announcement['sent_at'] == now.isoformat()
    assert json.loads(announcement['texts'])['en'] == 'Reminder rm_due'


def test_manual_scheduler_restart_catches_up_in_send_order(
    tmp_path: Path,
) -> None:
    database = tmp_path / 'state.sqlite3'
    before_restart = SqliteStore(database)
    _insert_event(before_restart)
    _insert_reminder(
        before_restart,
        'rm_later',
        '2027-01-09T08:20:00+08:00',
        '2027-01-09T10:00:00+08:00',
    )
    _insert_reminder(
        before_restart,
        'rm_first',
        '2027-01-09T08:10:00+08:00',
        '2027-01-09T10:00:00+08:00',
        template='reminder_day_before',
    )
    before_restart.close()

    after_restart = SqliteStore(database)
    try:
        fired = ManualScheduler(after_restart).tick(
            datetime.fromisoformat('2027-01-09T08:30:00+08:00')
        )
        assert [item.reminder_id for item in fired] == ['rm_first', 'rm_later']
        assert ManualScheduler(after_restart).tick(
            datetime.fromisoformat('2027-01-09T08:31:00+08:00')
        ) == []
    finally:
        after_restart.close()


def test_manual_scheduler_cancels_due_reminder_for_ended_occurrence(
    store: SqliteStore,
) -> None:
    _insert_event(store)
    _insert_reminder(
        store,
        'rm_ended',
        '2027-01-09T08:00:00+08:00',
        '2027-01-09T09:00:00+08:00',
    )

    fired = ManualScheduler(store).tick(
        datetime.fromisoformat('2027-01-09T09:01:00+08:00')
    )

    assert fired == []
    assert store.fetch_one(
        'SELECT state FROM reminders WHERE id = ?',
        ('rm_ended',),
    )['state'] == 'cancelled'
    assert store.fetch_one('SELECT 1 FROM announcements') is None


def test_announcements_are_locale_aware_newest_first_and_filtered(
    deps: Deps,
    store: SqliteStore,
) -> None:
    _insert_event(store)
    _insert_announcement(
        store,
        'an_old',
        '2027-01-09T08:00:00+08:00',
        {'id': 'Lama', 'en': 'Old'},
    )
    _insert_announcement(
        store,
        'an_middle',
        '2027-01-09T08:10:00+08:00',
        {'id': 'Tengah'},
    )
    _insert_announcement(
        store,
        'an_new',
        '2027-01-09T08:20:00+08:00',
        {'id': 'Baru', 'en': 'New'},
    )
    scheduler = deps.scheduler
    assert isinstance(scheduler, ManualScheduler)
    assert scheduler.running is False

    with TestClient(create_app(deps)) as client:
        assert scheduler.running is True
        response = client.get(
            '/api/events/weekly-lab/announcements',
            params={'since': '2027-01-09T08:10:00+08:00', 'limit': 1},
            headers={'Accept-Language': 'en'},
        )
        fallback = client.get(
            '/api/events/weekly-lab/announcements',
            params={'limit': 2},
            headers={'Accept-Language': 'en'},
        )

    assert scheduler.running is False
    assert response.status_code == 200
    assert response.headers['Cache-Control'] == 'no-store'
    assert response.json() == {
        'announcements': [
            {
                'id': 'an_new',
                'kind': 'notice',
                'template': 'delay_notice',
                'text': 'New',
                'locale': 'en',
                'sent_at': '2027-01-09T08:20:00+08:00',
            }
        ]
    }
    assert [item['id'] for item in fallback.json()['announcements']] == [
        'an_new',
        'an_middle',
    ]
    assert fallback.json()['announcements'][1]['locale'] == 'id'
    assert fallback.json()['announcements'][1]['text'] == 'Tengah'


def test_announcements_empty_limit_validation_and_not_found(
    deps: Deps,
    store: SqliteStore,
) -> None:
    _insert_event(store)
    _insert_event(store, 'draft-program', kind='program', status='draft')

    with TestClient(create_app(deps)) as client:
        empty = client.get('/api/events/weekly-lab/announcements')
        too_small = client.get(
            '/api/events/weekly-lab/announcements',
            params={'limit': 0},
        )
        too_large = client.get(
            '/api/events/weekly-lab/announcements',
            params={'limit': 201},
        )
        draft = client.get('/api/events/draft-program/announcements')
        missing = client.get('/api/events/missing/announcements')

    assert empty.status_code == 200
    assert empty.headers['Cache-Control'] == 'no-store'
    assert empty.json() == {'announcements': []}
    assert too_small.status_code == 422
    assert too_large.status_code == 422
    assert draft.status_code == 404
    assert draft.json()['error'] == {
        'code': 'not_found',
        'details': {'resource': 'event'},
    }
    assert missing.status_code == 404
    assert missing.json()['error'] == {
        'code': 'not_found',
        'details': {'resource': 'event'},
    }


def test_scheduler_cancels_reminder_when_session_has_started(
    store: SqliteStore,
) -> None:
    _insert_event(store)
    _insert_reminder(
        store,
        'rm_started',
        '2027-01-09T08:45:00+08:00',
        '2027-01-09T10:00:00+08:00',
        occurrence_start='2027-01-09T09:00:00+08:00',
    )

    fired = ManualScheduler(store).tick(
        datetime.fromisoformat('2027-01-09T09:00:00+08:00')
    )

    assert fired == []
    assert store.fetch_one(
        'SELECT state FROM reminders WHERE id = ?',
        ('rm_started',),
    )['state'] == 'cancelled'


def test_scheduler_cancels_reminder_more_than_thirty_minutes_overdue(
    store: SqliteStore,
) -> None:
    _insert_event(store)
    _insert_reminder(
        store,
        'rm_stale',
        '2027-01-09T08:00:00+08:00',
        '2027-01-09T10:00:00+08:00',
        occurrence_start='2027-01-09T09:30:00+08:00',
    )

    fired = ManualScheduler(store).tick(
        datetime.fromisoformat('2027-01-09T08:31:00+08:00')
    )

    assert fired == []
    assert store.fetch_one(
        'SELECT state FROM reminders WHERE id = ?',
        ('rm_stale',),
    )['state'] == 'cancelled'


def test_scheduler_fires_reminder_exactly_thirty_minutes_overdue(
    store: SqliteStore,
) -> None:
    _insert_event(store)
    _insert_reminder(
        store,
        'rm_boundary',
        '2027-01-09T08:00:00+08:00',
        '2027-01-09T10:00:00+08:00',
        occurrence_start='2027-01-09T09:30:00+08:00',
    )
    now = datetime.fromisoformat('2027-01-09T08:30:00+08:00')

    fired = ManualScheduler(store).tick(now)

    assert [item.reminder_id for item in fired] == ['rm_boundary']
    reminder = store.fetch_one(
        'SELECT state, fired_at FROM reminders WHERE id = ?',
        ('rm_boundary',),
    )
    assert reminder is not None
    assert dict(reminder) == {'state': 'fired', 'fired_at': now.isoformat()}


def test_program_reminders_use_local_day_and_session_occurrences(
    store: SqliteStore,
) -> None:
    crew = CrewLoader().load(ROOT / 'apps' / 'campus-election-crew')
    program = Program.model_validate(
        {
            'slug': 'two-day-program',
            'title': 'Two-day program',
            'timezone': 'Asia/Makassar',
            'status': 'draft',
            'revision': 1,
            'phases': [
                {
                    'id': 'phase-1',
                    'title': 'Main phase',
                    'start_date': '2027-01-09',
                    'end_date': '2027-01-10',
                    'sessions': [
                        {
                            'id': 'session-1',
                            'title': 'Opening',
                            'start': '2027-01-09T09:00:00+08:00',
                            'end': '2027-01-09T10:00:00+08:00',
                            'min_minutes': 30,
                            'location': 'Hall A',
                        },
                        {
                            'id': 'session-2',
                            'title': 'Debate',
                            'start': '2027-01-09T13:00:00+08:00',
                            'end': '2027-01-09T14:30:00+08:00',
                            'min_minutes': 60,
                            'location': 'Hall B',
                        },
                        {
                            'id': 'session-3',
                            'title': 'Results',
                            'start': '2027-01-10T08:00:00+08:00',
                            'end': '2027-01-10T09:00:00+08:00',
                            'min_minutes': 30,
                            'location': 'Hall C',
                        },
                    ],
                }
            ],
            'warnings': [],
        }
    )
    store.execute(
        'INSERT INTO events(slug, kind, status, revision, json) '
        "VALUES (?, 'program', 'draft', 1, ?)",
        (program.slug, program.model_dump_json()),
    )

    confirmed, reminder_count = ProgramService(
        store,
        crew,
        FakeAgentGateway(),
    ).confirm(program.slug, program.revision)

    assert confirmed.status == 'confirmed'
    assert reminder_count == 5
    day_rows = [
        dict(row)
        for row in store.fetch_all(
            'SELECT occurrence_date, occurrence_start, occurrence_end, session_id, '
            'send_at FROM reminders WHERE slug = ? '
            "AND template = 'reminder_day_before' ORDER BY occurrence_date",
            (program.slug,),
        )
    ]
    assert day_rows == [
        {
            'occurrence_date': '2027-01-09',
            'occurrence_start': '2027-01-09T09:00:00+08:00',
            'occurrence_end': '2027-01-09T14:30:00+08:00',
            'session_id': None,
            'send_at': '2027-01-08T09:00:00+08:00',
        },
        {
            'occurrence_date': '2027-01-10',
            'occurrence_start': '2027-01-10T08:00:00+08:00',
            'occurrence_end': '2027-01-10T09:00:00+08:00',
            'session_id': None,
            'send_at': '2027-01-09T08:00:00+08:00',
        },
    ]
    session_rows = [
        dict(row)
        for row in store.fetch_all(
            'SELECT occurrence_date, occurrence_start, occurrence_end, session_id, '
            'send_at FROM reminders WHERE slug = ? '
            "AND template = 'reminder_session_start' ORDER BY session_id",
            (program.slug,),
        )
    ]
    assert session_rows == [
        {
            'occurrence_date': '2027-01-09',
            'occurrence_start': '2027-01-09T09:00:00+08:00',
            'occurrence_end': '2027-01-09T10:00:00+08:00',
            'session_id': 'session-1',
            'send_at': '2027-01-09T08:45:00+08:00',
        },
        {
            'occurrence_date': '2027-01-09',
            'occurrence_start': '2027-01-09T13:00:00+08:00',
            'occurrence_end': '2027-01-09T14:30:00+08:00',
            'session_id': 'session-2',
            'send_at': '2027-01-09T12:45:00+08:00',
        },
        {
            'occurrence_date': '2027-01-10',
            'occurrence_start': '2027-01-10T08:00:00+08:00',
            'occurrence_end': '2027-01-10T09:00:00+08:00',
            'session_id': 'session-3',
            'send_at': '2027-01-10T07:45:00+08:00',
        },
    ]
