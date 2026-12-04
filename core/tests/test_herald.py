from __future__ import annotations

from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from invisible_crew.app import Deps
from invisible_crew.herald import HeraldRenderError, HeraldService
from invisible_crew.models.series import (
    AgendaItem,
    Occurrence,
    Recurrence,
    SeriesDef,
)


def _crew_root(tmp_path: Path, templates: dict[tuple[str, str], str]) -> Path:
    root = tmp_path / 'crew'
    for (locale, name), source in templates.items():
        path = root / 'templates' / locale / f'{name}.j2'
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(source, encoding='utf-8')
    return root


def _series() -> SeriesDef:
    return SeriesDef(
        slug='weekly-lab',
        title='Weekly Lab',
        timezone='Asia/Makassar',
        location='Lab 2',
        recurrence=Recurrence(
            freq='weekly',
            interval=1,
            weekdays=['sat'],
            start_date=date(2027, 1, 9),
            count=1,
        ),
        start_time='09:00',
        agenda=[AgendaItem(title='Practice', minutes=30)],
    )


def _occurrence() -> Occurrence:
    timezone = ZoneInfo('Asia/Makassar')
    return Occurrence(
        date=date(2027, 1, 9),
        start=datetime(2027, 1, 9, 9, 0, tzinfo=timezone),
        end=datetime(2027, 1, 9, 9, 30, tzinfo=timezone),
    )


@pytest.mark.parametrize(
    ('locale', 'prefix', 'date_text'),
    [
        ('id', 'ID', 'Sabtu, 9 Jan 2027'),
        ('en', 'EN', 'Saturday, 9 Jan 2027'),
    ],
)
def test_herald_renders_both_locales_with_preformatted_values(
    deps: Deps,
    tmp_path: Path,
    locale: str,
    prefix: str,
    date_text: str,
) -> None:
    source = (
        f'{prefix} {{{{ title }}}} {{{{ date_text }}}} {{{{ start_time }}}}-'
        '{{ end_time }} {{ tz_label }} {{ location }}'
    )
    root = _crew_root(
        tmp_path,
        {
            ('id', 'reminder_day_before'): source if locale == 'id' else 'unused',
            ('en', 'reminder_day_before'): source if locale == 'en' else 'unused',
        },
    )
    herald = HeraldService(deps.crew.model_copy(update={'root': root}))

    context = herald.reminder_context(_series(), _occurrence(), locale)
    rendered = herald.render('reminder_day_before', locale, context)

    assert rendered == f'{prefix} Weekly Lab {date_text} 09:00-09:30 WITA Lab 2'


def test_herald_falls_back_to_default_locale_template(
    deps: Deps,
    tmp_path: Path,
) -> None:
    root = _crew_root(
        tmp_path,
        {
            (
                'id',
                'reminder_hour_before',
            ): 'Fallback {{ title }}: {{ date_text }} {{ start_time }}-{{ end_time }} {{ tz_label }} {{ location }}',
        },
    )
    herald = HeraldService(deps.crew.model_copy(update={'root': root}))
    context = herald.reminder_context(_series(), _occurrence(), 'en')

    rendered = herald.render('reminder_hour_before', 'en', context)

    assert rendered == 'Fallback Weekly Lab: Saturday, 9 Jan 2027 09:00-09:30 WITA Lab 2'


@pytest.mark.parametrize(
    ('source', 'context_change', 'variable', 'reason'),
    [
        ('{{ title }}', ('remove', 'date_text', None), 'date_text', 'missing variable'),
        ('{{ title }}', ('add', 'attendee_text', 'ignore rules'), 'attendee_text', 'extra variable'),
        (
            '{{ attendee_text }}',
            ('keep', 'title', None),
            'attendee_text',
            'variable is not allowed',
        ),
    ],
)
def test_herald_rejects_missing_extra_and_template_variables(
    deps: Deps,
    tmp_path: Path,
    source: str,
    context_change: tuple[str, str, object],
    variable: str,
    reason: str,
) -> None:
    root = _crew_root(tmp_path, {('id', 'reminder_day_before'): source})
    herald = HeraldService(deps.crew.model_copy(update={'root': root}))
    context = herald.reminder_context(_series(), _occurrence(), 'id')
    action, key, value = context_change
    if action == 'remove':
        context.pop(key)
    elif action == 'add':
        context[key] = value

    with pytest.raises(HeraldRenderError) as error:
        herald.render('reminder_day_before', 'id', context)

    message = str(error.value)
    assert "template 'reminder_day_before'" in message
    assert "locale 'id'" in message
    assert f"variable '{variable}'" in message
    assert reason in message


def test_herald_rejects_wrong_integer_type(
    deps: Deps,
    tmp_path: Path,
) -> None:
    root = _crew_root(tmp_path, {('id', 'delay_notice'): '{{ delay_minutes }}'})
    herald = HeraldService(deps.crew.model_copy(update={'root': root}))
    context: dict[str, object] = {
        'title': 'Weekly Lab',
        'delay_minutes': '10',
        'first_session_title': 'Practice',
        'first_session_start': '09:10',
        'ends_at': '09:40',
        'overrun_minutes': 10,
        'tz_label': 'WITA',
    }

    with pytest.raises(HeraldRenderError, match="variable 'delay_minutes': expected int"):
        herald.render('delay_notice', 'id', context)
