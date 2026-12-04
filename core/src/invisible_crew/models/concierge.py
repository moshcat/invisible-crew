from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from invisible_crew.agent import AgentOutput


class ConciergeAnswer(AgentOutput):
    kind: Literal['answer']
    answer: str = Field(min_length=1)
    document: str = Field(min_length=1)
    section: str = Field(min_length=1)
    quote: str = Field(min_length=1)


class ConciergeNotCovered(AgentOutput):
    kind: Literal['not_covered']


class ConciergeOpinion(AgentOutput):
    kind: Literal['opinion']


class ConciergeOffTopic(AgentOutput):
    kind: Literal['off_topic']


ConciergeOutput = Annotated[
    ConciergeAnswer | ConciergeNotCovered | ConciergeOpinion | ConciergeOffTopic,
    Field(discriminator='kind'),
]


class AskRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')

    q: str = Field(strict=True)


class DocumentSource(BaseModel):
    model_config = ConfigDict(extra='forbid')

    kind: Literal['document'] = 'document'
    document: str
    section: str
    quote: str


class FaqSource(BaseModel):
    model_config = ConfigDict(extra='forbid')

    kind: Literal['faq'] = 'faq'
    faq_id: str


class AnswerResponse(BaseModel):
    model_config = ConfigDict(extra='forbid')

    answer: str
    source: DocumentSource | FaqSource = Field(discriminator='kind')
    locale: str


class ForwardedResponse(BaseModel):
    model_config = ConfigDict(extra='forbid')

    forwarded: Literal[True] = True
    question_id: str


class RefusedResponse(BaseModel):
    model_config = ConfigDict(extra='forbid')

    refused: Literal['opinion_refused', 'out_of_scope']


AskResponse = AnswerResponse | ForwardedResponse | RefusedResponse
