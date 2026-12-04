from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import pytest

from invisible_crew.clock import Clock, FixedClock, OffsetClock, SystemClock


@dataclass(slots=True)
class FakeMonotonic:
    value: float

    def __call__(self) -> float:
        return self.value

    def advance(self, seconds: float) -> None:
        self.value += seconds


def test_system_clock_returns_current_aware_time() -> None:
    before = datetime.now(timezone.utc)

    current = SystemClock().now()

    after = datetime.now(timezone.utc)
    assert before <= current <= after
    assert current.utcoffset() == timedelta(0)


def test_offset_clock_starts_at_demo_now_and_advances_monotonically() -> None:
    start = datetime.fromisoformat("2027-01-09T09:00:00+08:00")
    monotonic = FakeMonotonic(500.0)
    clock = OffsetClock(start, monotonic)

    assert clock.now() == start

    monotonic.advance(12.5)

    assert clock.now() == start + timedelta(seconds=12.5)


def test_fixed_clock_always_returns_its_configured_time() -> None:
    fixed = datetime.fromisoformat("2027-01-09T09:00:00+08:00")
    clock = FixedClock(fixed)

    assert clock.now() == fixed
    assert clock.now() == fixed


@pytest.mark.parametrize("clock_factory", [OffsetClock, FixedClock])
def test_configured_clocks_reject_naive_datetimes(
    clock_factory: Callable[[datetime], Clock],
) -> None:
    naive = datetime(2027, 1, 9, 9, 0)

    with pytest.raises(ValueError, match="UTC offset"):
        clock_factory(naive)
