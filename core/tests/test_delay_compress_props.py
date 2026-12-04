from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from hypothesis import given, settings
from hypothesis import strategies as st

from invisible_crew.delay import plan_compress


@dataclass(frozen=True, slots=True)
class Session:
    id: str
    start: datetime
    end: datetime
    min_minutes: int


@st.composite
def valid_sessions(draw: st.DrawFn) -> list[Session]:
    duration_and_floor = draw(
        st.lists(
            st.integers(min_value=1, max_value=1440).flatmap(
                lambda duration: st.tuples(
                    st.just(duration),
                    st.integers(min_value=1, max_value=duration),
                )
            ),
            max_size=20,
        )
    )
    start = datetime(2027, 1, 1, 0, 0, tzinfo=timezone.utc)
    sessions: list[Session] = []
    for index, (duration, min_minutes) in enumerate(duration_and_floor):
        end = start + timedelta(minutes=duration)
        sessions.append(
            Session(
                id=f's_{index}',
                start=start,
                end=end,
                min_minutes=min_minutes,
            )
        )
        start = end
    return sessions


@settings(max_examples=100)
@given(sessions=valid_sessions(), delay_minutes=st.integers(min_value=1, max_value=240))
def test_compress_overrun_and_minimum_duration_floors_are_exact(
    sessions: list[Session],
    delay_minutes: int,
) -> None:
    """Feature: core, Property 7: Compress plan overrun and floor are exact.

    **Validates: Requirements 7.10**
    """
    slack = sum(
        (session.end - session.start) // timedelta(minutes=1)
        - session.min_minutes
        for session in sessions
    )
    minimums = {session.id: session.min_minutes for session in sessions}

    plan = plan_compress(sessions, delay_minutes)

    assert plan.overrun_minutes == max(0, delay_minutes - slack)
    for session in plan.sessions:
        duration = (session.end - session.start) // timedelta(minutes=1)
        assert duration >= minimums[session.id]
