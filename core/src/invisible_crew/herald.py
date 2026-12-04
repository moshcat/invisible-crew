from __future__ import annotations

from collections.abc import Mapping
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from jinja2 import DictLoader, Environment, StrictUndefined, meta
from jinja2.exceptions import TemplateError

from invisible_crew.crew import Crew
from invisible_crew.models.series import (
    MoveException,
    Occurrence,
    SeriesDef,
    SeriesException,
)

_TEMPLATE_VARIABLES: dict[str, frozenset[str]] = {
    'reminder_day_before': frozenset(
        {'title', 'location', 'date_text', 'start_time', 'end_time', 'tz_label'}
    ),
    'reminder_hour_before': frozenset(
        {'title', 'location', 'date_text', 'start_time', 'end_time', 'tz_label'}
    ),
    'reminder_session_start': frozenset(
        {'title', 'location', 'date_text', 'start_time', 'end_time', 'tz_label'}
    ),
    'occurrence_moved': frozenset(
        {
            'title',
            'location',
            'old_date_text',
            'new_date_text',
            'start_time',
            'end_time',
            'tz_label',
        }
    ),
    'occurrence_skipped': frozenset({'title', 'date_text', 'tz_label'}),
    'delay_notice': frozenset(
        {
            'title',
            'delay_minutes',
            'first_session_title',
            'first_session_start',
            'ends_at',
            'overrun_minutes',
            'tz_label',
        }
    ),
}
_INTEGER_VARIABLES = frozenset({'delay_minutes', 'overrun_minutes'})
_WEEKDAYS = {
    'id': ('Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'),
    'en': ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'),
}
_MONTHS = {
    'id': ('Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'),
    'en': ('Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'),
}


class HeraldRenderError(ValueError):
    def __init__(
        self,
        template: str,
        locale: str,
        variable: str | None,
        reason: str,
    ) -> None:
        self.template = template
        self.locale = locale
        self.variable = variable
        self.reason = reason
        detail = f" variable '{variable}'" if variable is not None else ''
        super().__init__(f"template '{template}' locale '{locale}'{detail}: {reason}")


