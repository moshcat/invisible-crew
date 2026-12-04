from __future__ import annotations

import secrets
import sqlite3
from dataclasses import dataclass
from pathlib import Path
from typing import Any, cast

import yaml

from invisible_crew.crew import Crew, Locale
from invisible_crew.store import Store


@dataclass(frozen=True, slots=True)
class FaqPair:
    id: str
    locale: Locale
    question: str
    answer: str


@dataclass(frozen=True, slots=True)
class FaqMatch:
    faq_id: str
    answer: str
    locale: str


class FaqConfigError(ValueError):
    pass


class FaqStore:
    def __init__(self, store: Store, crew: Crew) -> None:
        self._store = store
        self._crew_pairs = load_faq_pairs(crew)

    def match(self, slug: str, question: str) -> FaqMatch | None:
        normalized = normalize_question(question)
        if not normalized:
            return None

        row = self._store.fetch_one(
            """
            SELECT id, a, locale
            FROM faq
            WHERE slug = ? AND q_norm = ?
            ORDER BY rowid DESC
            LIMIT 1
            """,
            (slug, normalized),
        )
        if row is not None:
            return FaqMatch(
                faq_id=str(row["id"]),
                answer=str(row["a"]),
                locale=str(row["locale"]),
            )

        for pair in self._crew_pairs:
            if normalize_question(pair.question) == normalized:
                return FaqMatch(
                    faq_id=pair.id,
                    answer=pair.answer,
                    locale=pair.locale,
                )
        return None

    def add(self, slug: str, locale: str, question: str, answer: str) -> str:
        with self._store.transaction() as connection:
            return self.add_in_transaction(
                connection,
                slug,
                locale,
                question,
                answer,
            )

    def add_in_transaction(
        self,
        connection: sqlite3.Connection,
        slug: str,
        locale: str,
        question: str,
        answer: str,
    ) -> str:
        if len(question) < 1:
            raise ValueError("FAQ question must not be empty")
        if len(answer) < 1:
            raise ValueError("FAQ answer must not be empty")

        faq_id = f"faq_{secrets.token_urlsafe(12)}"
        connection.execute(
            """
            INSERT INTO faq (id, slug, locale, q_norm, q, a)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (faq_id, slug, locale, normalize_question(question), question, answer),
        )
        return faq_id


def normalize_question(question: str) -> str:
    return question.strip().casefold()


def load_faq_pairs(crew: Crew) -> tuple[FaqPair, ...]:
    concierge = crew.concierge
    if concierge is None or concierge.faq is None:
        return ()

    path = (crew.root / concierge.faq).resolve()
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError) as exc:
        raise FaqConfigError(f"could not load FAQ file: {path}") from exc

    entries = _pair_entries(raw, path)
    pairs: list[FaqPair] = []
    for index, entry in enumerate(entries):
        pair_number = index + 1
        faq_id = _optional_text(entry, "id") or f"faq_file_{pair_number}"
        locale_value = _optional_text(entry, "locale") or crew.default_locale
        if locale_value not in crew.locales:
            raise FaqConfigError(
                f"FAQ pair {pair_number} has unsupported locale: {locale_value}"
            )
        question = _aliased_text(entry, "q", "question", pair_number)
        answer = _aliased_text(entry, "a", "answer", pair_number)
        pairs.append(
            FaqPair(
                id=faq_id,
                locale=cast(Locale, locale_value),
                question=question,
                answer=answer,
            )
        )
    return tuple(pairs)


def _pair_entries(raw: Any, path: Path) -> list[dict[str, Any]]:
    if isinstance(raw, dict):
        raw = raw.get("pairs", raw.get("faq"))
    if not isinstance(raw, list):
        raise FaqConfigError(f"FAQ file must contain a list of pairs: {path}")

    entries: list[dict[str, Any]] = []
    for index, entry in enumerate(raw, start=1):
        if not isinstance(entry, dict):
            raise FaqConfigError(f"FAQ pair {index} must be a mapping")
        entries.append(cast(dict[str, Any], entry))
    return entries


def _optional_text(entry: dict[str, Any], key: str) -> str | None:
    value = entry.get(key)
    if value is None:
        return None
    if not isinstance(value, str) or not value.strip():
        raise FaqConfigError(f"FAQ field {key} must be non-empty text")
    return value


def _aliased_text(
    entry: dict[str, Any], short_key: str, long_key: str, pair_number: int
) -> str:
    short_value = entry.get(short_key)
    long_value = entry.get(long_key)
    if short_value is not None and long_value is not None:
        raise FaqConfigError(
            f"FAQ pair {pair_number} must use either {short_key} or {long_key}"
        )
    value = short_value if short_value is not None else long_value
    if not isinstance(value, str) or not value.strip():
        raise FaqConfigError(
            f"FAQ pair {pair_number} field {short_key} must be non-empty text"
        )
    return value
