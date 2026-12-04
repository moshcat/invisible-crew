from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone

from hypothesis import given, settings
from hypothesis import strategies as st

from invisible_crew.models.series import (
    AgendaItem,
    MoveException,
    Recurrence,
    SeriesDef,
    SeriesException,
    SkipException,
)
from invisible_crew.schedule import base_dates, expand

_WEEKDAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


@st.composite
def recurrences(draw: st.DrawFn) -> Recurrence:
    freq = draw(st.sampled_from(("daily", "weekly", "monthly")))
    interval = draw(st.integers(min_value=1, max_value=6))
    start_date = draw(
        st.dates(
            min_value=date(2020, 1, 1),
            max_value=date(2035, 12, 31),
        )
    )
    count = draw(st.integers(min_value=1, max_value=20))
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
    counted = Recurrence(
        freq=freq,
        interval=interval,
        weekdays=weekdays,
        start_date=start_date,
        count=count,
    )
    if draw(st.booleans()):
        return counted

    return Recurrence(
        freq=freq,
        interval=interval,
        weekdays=weekdays,
        start_date=start_date,
        until=base_dates(counted)[-1],
    )


@st.composite
def expansion_cases(
    draw: st.DrawFn,
) -> tuple[SeriesDef, list[SeriesException]]:
    recurrence = draw(recurrences())
    dates = base_dates(recurrence)
    exception_dates = draw(
        st.sets(
            st.sampled_from(dates),
            min_size=1,
            max_size=len(dates),
        )
    )
    actions = draw(
        st.lists(
            st.sampled_from(("skip", "move")),
            min_size=len(exception_dates),
            max_size=len(exception_dates),
        )
    )
    move_count = actions.count("move")
    move_offsets = iter(
        sorted(
            draw(
                st.sets(
                    st.integers(min_value=1, max_value=365),
                    min_size=move_count,
                    max_size=move_count,
                )
            )
        )
    )
    move_time = draw(st.times(timezones=st.just(timezone.utc)))
    last_base_date = max(dates)
    exceptions: list[SeriesException] = []

    for exception_date, action in zip(sorted(exception_dates), actions, strict=True):
        if action == "skip":
            exceptions.append(SkipException(date=exception_date, action="skip"))
            continue

        destination = last_base_date + timedelta(days=next(move_offsets))
        exceptions.append(
            MoveException(
                date=exception_date,
                action="move",
                to=datetime.combine(destination, move_time),
            )
        )

    series = SeriesDef(
        slug="generated-series",
        title="Generated Series",
        timezone="UTC",
        location="Generated Room",
        recurrence=recurrence,
        start_time=time(9, 0),
        agenda=[AgendaItem(title="Session", minutes=60)],
    )
    return series, exceptions


# **Feature: core, Property 2: Series expansion excludes skips, includes moves once, never collides**
# **Validates: Requirements 4.4, 4.5, 4.6, 4.10**
@settings(max_examples=100)
@given(case=expansion_cases())
def test_expansion_excludes_skips_includes_moves_once_and_never_collides(
    case: tuple[SeriesDef, list[SeriesException]],
) -> None:
    series, exceptions = case
    occurrences = expand(series, exceptions)
    occurrence_dates = [occurrence.date for occurrence in occurrences]
    skipped_dates = {
        exception.date
        for exception in exceptions
        if isinstance(exception, SkipException)
    }

    assert skipped_dates.isdisjoint(occurrence_dates)

    for moved in (
        exception for exception in exceptions if isinstance(exception, MoveException)
    ):
        matches = [
            occurrence
            for occurrence in occurrences
            if occurrence.moved_from == moved.date
        ]
        assert len(matches) == 1
        assert matches[0].start == moved.to
        assert matches[0].date == moved.to.date()

    assert len(occurrence_dates) == len(set(occurrence_dates))
