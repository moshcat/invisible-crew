from __future__ import annotations

from collections import Counter
from collections.abc import Mapping, Sequence
from datetime import date

from invisible_crew.models.roster import Assignment, Member


class MemberUnavailable(ValueError):
    def __init__(self, member_id: str, unavailable_date: date) -> None:
        self.member_id = member_id
        self.date = unavailable_date
        super().__init__(f"{member_id} is unavailable on {unavailable_date.isoformat()}")


class SwapInvalid(ValueError):
    pass


def assign(
    members: Sequence[Member],
    occurrence_dates: Sequence[date],
    rotation_order: Sequence[str],
) -> list[Assignment]:
    member_by_id = {member.id: member for member in members}
    if len(member_by_id) != len(members):
        raise ValueError("member ids must be unique")
    if len(rotation_order) != len(set(rotation_order)):
        raise ValueError("rotation_order must be unique")
    if set(rotation_order) != set(member_by_id):
        raise ValueError("rotation_order must contain every member exactly once")

    counts = Counter[str]({member_id: 0 for member_id in rotation_order})
    last_index = -1
    result: list[Assignment] = []
    for occurrence_date in sorted(occurrence_dates):
        available = {
            member.id
            for member in members
            if occurrence_date not in member.unavailable
        }
        if not available:
            result.append(Assignment(date=occurrence_date, member_id=None))
            continue

        minimum = min(counts[member_id] for member_id in available)
        chosen_index = next(
            index
            for index in (
                (last_index + offset) % len(rotation_order)
                for offset in range(1, len(rotation_order) + 1)
            )
            if rotation_order[index] in available
            and counts[rotation_order[index]] == minimum
        )
        member_id = rotation_order[chosen_index]
        counts[member_id] += 1
        last_index = chosen_index
        result.append(Assignment(date=occurrence_date, member_id=member_id))
    return result


def swap(
    assignments: Sequence[Assignment],
    members: Sequence[Member],
    d1: date,
    d2: date,
) -> list[Assignment]:
    if d1 == d2:
        raise SwapInvalid("swap dates must differ")
    by_date = {assignment.date: assignment for assignment in assignments}
    first = by_date.get(d1)
    second = by_date.get(d2)
    if first is None or second is None:
        raise SwapInvalid("both dates must be assigned")
    if first.member_id is None or second.member_id is None:
        raise SwapInvalid("unassigned dates cannot be swapped")
    if first.member_id == second.member_id:
        raise SwapInvalid("assignments must have different members")

    member_by_id = {member.id: member for member in members}
    failures: list[tuple[date, str]] = []
    if d2 in member_by_id[first.member_id].unavailable:
        failures.append((d2, first.member_id))
    if d1 in member_by_id[second.member_id].unavailable:
        failures.append((d1, second.member_id))
    if failures:
        unavailable_date, member_id = min(failures)
        raise MemberUnavailable(member_id, unavailable_date)

    return [
        assignment.model_copy(
            update={"member_id": second.member_id, "swapped": True}
        )
        if assignment.date == d1
        else assignment.model_copy(
            update={"member_id": first.member_id, "swapped": True}
        )
        if assignment.date == d2
        else assignment.model_copy()
        for assignment in assignments
    ]


def is_balanced(counts: Mapping[str, int]) -> bool:
    if not counts:
        return True
    values = counts.values()
    return max(values) - min(values) <= 1
