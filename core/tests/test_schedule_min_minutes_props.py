from __future__ import annotations

from fractions import Fraction

from hypothesis import given, settings, strategies as st

from invisible_crew.schedule import derive_min_minutes


@given(
    minutes=st.integers(min_value=1, max_value=1440),
    compress_min=st.floats(
        min_value=1e-12,
        max_value=1.0,
        allow_nan=False,
        allow_infinity=False,
    ),
    unit=st.sampled_from((1, 5, 10, 15)),
)
@settings(max_examples=100)
def test_derive_min_minutes_is_bounded_and_exactly_unit_rounded(
    minutes: int,
    compress_min: float,
    unit: int,
) -> None:
    """Property 4: Derived min_minutes is bounded and unit-rounded.

    **Validates: Requirements 4.8**
    """
    scaled = Fraction(minutes) * Fraction(str(compress_min))
    unit_denominator = scaled.denominator * unit
    rounded_units = -(-scaled.numerator // unit_denominator)
    expected = min(minutes, rounded_units * unit)

    result = derive_min_minutes(minutes, compress_min, unit)

    assert result == expected
    assert 1 <= result <= minutes
    assert result == minutes or result % unit == 0
