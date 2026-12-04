from __future__ import annotations

from datetime import date
from typing import Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from invisible_crew.models.series import Slug


class Member(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: Slug
    name: str = Field(min_length=1, max_length=80)
    unavailable: list[date] = Field(default_factory=list, max_length=366)

    @field_validator("unavailable")
    @classmethod
    def validate_unavailable(cls, value: list[date]) -> list[date]:
        if len(value) != len(set(value)):
            raise ValueError("unavailable dates must be unique")
        return sorted(value)


class Assignment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: date
    member_id: str | None
    swapped: bool = False


class Roster(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: str = Field(min_length=1, max_length=40)
    members: list[Member] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def validate_member_ids(self) -> Self:
        ids = [member.id for member in self.members]
        if len(ids) != len(set(ids)):
            raise ValueError("member ids must be unique")
        return self


class RosterResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: str = Field(min_length=1, max_length=40)
    members: list[Member]
    assignments: list[Assignment]
    counts: dict[str, int]
    balanced: bool
