from __future__ import annotations

import base64
from dataclasses import replace
from datetime import timedelta
from pathlib import Path

from fastapi.testclient import TestClient

from invisible_crew.agent import FakeAgentGateway
from invisible_crew.app import Deps, create_app
from invisible_crew.questions import QuestionInbox
from invisible_crew.store import SqliteStore

SLUG = 'question-event'
ORGANIZER_HEADERS = {'X-Organizer-Token': 'test-organizer-token'}


def _insert_event(store: SqliteStore, slug: str = SLUG) -> None:
    store.execute(
        'INSERT INTO events (slug, kind, status, revision, json) '
        "VALUES (?, 'series', 'confirmed', 1, '{}')",
        (slug,),
    )


def test_forward_answer_and_persisted_locale_faq_hit_full_flow(
    tmp_path: Path,
    deps: Deps,
    fake_agent: FakeAgentGateway,
) -> None:
    database_path = tmp_path / 'app-data' / 'invisible-crew.sqlite3'
    question = '<script>alert("x")</script>\nBoleh bawa teman?'
    answer = 'Jawaban <b>apa adanya</b>\nbaris kedua'
    crew_yaml = deps.crew.root / 'crew.yaml'
    crew_yaml_before = crew_yaml.read_bytes()
    store = SqliteStore(database_path)
    _insert_event(store)
    fake_agent.add_response('concierge', question, {'kind': 'not_covered'})

    with TestClient(create_app(replace(deps, store=store))) as client:
        forwarded = client.post(
            f'/api/events/{SLUG}/ask',
            json={'q': question},
            headers={'Accept-Language': 'en'},
        )
        assert forwarded.status_code == 200
        question_id = forwarded.json()['question_id']
        assert forwarded.json() == {'forwarded': True, 'question_id': question_id}
        assert question_id.startswith('q_')
        encoded_id = question_id.removeprefix('q_')
        padding = '=' * (-len(encoded_id) % 4)
        assert len(base64.urlsafe_b64decode(encoded_id + padding)) == 16

        public_pending = client.get(f'/api/questions/{question_id}')
        assert public_pending.status_code == 200
        assert public_pending.json() == {
            'id': question_id,
            'status': 'pending',
            'answer': None,
        }

        inbox = client.get(
            f'/api/events/{SLUG}/questions?status=pending',
            headers=ORGANIZER_HEADERS,
        )
        assert inbox.status_code == 200
        pending = inbox.json()['questions'][0]
        assert pending['q'] == question
        assert pending['locale'] == 'id'
        assert pending['status'] == 'pending'

        answered = client.post(
            f'/api/questions/{question_id}/answer',
            json={'answer': answer, 'add_to_faq': True},
            headers=ORGANIZER_HEADERS,
        )
        assert answered.status_code == 200
        answered_body = answered.json()
        assert answered_body['id'] == question_id
        assert answered_body['q'] == question
        assert answered_body['answer'] == answer
        assert answered_body['locale'] == 'id'
        assert answered_body['status'] == 'answered'
        assert answered_body['faq_id'].startswith('faq_')

    store.close()
    assert crew_yaml.read_bytes() == crew_yaml_before

    reopened_store = SqliteStore(database_path)
    persisted_faq = reopened_store.fetch_one(
        'SELECT locale, q, a FROM faq WHERE id = ?',
        (answered_body['faq_id'],),
    )
    assert persisted_faq is not None
    assert dict(persisted_faq) == {'locale': 'id', 'q': question, 'a': answer}

    with TestClient(create_app(replace(deps, store=reopened_store))) as client:
        faq_hit = client.post(
            f'/api/events/{SLUG}/ask',
            json={'q': f'  {question.swapcase()}  '},
            headers={'Accept-Language': 'en'},
        )
        assert faq_hit.status_code == 200
        assert faq_hit.json() == {
            'answer': answer,
            'source': {
                'kind': 'faq',
                'faq_id': answered_body['faq_id'],
            },
            'locale': 'id',
        }
        public_answered = client.get(f'/api/questions/{question_id}')
        assert public_answered.json() == {
            'id': question_id,
            'status': 'answered',
            'answer': answer,
        }

    assert len(fake_agent.calls) == 1
    reopened_store.close()


