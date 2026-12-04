from pathlib import Path

from invisible_crew.crew import Crew
from invisible_crew.faq import FaqStore, load_faq_pairs
from invisible_crew.store import SqliteStore


def _crew(root: Path, faq: str | None = None) -> Crew:
    return Crew.model_validate(
        {
            "name": "test-crew",
            "displayName": "Test Crew",
            "kind": "series",
            "default_locale": "id",
            "locales": ["id", "en"],
            "roles": ["concierge"],
            "timeline": {"unit": 5, "compress_min": 0.5},
            "reminders": [],
            "plugins": [],
            "concierge": {"docs": [], "faq": faq, "neutral": False},
            "root": root,
        }
    )


def _insert_event(store: SqliteStore, slug: str) -> None:
    store.execute(
        """
        INSERT INTO events (slug, kind, status, revision, json)
        VALUES (?, 'series', 'confirmed', 1, '{}')
        """,
        (slug,),
    )


def test_loads_crew_faq_pairs_and_matches_with_casefold_and_trim(
    tmp_path: Path, in_memory_store: SqliteStore
) -> None:
    faq_path = tmp_path / "faq.yaml"
    faq_path.write_text(
        """
- id: faq_strasse
  locale: id
  q: Wo ist die Straße?
  a: Di sebelah gedung utama.
""".lstrip(),
        encoding="utf-8",
    )
    crew = _crew(tmp_path, "faq.yaml")

    pairs = load_faq_pairs(crew)
    match = FaqStore(in_memory_store, crew).match(
        "kelas-web-dasar", "  WO IST DIE STRASSE?  "
    )

    assert len(pairs) == 1
    assert pairs[0].question == "Wo ist die Straße?"
    assert match is not None
    assert match.faq_id == "faq_strasse"
    assert match.answer == "Di sebelah gedung utama."
    assert match.locale == "id"


def test_faq_match_rejects_non_case_or_trim_near_misses(
    tmp_path: Path, in_memory_store: SqliteStore
) -> None:
    (tmp_path / "faq.yaml").write_text(
        """
- id: faq_parking
  locale: en
  question: Where is motorcycle parking?
  answer: In the basement.
""".lstrip(),
        encoding="utf-8",
    )
    faq_store = FaqStore(in_memory_store, _crew(tmp_path, "faq.yaml"))

    assert faq_store.match("event", "Where is motorcycle parking") is None
    assert faq_store.match("event", "Where  is motorcycle parking?") is None


def test_add_writes_faq_pair_and_later_store_matches_it(
    tmp_path: Path, in_memory_store: SqliteStore
) -> None:
    slug = "kelas-web-dasar"
    _insert_event(in_memory_store, slug)
    faq_store = FaqStore(in_memory_store, _crew(tmp_path))

    faq_id = faq_store.add(
        slug,
        "en",
        "  Where is the class?  ",
        "Room 204.",
    )

    row = in_memory_store.fetch_one(
        "SELECT id, locale, q_norm, q, a FROM faq WHERE id = ?", (faq_id,)
    )
    match = FaqStore(in_memory_store, _crew(tmp_path)).match(
        slug, "where is the class?"
    )

    assert row is not None
    assert dict(row) == {
        "id": faq_id,
        "locale": "en",
        "q_norm": "where is the class?",
        "q": "  Where is the class?  ",
        "a": "Room 204.",
    }
    assert match is not None
    assert match.faq_id == faq_id
    assert match.answer == "Room 204."
    assert match.locale == "en"
