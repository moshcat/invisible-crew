from __future__ import annotations

from datetime import date, datetime
from typing import Literal, Self, TypeAlias
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import ConfigDict, Field, field_validator, model_validator

from invisible_crew.agent import AgentOutput
from invisible_crew.models.series import Slug

ProgramWarningCode: TypeAlias = Literal[
    "min_minutes_defaulted",
    "timezone_defaulted",
    "date_inferred",
    "low_confidence",
    "source_conflict",
]


class ProgramWarning(AgentOutput):
    code: ProgramWarningCode
    path: str = Field(min_length=1)


class ProgramDraftSession(AgentOutput):
    id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    start: datetime
    end: datetime
    min_minutes: int | None = Field(default=None, ge=1)
    location: str = Field(min_length=1)

    @model_validator(mode="after")
    def validate_times(self) -> Self:
        if self.start.utcoffset() is None or self.end.utcoffset() is None:
            raise ValueError("session datetimes must include an offset")
        if self.end <= self.start:
            raise ValueError("session end must be after start")
        duration = int((self.end - self.start).total_seconds() // 60)
        if self.min_minutes is not None and self.min_minutes > duration:
            raise ValueError("min_minutes must be at most the session duration")
        return self


class Session(ProgramDraftSession):
    min_minutes: int = Field(ge=1)


class ProgramDraftPhase(AgentOutput):
    id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    start_date: date
    end_date: date
    sessions: list[ProgramDraftSession] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_dates(self) -> Self:
        if self.end_date < self.start_date:
            raise ValueError("phase end_date must not precede start_date")
        return self


class Phase(AgentOutput):
    id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    start_date: date
    end_date: date
    sessions: list[Session] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_dates(self) -> Self:
        if self.end_date < self.start_date:
            raise ValueError("phase end_date must not precede start_date")
        return self


class ProgramDraft(AgentOutput):
    title: str = Field(min_length=1)
    timezone: str | None = None
    phases: list[ProgramDraftPhase]
    warnings: list[ProgramWarning] = Field(default_factory=list)

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str | None) -> str | None:
        if value is None:
            return None
        _validate_timezone(value)
        return value

    @model_validator(mode="after")
    def validate_ids(self) -> Self:
        _validate_unique_ids(self.phases)
        return self


class Program(AgentOutput):
    model_config = ConfigDict(extra="forbid")

    slug: Slug
    title: str = Field(min_length=1)
    timezone: str
    status: Literal["draft", "confirmed"]
    revision: int = Field(ge=1)
    phases: list[Phase]
    warnings: list[ProgramWarning] = Field(default_factory=list)

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        _validate_timezone(value)
        return value

    @model_validator(mode="after")
    def validate_ids(self) -> Self:
        _validate_unique_ids(self.phases)
        return self


def _validate_timezone(value: str) -> None:
    try:
        ZoneInfo(value)
    except ZoneInfoNotFoundError as error:
        raise ValueError("timezone must be an IANA timezone name") from error


def _validate_unique_ids(phases: list[ProgramDraftPhase] | list[Phase]) -> None:
    phase_ids = [phase.id for phase in phases]
    if len(phase_ids) != len(set(phase_ids)):
        raise ValueError("phase ids must be unique")
    session_ids = [session.id for phase in phases for session in phase.sessions]
    if len(session_ids) != len(set(session_ids)):
        raise ValueError("session ids must be unique")
