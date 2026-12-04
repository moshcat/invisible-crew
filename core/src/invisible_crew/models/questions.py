from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

QuestionStatus = Literal['pending', 'answered']


class QuestionRecord(BaseModel):
    model_config = ConfigDict(extra='forbid')

    id: str
    q: str
    status: QuestionStatus
    answer: str | None
    locale: str
    asked_at: str
    answered_at: str | None
    faq_id: str | None


class PublicQuestionResponse(BaseModel):
    model_config = ConfigDict(extra='forbid')

    id: str
    status: QuestionStatus
    answer: str | None


class QuestionListResponse(BaseModel):
    model_config = ConfigDict(extra='forbid')

    questions: list[QuestionRecord]


class AnswerQuestionRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')

    answer: str = Field(strict=True, min_length=1, max_length=2000)
    add_to_faq: bool = Field(default=False, strict=True)
