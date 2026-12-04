from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from hypothesis import given, settings
from hypothesis import strategies as st

from invisible_crew.delay import plan_compress, plan_shift


@dataclass(frozen=True, slots=True)
class Session:
    id: str
    start: datetime
    end: datetime
    min_minutes: int


@st.composite
def remaining_session_lists(draw: st.DrawFn) -> list[Session]:
    count = draw(st.integers(min_value=0, max_value=20))
    cursor = datetime(2020, 1, 1, tzinfo=timezone.utc) + timedelta(
        minutes=draw(st.integers(min_value=0, max_value=5_000_000))
    )
    sessions: list[Session] = []

    for index in range(count):
        cursor += timedelta(minutes=draw(st.integers(min_value=0, max_value=120)))
        length = draw(st.integers(min_value=1, max_value=1440))
        end = cursor + timedelta(minutes=length)
        sessions.append(
            Session(
                id=f"session-{index}",
                start=cursor,
                end=end,
                min_minutes=draw(st.integers(min_value=1, max_value=length)),
            )
        )
        cursor = end

    return sessions


# **Feature: core, Property 5: Delay plans preserve order, non-overlap and the session set**
# **Validates: Requirements 7.8**
@settings(max_examples=100)
@given(
    remaining=remaining_session_lists(),
    minutes=st.integers(min_value=1, max_value=240),
)
def test_delay_plans_preserve_structure(
    remaining: list[Session],
    minutes: int,
) -> None:
    expected_ids = [session.id for session in remaining]

    for planner in (plan_shift, plan_compress):
        planned = planner(remaining, minutes).sessions

        assert [session.id for session in planned] == expected_ids
        assert all(
            previous.end <= current.start
            for previous, current in zip(planned, planned[1:])
        )
