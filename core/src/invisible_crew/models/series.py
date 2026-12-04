from __future__ import annotations

from datetime import date, datetime, time
from typing import Annotated, Literal, Self, TypeAlias
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Weekday: TypeAlias = Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
Slug: TypeAlias = Annotated[
    str,
    Field(max_length=64, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$"),
]


class Recurrence(BaseModel):
    model_config = ConfigDict(extra="forbid")

    freq: Literal["daily", "weekly", "monthly"]
    interval: int = Field(ge=1)
    weekdays: list[Weekday] | None = None
    start_date: date
    until: date | None = None
    count: int | None = Field(default=None, ge=1, le=520)

    @model_validator(mode="after")
    def validate_rule(self) -> Self:
        if (self.until is None) == (self.count is None):
            raise ValueError("exactly one of until or count must be set")
        if self.freq == "weekly":
            if not self.weekdays:
                raise ValueError("weekdays are required for weekly recurrence")
            if len(set(self.weekdays)) != len(self.weekdays):
                raise ValueError("weekdays must be unique")
        elif self.weekdays is not None:
            raise ValueError("weekdays are forbidden except for weekly recurrence")
        return self


class AgendaItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    minutes: int = Field(ge=1)
    min_minutes: int | None = Field(default=None, ge=1)

    @model_validator(mode="after")
    def validate_min_minutes(self) -> Self:
        if self.min_minutes is not None and self.min_minutes > self.minutes:
            raise ValueError("min_minutes must be at most minutes")
        return self


class ReminderCfg(BaseModel):
    model_config = ConfigDict(extra="forbid")

    template: str
    before_minutes: int = Field(ge=0)


class SeriesDef(BaseModel):
    model_config = ConfigDict(extra="forbid")

    slug: Slug
    title: str
    timezone: str
    location: str
    recurrence: Recurrence
    start_time: time
    agenda: list[AgendaItem]
    reminders: list[ReminderCfg] | None = None

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as error:
            raise ValueError("timezone must be an IANA timezone name") from error
        return value

    @model_validator(mode="after")
    def validate_occurrence_length(self) -> Self:
        length = sum(item.minutes for item in self.agenda)
        if not 1 <= length <= 1440:
            raise ValueError("occurrence length must be from 1 to 1440 minutes")
        return self


class Occurrence(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: date
    start: datetime
    end: datetime
    moved_from: date | None = None

    @model_validator(mode="after")
    def validate_datetimes(self) -> Self:
        if self.start.utcoffset() is None or self.end.utcoffset() is None:
            raise ValueError("occurrence datetimes must include an offset")
        if self.end <= self.start:
            raise ValueError("occurrence end must be after start")
        return self


class SkipException(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: date
    action: Literal["skip"]


class MoveException(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: date
    action: Literal["move"]
    to: datetime

    @field_validator("to")
    @classmethod
    def validate_to_has_offset(cls, value: datetime) -> datetime:
        if value.utcoffset() is None:
            raise ValueError("to must include an offset")
        return value


SeriesException: TypeAlias = Annotated[
    SkipException | MoveException,
    Field(discriminator="action"),
]
Exc: TypeAlias = SeriesException
