from __future__ import annotations

from collections import Counter
from datetime import date

import pytest

from invisible_crew.models.roster import Member
from invisible_crew.roster import MemberUnavailable, assign, is_balanced, swap


def _members() -> list[Member]:
    return [
        Member(id="m-putu", name="Putu Ardana", unavailable=[date(2027, 1, 23)]),
        Member(id="m-made", name="Made Wulandari"),
        Member(id="m-rizky", name="Rizky Saputra", unavailable=[date(2027, 2, 7)]),
        Member(id="m-nadia", name="Nadia Kirana", unavailable=[date(2027, 1, 9)]),
    ]


def test_sample_rotation_and_balance() -> None:
    members = _members()
    dates = [
        date(2027, 1, 9),
        date(2027, 1, 16),
        date(2027, 1, 23),
        date(2027, 1, 30),
        date(2027, 2, 7),
        date(2027, 2, 13),
    ]
    assignments = assign(members, dates, [member.id for member in members])

    assert [item.member_id for item in assignments] == [
        "m-putu",
        "m-made",
        "m-rizky",
        "m-nadia",
        "m-putu",
        "m-made",
    ]
    counts = Counter(item.member_id for item in assignments)
    assert is_balanced({member.id: counts[member.id] for member in members})


def test_swap_reports_earlier_unavailable_date() -> None:
    members = _members()
    dates = [date(2027, 1, 23), date(2027, 2, 7)]
    assignments = assign(members, dates, [member.id for member in members])
    assignments[0] = assignments[0].model_copy(update={"member_id": "m-rizky"})
    assignments[1] = assignments[1].model_copy(update={"member_id": "m-putu"})

    with pytest.raises(MemberUnavailable) as caught:
        swap(assignments, members, dates[0], dates[1])

    assert caught.value.member_id == "m-putu"
    assert caught.value.date == date(2027, 1, 23)


def test_assign_uses_none_when_everyone_is_unavailable() -> None:
    day = date(2027, 1, 1)
    members = [Member(id="m-one", name="One", unavailable=[day])]
    assert assign(members, [day], ["m-one"])[0].member_id is None
