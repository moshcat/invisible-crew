from __future__ import annotations

import calendar
from collections.abc import Sequence
from datetime import date, datetime, timedelta
from fractions import Fraction
from zoneinfo import ZoneInfo

from invisible_crew.models.series import (
    MoveException,
    Occurrence,
    Recurrence,
    SeriesDef,
    SeriesException,
    SkipException,
)

_WEEKDAY_INDEX = {
    "mon": 0,
    "tue": 1,
    "wed": 2,
    "thu": 3,
    "fri": 4,
    "sat": 5,
    "sun": 6,
}


def derive_min_minutes(minutes: int, compress_min: float, unit: int) -> int:
    if minutes < 1:
        raise ValueError("minutes must be at least 1")
    if not 0 < compress_min <= 1:
        raise ValueError("compress_min must be greater than 0 and at most 1")
    if unit < 1:
        raise ValueError("unit must be at least 1")

    units = Fraction(minutes) * Fraction(str(compress_min)) / unit
    rounded_units = -(-units.numerator // units.denominator)
    return min(minutes, rounded_units * unit)


def base_dates(recurrence: Recurrence) -> list[date]:
    if recurrence.freq == "daily":
        return _daily_dates(recurrence)
    if recurrence.freq == "weekly":
        return _weekly_dates(recurrence)
    return _monthly_dates(recurrence)


def expand(
    series: SeriesDef,
    exceptions: Sequence[SeriesException] = (),
) -> list[Occurrence]:
    exception_by_date: dict[date, SeriesException] = {}
    for exception in exceptions:
        if exception.date in exception_by_date:
            raise ValueError(f"multiple exceptions for {exception.date.isoformat()}")
        exception_by_date[exception.date] = exception

    timezone = ZoneInfo(series.timezone)
    length = timedelta(minutes=sum(item.minutes for item in series.agenda))
    occurrences: list[Occurrence] = []

    for occurrence_date in base_dates(series.recurrence):
        exception = exception_by_date.get(occurrence_date)
        if isinstance(exception, SkipException):
            continue

        if isinstance(exception, MoveException):
            start = exception.to.astimezone(timezone)
            moved_from = occurrence_date
        else:
            start = datetime.combine(
                occurrence_date,
                series.start_time,
                tzinfo=timezone,
            )
            moved_from = None

        occurrences.append(
            Occurrence(
                date=start.date(),
                start=start,
                end=start + length,
                moved_from=moved_from,
            )
        )

    occurrences.sort(key=lambda occurrence: occurrence.start)
    occurrence_dates = [occurrence.date for occurrence in occurrences]
    if len(set(occurrence_dates)) != len(occurrence_dates):
        raise ValueError("expanded occurrences must have unique dates")
    return occurrences


def _daily_dates(recurrence: Recurrence) -> list[date]:
    result: list[date] = []
    current = recurrence.start_date
    step = timedelta(days=recurrence.interval)

    while not _is_complete(recurrence, result, current):
        result.append(current)
        current += step
    return result


def _weekly_dates(recurrence: Recurrence) -> list[date]:
    result: list[date] = []
    week_start = recurrence.start_date - timedelta(days=recurrence.start_date.weekday())
    weekday_indexes = sorted(_WEEKDAY_INDEX[weekday] for weekday in recurrence.weekdays or [])
    step = timedelta(weeks=recurrence.interval)

    while recurrence.until is None or week_start <= recurrence.until:
        for weekday_index in weekday_indexes:
            candidate = week_start + timedelta(days=weekday_index)
            if candidate < recurrence.start_date:
                continue
            if recurrence.until is not None and candidate > recurrence.until:
                return result
            result.append(candidate)
            if recurrence.count is not None and len(result) == recurrence.count:
                return result
        week_start += step
    return result


def _monthly_dates(recurrence: Recurrence) -> list[date]:
    result: list[date] = []
    month_offset = 0
    day = recurrence.start_date.day

    while True:
        year, month = _shift_month(
            recurrence.start_date.year,
            recurrence.start_date.month,
            month_offset,
        )
        first_of_month = date(year, month, 1)
        if recurrence.until is not None and first_of_month > recurrence.until:
            return result

        if day <= calendar.monthrange(year, month)[1]:
            candidate = date(year, month, day)
            if recurrence.until is not None and candidate > recurrence.until:
                return result
            result.append(candidate)
            if recurrence.count is not None and len(result) == recurrence.count:
                return result

        month_offset += recurrence.interval


def _shift_month(year: int, month: int, offset: int) -> tuple[int, int]:
    absolute_month = year * 12 + month - 1 + offset
    shifted_year, zero_based_month = divmod(absolute_month, 12)
    return shifted_year, zero_based_month + 1


def _is_complete(recurrence: Recurrence, result: list[date], candidate: date) -> bool:
    if recurrence.count is not None:
        return len(result) >= recurrence.count
    return recurrence.until is not None and candidate > recurrence.until
