from __future__ import annotations

import sqlite3
import secrets
from typing import Protocol, cast

from fastapi import APIRouter, Depends, Request

from invisible_crew.auth import OrganizerGuard
from invisible_crew.clock import Clock
from invisible_crew.config import Settings
from invisible_crew.crew import Crew
from invisible_crew.errors import ApiError
from invisible_crew.faq import FaqStore
from invisible_crew.models.questions import (
    AnswerQuestionRequest,
    PublicQuestionResponse,
    QuestionListResponse,
    QuestionRecord,
    QuestionStatus,
)
from invisible_crew.store import Store


class _DepsLike(Protocol):
    settings: Settings
    crew: Crew
    clock: Clock
    store: Store


class QuestionInbox:
    def __init__(self, store: Store, crew: Crew, clock: Clock) -> None:
        self._store = store
        self._clock = clock
        self._faq = FaqStore(store, crew)

    def create(self, slug: str, q: str, locale: str) -> str:
        asked_at = self._clock.now().isoformat()
        for _ in range(3):
            question_id = f'q_{secrets.token_urlsafe(16)}'
            try:
                self._store.execute(
                    'INSERT INTO questions '
                    '(id, slug, q, locale, status, answer, asked_at, '
                    'answered_at, faq_id) '
                    "VALUES (?, ?, ?, ?, 'pending', NULL, ?, NULL, NULL)",
                    (question_id, slug, q, locale, asked_at),
                )
            except sqlite3.IntegrityError:
                if self._store.fetch_one(
                    'SELECT 1 FROM questions WHERE id = ?',
                    (question_id,),
                ) is not None:
                    continue
                raise
            return question_id
        raise RuntimeError('could not allocate a unique question id')

    def get_public(self, question_id: str) -> PublicQuestionResponse:
        row = self._store.fetch_one(
            'SELECT id, status, answer FROM questions WHERE id = ?',
            (question_id,),
        )
        if row is None:
            raise _question_not_found()
        return PublicQuestionResponse(
            id=str(row['id']),
            status=cast(QuestionStatus, str(row['status'])),
            answer=cast(str | None, row['answer']),
        )

    def list(self, slug: str, status: QuestionStatus | None) -> QuestionListResponse:
        if self._store.fetch_one(
            'SELECT 1 FROM events WHERE slug = ?',
            (slug,),
        ) is None:
            raise ApiError(404, 'not_found', {'resource': 'event'})

        statement = (
            'SELECT id, q, status, answer, locale, asked_at, answered_at, faq_id '
            'FROM questions WHERE slug = ?'
        )
        parameters: tuple[str, ...]
        if status is None:
            parameters = (slug,)
        else:
            statement += ' AND status = ?'
            parameters = (slug, status)
        statement += ' ORDER BY asked_at DESC, rowid DESC'
        rows = self._store.fetch_all(statement, parameters)
        return QuestionListResponse(
            questions=[_question_record(row) for row in rows]
        )

    def answer(
        self,
        question_id: str,
        answer: str,
        add_to_faq: bool,
    ) -> QuestionRecord:
        answered_at = self._clock.now().isoformat()
        with self._store.transaction() as connection:
            row = connection.execute(
                'SELECT id, slug, q, status, locale, asked_at '
                'FROM questions WHERE id = ?',
                (question_id,),
            ).fetchone()
            if row is None:
                raise _question_not_found()
            if row['status'] == 'answered':
                raise ApiError(409, 'question_already_answered')

            faq_id = None
            if add_to_faq:
                faq_id = self._faq.add_in_transaction(
                    connection,
                    str(row['slug']),
                    str(row['locale']),
                    str(row['q']),
                    answer,
                )
            connection.execute(
                "UPDATE questions SET status = 'answered', answer = ?, "
                'answered_at = ?, faq_id = ? WHERE id = ?',
                (answer, answered_at, faq_id, question_id),
            )

        return QuestionRecord(
            id=question_id,
            q=str(row['q']),
            status='answered',
            answer=answer,
            locale=str(row['locale']),
            asked_at=str(row['asked_at']),
            answered_at=answered_at,
            faq_id=faq_id,
        )


def _question_record(row: sqlite3.Row) -> QuestionRecord:
    return QuestionRecord(
        id=str(row['id']),
        q=str(row['q']),
        status=cast(QuestionStatus, str(row['status'])),
        answer=cast(str | None, row['answer']),
        locale=str(row['locale']),
        asked_at=str(row['asked_at']),
        answered_at=cast(str | None, row['answered_at']),
        faq_id=cast(str | None, row['faq_id']),
    )


def _question_not_found() -> ApiError:
    return ApiError(404, 'not_found', {'resource': 'question'})


def _service(request: Request) -> QuestionInbox:
    current = getattr(request.app.state, 'question_inbox', None)
    if isinstance(current, QuestionInbox):
        return current
    deps = cast(_DepsLike, request.app.state.deps)
    service = QuestionInbox(deps.store, deps.crew, deps.clock)
    request.app.state.question_inbox = service
    return service


def _require_organizer(request: Request) -> None:
    deps = cast(_DepsLike, request.app.state.deps)
    OrganizerGuard(deps.settings.organizer_token)(request)


router = APIRouter()


@router.get('/questions/{question_id}', response_model=PublicQuestionResponse)
def get_question(question_id: str, request: Request) -> PublicQuestionResponse:
    return _service(request).get_public(question_id)


@router.get(
    '/events/{slug}/questions',
    response_model=QuestionListResponse,
    dependencies=[Depends(_require_organizer)],
)
def list_questions(
    slug: str,
    request: Request,
    status: QuestionStatus | None = None,
) -> QuestionListResponse:
    return _service(request).list(slug, status)


@router.post(
    '/questions/{question_id}/answer',
    response_model=QuestionRecord,
    dependencies=[Depends(_require_organizer)],
)
def answer_question(
    question_id: str,
    payload: AnswerQuestionRequest,
    request: Request,
) -> QuestionRecord:
    return _service(request).answer(
        question_id,
        payload.answer,
        payload.add_to_faq,
    )