def test_organizer_inbox_is_newest_first_and_filters_status(
    deps: Deps,
    store: SqliteStore,
    fake_agent: FakeAgentGateway,
) -> None:
    _insert_event(store)
    first_question = 'Pertanyaan pertama yang belum tercakup?'
    second_question = 'Pertanyaan kedua yang belum tercakup?'
    fake_agent.add_response('concierge', first_question, {'kind': 'not_covered'})
    fake_agent.add_response('concierge', second_question, {'kind': 'not_covered'})

    with TestClient(create_app(deps)) as client:
        first = client.post(
            f'/api/events/{SLUG}/ask',
            json={'q': first_question},
        ).json()
        deps.clock.current += timedelta(seconds=1)  # type: ignore[attr-defined]
        second = client.post(
            f'/api/events/{SLUG}/ask',
            json={'q': second_question},
        ).json()

        all_questions = client.get(
            f'/api/events/{SLUG}/questions',
            headers=ORGANIZER_HEADERS,
        )
        assert all_questions.status_code == 200
        assert [item['id'] for item in all_questions.json()['questions']] == [
            second['question_id'],
            first['question_id'],
        ]

        answered = client.post(
            f"/api/questions/{first['question_id']}/answer",
            json={'answer': 'Jawaban pertama.', 'add_to_faq': False},
            headers=ORGANIZER_HEADERS,
        )
        assert answered.status_code == 200
        answered_only = client.get(
            f'/api/events/{SLUG}/questions?status=answered',
            headers=ORGANIZER_HEADERS,
        )
        pending_only = client.get(
            f'/api/events/{SLUG}/questions?status=pending',
            headers=ORGANIZER_HEADERS,
        )

    assert [item['id'] for item in answered_only.json()['questions']] == [
        first['question_id']
    ]
    assert [item['id'] for item in pending_only.json()['questions']] == [
        second['question_id']
    ]


def test_question_endpoints_validate_auth_conflicts_and_not_found_details(
    deps: Deps,
    store: SqliteStore,
) -> None:
    _insert_event(store)
    inbox = QuestionInbox(store, deps.crew, deps.clock)
    question_id = inbox.create(SLUG, 'Teks <em>tetap</em>\napa adanya', 'id')

    with TestClient(create_app(deps)) as client:
        unauthorized = client.get(f'/api/events/{SLUG}/questions')
        invalid_status = client.get(
            f'/api/events/{SLUG}/questions?status=closed',
            headers=ORGANIZER_HEADERS,
        )
        empty_answer = client.post(
            f'/api/questions/{question_id}/answer',
            json={'answer': '', 'add_to_faq': False},
            headers=ORGANIZER_HEADERS,
        )
        long_answer = client.post(
            f'/api/questions/{question_id}/answer',
            json={'answer': 'x' * 2001, 'add_to_faq': False},
            headers=ORGANIZER_HEADERS,
        )
        unknown_field = client.post(
            f'/api/questions/{question_id}/answer',
            json={'answer': 'valid', 'add_to_faq': False, 'extra': True},
            headers=ORGANIZER_HEADERS,
        )
        missing_answer = client.post(
            '/api/questions/q_unknown/answer',
            json={'answer': 'valid', 'add_to_faq': False},
            headers=ORGANIZER_HEADERS,
        )
        answered = client.post(
            f'/api/questions/{question_id}/answer',
            json={'answer': 'valid', 'add_to_faq': False},
            headers=ORGANIZER_HEADERS,
        )
        conflict = client.post(
            f'/api/questions/{question_id}/answer',
            json={'answer': 'second', 'add_to_faq': False},
            headers=ORGANIZER_HEADERS,
        )
        missing_public = client.get('/api/questions/q_unknown')
        missing_event = client.get(
            '/api/events/unknown/questions',
            headers=ORGANIZER_HEADERS,
        )

    assert unauthorized.status_code == 401
    assert unauthorized.json() == {
        'error': {'code': 'organizer_token_required'}
    }
    assert invalid_status.status_code == 422
    assert invalid_status.json()['error']['details']['fields'] == [
        {'path': 'status', 'code': 'invalid'}
    ]
    assert empty_answer.json()['error']['details']['fields'] == [
        {'path': 'answer', 'code': 'too_short'}
    ]
    assert long_answer.json()['error']['details']['fields'] == [
        {'path': 'answer', 'code': 'too_long'}
    ]
    assert unknown_field.json()['error']['details']['fields'] == [
        {'path': 'extra', 'code': 'unknown_field'}
    ]
    assert missing_answer.status_code == 404
    assert missing_answer.json() == {
        'error': {'code': 'not_found', 'details': {'resource': 'question'}}
    }
    assert answered.status_code == 200
    assert conflict.status_code == 409
    assert conflict.json() == {'error': {'code': 'question_already_answered'}}
    assert missing_public.status_code == 404
    assert missing_public.json() == {
        'error': {'code': 'not_found', 'details': {'resource': 'question'}}
    }
    assert missing_event.status_code == 404
    assert missing_event.json() == {
        'error': {'code': 'not_found', 'details': {'resource': 'event'}}
    }
