from pathlib import Path

from invisible_crew.store import SqliteStore

EXPECTED_TABLES = {
    "events",
    "exceptions",
    "reminders",
    "announcements",
    "delay_records",
    "delay_previews",
    "questions",
    "faq",
    "roster",
    "assignments",
}


def test_store_creates_all_design_tables() -> None:
    store = SqliteStore(":memory:")
    try:
        rows = store.fetch_all(
            "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
        )
    finally:
        store.close()

    assert EXPECTED_TABLES <= {str(row["name"]) for row in rows}


def test_file_backed_store_survives_reopening(tmp_path: Path) -> None:
    database = tmp_path / "state" / "invisible-crew.sqlite3"
    first = SqliteStore(database)
    first.execute(
        """
        INSERT INTO events (slug, kind, status, revision, json)
        VALUES (?, ?, ?, ?, ?)
        """,
        ("kelas-web-dasar", "series", "confirmed", 1, '{"title":"Web Dasar"}'),
    )
    first.close()

    reopened = SqliteStore(database)
    try:
        row = reopened.fetch_one(
            "SELECT kind, status, revision, json FROM events WHERE slug = ?",
            ("kelas-web-dasar",),
        )
    finally:
        reopened.close()

    assert row is not None
    assert dict(row) == {
        "kind": "series",
        "status": "confirmed",
        "revision": 1,
        "json": '{"title":"Web Dasar"}',
    }