class HeraldService:
    def __init__(self, crew: Crew) -> None:
        self.crew = crew

    def template_exists(self, template: str, locale: str | None = None) -> bool:
        if template not in _TEMPLATE_VARIABLES:
            return False
        selected_locale = locale or self.crew.default_locale
        return self._template_path(template, selected_locale) is not None

    def render(
        self,
        template: str,
        locale: str,
        ctx: Mapping[str, object],
    ) -> str:
        expected = _TEMPLATE_VARIABLES.get(template)
        if expected is None:
            raise HeraldRenderError(template, locale, None, 'template is not allowed')
        if locale not in self.crew.locales:
            raise HeraldRenderError(template, locale, None, 'locale is not supported')

        actual = frozenset(ctx)
        missing = sorted(expected - actual)
        if missing:
            raise HeraldRenderError(template, locale, missing[0], 'missing variable')
        extra = sorted(actual - expected)
        if extra:
            raise HeraldRenderError(template, locale, extra[0], 'extra variable')
        for variable in sorted(expected):
            value = ctx[variable]
            expected_type = int if variable in _INTEGER_VARIABLES else str
            if type(value) is not expected_type:
                raise HeraldRenderError(
                    template,
                    locale,
                    variable,
                    f'expected {expected_type.__name__}',
                )

        path = self._template_path(template, locale)
        if path is None:
            raise HeraldRenderError(template, locale, None, 'template file is missing')
        try:
            source = path.read_text(encoding='utf-8')
        except OSError as exc:
            raise HeraldRenderError(template, locale, None, 'template cannot be read') from exc

        environment = _environment({path.name: source})
        try:
            parsed = environment.parse(source)
        except TemplateError as exc:
            raise HeraldRenderError(template, locale, None, str(exc)) from exc
        disallowed = sorted(meta.find_undeclared_variables(parsed) - expected)
        if disallowed:
            raise HeraldRenderError(
                template,
                locale,
                disallowed[0],
                'variable is not allowed',
            )
        try:
            return environment.get_template(path.name).render(dict(ctx))
        except TemplateError as exc:
            raise HeraldRenderError(template, locale, None, str(exc)) from exc

    def render_all(
        self,
        template: str,
        contexts: Mapping[str, Mapping[str, object]],
    ) -> dict[str, str]:
        return {
            locale: self.render(template, locale, contexts[locale])
            for locale in self.crew.locales
        }

    def reminder_context(
        self,
        series: SeriesDef,
        occurrence: Occurrence,
        locale: str,
    ) -> dict[str, object]:
        timezone = ZoneInfo(series.timezone)
        start = occurrence.start.astimezone(timezone)
        end = occurrence.end.astimezone(timezone)
        return {
            'title': series.title,
            'location': series.location,
            'date_text': format_date(start.date(), locale),
            'start_time': format_time(start),
            'end_time': format_time(end),
            'tz_label': timezone_label(start, timezone),
        }

    def exception_context(
        self,
        series: SeriesDef,
        exception: SeriesException,
        occurrence: Occurrence | None,
        locale: str,
    ) -> dict[str, object]:
        timezone = ZoneInfo(series.timezone)
        original_start = datetime.combine(
            exception.date,
            series.start_time,
            tzinfo=timezone,
        )
        if not isinstance(exception, MoveException):
            return {
                'title': series.title,
                'date_text': format_date(exception.date, locale),
                'tz_label': timezone_label(original_start, timezone),
            }
        if occurrence is None:
            raise ValueError('a moved occurrence is required')
        start = occurrence.start.astimezone(timezone)
        end = occurrence.end.astimezone(timezone)
        return {
            'title': series.title,
            'location': series.location,
            'old_date_text': format_date(exception.date, locale),
            'new_date_text': format_date(start.date(), locale),
            'start_time': format_time(start),
            'end_time': format_time(end),
            'tz_label': timezone_label(start, timezone),
        }

    def delay_context(
        self,
        *,
        title: str,
        timezone_name: str,
        delay_minutes: int,
        first_session_title: str,
        first_session_start: datetime,
        ends_at: datetime,
        overrun_minutes: int,
    ) -> dict[str, dict[str, object]]:
        timezone = ZoneInfo(timezone_name)
        start = first_session_start.astimezone(timezone)
        end = ends_at.astimezone(timezone)
        return {
            locale: {
                'title': title,
                'delay_minutes': delay_minutes,
                'first_session_title': first_session_title,
                'first_session_start': format_time(start),
                'ends_at': format_time(end),
                'overrun_minutes': overrun_minutes,
                'tz_label': timezone_label(start, timezone),
            }
            for locale in self.crew.locales
        }

    def _template_path(self, template: str, locale: str) -> Path | None:
        for candidate_locale in dict.fromkeys((locale, self.crew.default_locale)):
            root = (self.crew.root / 'templates' / candidate_locale).resolve()
            candidate = (root / f'{template}.j2').resolve()
            if candidate.is_relative_to(root) and candidate.is_file():
                return candidate
        return None


def format_date(value: date, locale: str) -> str:
    try:
        weekdays = _WEEKDAYS[locale]
        months = _MONTHS[locale]
    except KeyError as exc:
        raise ValueError(f'unsupported locale: {locale}') from exc
    return f'{weekdays[value.weekday()]}, {value.day} {months[value.month - 1]} {value.year}'


def format_time(value: datetime) -> str:
    return value.strftime('%H:%M')


def timezone_label(value: datetime, timezone: ZoneInfo) -> str:
    return value.astimezone(timezone).tzname() or timezone.key


def _environment(templates: Mapping[str, str]) -> Environment:
    environment = Environment(
        loader=DictLoader(dict(templates)),
        undefined=StrictUndefined,
        autoescape=False,
        keep_trailing_newline=False,
    )
    environment.globals.clear()
    environment.filters.clear()
    environment.tests.clear()
    return environment
