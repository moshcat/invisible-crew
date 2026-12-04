from __future__ import annotations

from datetime import date, time, timedelta

from hypothesis import given, settings
from hypothesis import strategies as st

from invisible_crew.models.series import AgendaItem, Recurrence, SeriesDef
from invisible_crew.schedule import expand

_WEEKDAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
_TIMEZONES = (
    "UTC",
    "Asia/Makassar",
    "America/New_York",
    "Europe/Berlin",
    "Australia/Sydney",
)


@st.composite
def valid_recurrences(draw: st.DrawFn) -> Recurrence:
    freq = draw(st.sampled_from(("daily", "weekly", "monthly")))
    start_date = draw(
        st.dates(
            min_value=date(2000, 1, 1),
            max_value=date(2040, 12, 31),
        )
    )
    weekdays = (
        draw(
            st.lists(
                st.sampled_from(_WEEKDAYS),
                min_size=1,
                max_size=len(_WEEKDAYS),
                unique=True,
            )
        )
        if freq == "weekly"
        else None
    )

    if draw(st.booleans()):
        count = draw(st.integers(min_value=1, max_value=40))
        until = None
    else:
        count = None
        until = start_date + timedelta(
            days=draw(st.integers(min_value=0, max_value=400))
        )

    return Recurrence(
        freq=freq,
        interval=draw(st.integers(min_value=1, max_value=12)),
        weekdays=weekdays,
        start_date=start_date,
        until=until,
        count=count,
    )


@st.composite
def valid_series(draw: st.DrawFn) -> SeriesDef:
    return SeriesDef(
        slug="determinism-check",
        title="Determinism check",
        timezone=draw(st.sampled_from(_TIMEZONES)),
        location="Test room",
        recurrence=draw(valid_recurrences()),
        start_time=time(
            hour=draw(st.integers(min_value=0, max_value=23)),
            minute=draw(st.integers(min_value=0, max_value=59)),
        ),
        agenda=[
            AgendaItem(
                title="Session",
                minutes=draw(st.integers(min_value=1, max_value=1440)),
            )
        ],
    )


@settings(max_examples=100)
@given(series=valid_series())
def test_series_expansion_is_deterministic(series: SeriesDef) -> None:
    """Feature: core, Property 3: Series expansion is deterministic.

    **Validates: Requirements 4.11**
    """
    assert expand(series) == expand(series)
