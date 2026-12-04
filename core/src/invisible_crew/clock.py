from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Protocol


class Clock(Protocol):
    def now(self) -> datetime: ...


class SystemClock:
    def now(self) -> datetime:
        return datetime.now(timezone.utc)


class OffsetClock:
    __slots__ = ("_monotonic", "_monotonic_start", "_start")

    def __init__(
        self,
        start: datetime,
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        _require_aware(start)
        self._start = start
        self._monotonic = monotonic
        self._monotonic_start = monotonic()

    def now(self) -> datetime:
        elapsed = self._monotonic() - self._monotonic_start
        return self._start + timedelta(seconds=elapsed)


@dataclass(frozen=True, slots=True)
class FixedClock:
    current: datetime

    def __post_init__(self) -> None:
        _require_aware(self.current)

    def now(self) -> datetime:
        return self.current


def _require_aware(value: datetime) -> None:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Clock datetimes must include a UTC offset")
