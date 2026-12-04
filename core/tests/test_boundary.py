from __future__ import annotations

from pathlib import Path

_REPOSITORY_ROOT = Path(__file__).resolve().parents[2]
_SOURCE_ROOTS = (
    _REPOSITORY_ROOT / "core" / "src",
    _REPOSITORY_ROOT / "web" / "src",
)
# Mock fixtures mirror the sample data in docs/api.md, so they are not app code.
_EXCLUDED_ROOTS = (_REPOSITORY_ROOT / "web" / "src" / "mocks",)
_FORBIDDEN_TEXT = (
    "study-crew",
    "campus-election-crew",
    "kelas-web-dasar",
    "pemira-2026",
    "m-putu",
    "weekly-book-club",
)


def _read_text(path: Path) -> str | None:
    try:
        content = path.read_text(encoding="utf-8")
    except (OSError, UnicodeError):
        return None
    if "\x00" in content:
        return None
    return content


def test_shared_source_has_no_crew_specific_text() -> None:
    violations: list[str] = []

    for source_root in _SOURCE_ROOTS:
        if not source_root.is_dir():
            continue
        for path in sorted(source_root.rglob("*")):
            if not path.is_file():
                continue
            if any(path.is_relative_to(excluded) for excluded in _EXCLUDED_ROOTS):
                continue
            content = _read_text(path)
            if content is None:
                continue
            for line_number, line in enumerate(content.splitlines(), start=1):
                for forbidden in _FORBIDDEN_TEXT:
                    if forbidden in line:
                        relative_path = path.relative_to(_REPOSITORY_ROOT)
                        violations.append(
                            f"{relative_path}:{line_number}: contains {forbidden!r}"
                        )

    assert not violations, "Crew-specific text found in shared source:\n" + "\n".join(
        violations
    )
