from __future__ import annotations

import os
import sqlite3
from collections.abc import Iterator, Mapping, Sequence
from contextlib import AbstractContextManager, contextmanager
from pathlib import Path
from threading import RLock
from typing import Protocol

SqlValue = str | int | float | bytes | None
SqlParameters = Sequence[SqlValue] | Mapping[str, SqlValue]

_SCHEMA = (
    """
    CREATE TABLE IF NOT EXISTS events (
        slug TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('series', 'program')),
        status TEXT NOT NULL,
        revision INTEGER NOT NULL,
        json TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS exceptions (
        slug TEXT NOT NULL,
        date TEXT NOT NULL,
        json TEXT NOT NULL,
        PRIMARY KEY (slug, date),
        FOREIGN KEY (slug) REFERENCES events(slug) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS reminders (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL,
        occurrence_date TEXT NOT NULL,
        occurrence_start TEXT,
        occurrence_end TEXT,
        session_id TEXT,
        template TEXT NOT NULL,
        send_at TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('pending', 'fired', 'cancelled')),
        fired_at TEXT,
        texts TEXT,
        FOREIGN KEY (slug) REFERENCES events(slug) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS announcements (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL,
        kind TEXT NOT NULL,
        template TEXT NOT NULL,
        sent_at TEXT NOT NULL,
        texts TEXT NOT NULL,
        dedupe_key TEXT,
        UNIQUE (slug, dedupe_key),
        FOREIGN KEY (slug) REFERENCES events(slug) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS delay_records (
        slug TEXT NOT NULL,
        date TEXT NOT NULL,
        json TEXT NOT NULL,
        PRIMARY KEY (slug, date),
        FOREIGN KEY (slug) REFERENCES events(slug) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS delay_previews (
        slug TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        timeline_hash TEXT NOT NULL,
        json TEXT NOT NULL,
        FOREIGN KEY (slug) REFERENCES events(slug) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS questions (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL,
        q TEXT NOT NULL,
        locale TEXT NOT NULL,
        status TEXT NOT NULL,
        answer TEXT,
        asked_at TEXT NOT NULL,
        answered_at TEXT,
        faq_id TEXT,
        FOREIGN KEY (slug) REFERENCES events(slug) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS faq (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL,
        locale TEXT NOT NULL,
        q_norm TEXT NOT NULL,
        q TEXT NOT NULL,
        a TEXT NOT NULL,
        FOREIGN KEY (slug) REFERENCES events(slug) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS roster (
        slug TEXT PRIMARY KEY,
        json TEXT NOT NULL,
        FOREIGN KEY (slug) REFERENCES events(slug) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS assignments (
        slug TEXT NOT NULL,
        date TEXT NOT NULL,
        member_id TEXT,
        swapped INTEGER NOT NULL CHECK (swapped IN (0, 1)),
        PRIMARY KEY (slug, date),
        FOREIGN KEY (slug) REFERENCES events(slug) ON DELETE CASCADE
    )
    """,
    "CREATE INDEX IF NOT EXISTS reminders_due_idx ON reminders(state, send_at)",
    "CREATE INDEX IF NOT EXISTS announcements_slug_sent_idx ON announcements(slug, sent_at)",
    "CREATE INDEX IF NOT EXISTS questions_slug_status_asked_idx ON questions(slug, status, asked_at)",
    "CREATE INDEX IF NOT EXISTS faq_match_idx ON faq(slug, locale, q_norm)",
)


class Store(Protocol):
    def transaction(self) -> AbstractContextManager[sqlite3.Connection]: ...

    def execute(self, statement: str, parameters: SqlParameters = ()) -> None: ...

    def fetch_one(
        self, statement: str, parameters: SqlParameters = ()
    ) -> sqlite3.Row | None: ...

    def fetch_all(
        self, statement: str, parameters: SqlParameters = ()
    ) -> list[sqlite3.Row]: ...

    def close(self) -> None: ...


class SqliteStore:
    def __init__(self, path: str | Path) -> None:
        self.path = path if path == ":memory:" else Path(path).expanduser().resolve()
        if isinstance(self.path, Path):
            self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = RLock()
        self._closed = False
        self._connection = sqlite3.connect(
            str(self.path),
            isolation_level=None,
            check_same_thread=False,
        )
        self._connection.row_factory = sqlite3.Row
        self._connection.execute("PRAGMA foreign_keys = ON")
        self._connection.execute("PRAGMA busy_timeout = 5000")
        if self.path != ":memory:":
            self._connection.execute("PRAGMA journal_mode = WAL")
        self._initialize()

    @classmethod
    def from_data_dir(cls, data_dir: Path | None = None) -> SqliteStore:
        root = data_dir or _configured_data_dir()
        root.mkdir(parents=True, exist_ok=True)
        return cls(root / "invisible-crew.sqlite3")

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        with self._lock:
            self._ensure_open()
            self._connection.execute("BEGIN IMMEDIATE")
            try:
                yield self._connection
            except BaseException:
                self._connection.rollback()
                raise
            else:
                self._connection.commit()

    def execute(self, statement: str, parameters: SqlParameters = ()) -> None:
        with self.transaction() as connection:
            connection.execute(statement, parameters)

    def fetch_one(
        self, statement: str, parameters: SqlParameters = ()
    ) -> sqlite3.Row | None:
        with self._lock:
            self._ensure_open()
            return self._connection.execute(statement, parameters).fetchone()

    def fetch_all(
        self, statement: str, parameters: SqlParameters = ()
    ) -> list[sqlite3.Row]:
        with self._lock:
            self._ensure_open()
            return list(self._connection.execute(statement, parameters).fetchall())

    def close(self) -> None:
        with self._lock:
            if self._closed:
                return
            self._connection.close()
            self._closed = True

    def _initialize(self) -> None:
        with self.transaction() as connection:
            for statement in _SCHEMA:
                connection.execute(statement)
            _migrate_reminders(connection)
            _migrate_assignments(connection)
            connection.execute(
                "CREATE INDEX IF NOT EXISTS reminders_due_idx "
                "ON reminders(state, send_at)"
            )
            connection.execute(
                "CREATE UNIQUE INDEX IF NOT EXISTS reminders_series_unique "
                "ON reminders(slug, occurrence_date, template) "
                "WHERE session_id IS NULL"
            )
            connection.execute(
                "CREATE UNIQUE INDEX IF NOT EXISTS reminders_program_unique "
                "ON reminders(slug, session_id, template) "
                "WHERE session_id IS NOT NULL"
            )
            connection.execute("PRAGMA user_version = 4")

    def _ensure_open(self) -> None:
        if self._closed:
            raise RuntimeError("store is closed")


def _migrate_reminders(connection: sqlite3.Connection) -> None:
    columns = {
        str(row["name"])
        for row in connection.execute("PRAGMA table_info(reminders)").fetchall()
    }
    table_row = connection.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'reminders'"
    ).fetchone()
    table_sql = "" if table_row is None else str(table_row["sql"])
    old_unique = "UNIQUE (slug, occurrence_date, template)" in table_sql
    if not old_unique:
        if "occurrence_start" not in columns:
            connection.execute("ALTER TABLE reminders ADD COLUMN occurrence_start TEXT")
        if "occurrence_end" not in columns:
            connection.execute("ALTER TABLE reminders ADD COLUMN occurrence_end TEXT")
        if "texts" not in columns:
            connection.execute("ALTER TABLE reminders ADD COLUMN texts TEXT")
        if "session_id" not in columns:
            connection.execute("ALTER TABLE reminders ADD COLUMN session_id TEXT")
        return

    connection.execute("ALTER TABLE reminders RENAME TO reminders_old")
    connection.execute(
        """
        CREATE TABLE reminders (
            id TEXT PRIMARY KEY,
            slug TEXT NOT NULL,
            occurrence_date TEXT NOT NULL,
            occurrence_end TEXT,
            session_id TEXT,
            template TEXT NOT NULL,
            send_at TEXT NOT NULL,
            state TEXT NOT NULL CHECK (state IN ('pending', 'fired', 'cancelled')),
            fired_at TEXT,
            texts TEXT,
            FOREIGN KEY (slug) REFERENCES events(slug) ON DELETE CASCADE
        )
        """
    )
    occurrence_start = "occurrence_start" if "occurrence_start" in columns else "NULL"
    occurrence_end = "occurrence_end" if "occurrence_end" in columns else "NULL"
    texts = "texts" if "texts" in columns else "NULL"
    connection.execute(
        "INSERT INTO reminders"
        "(id, slug, occurrence_date, occurrence_start, occurrence_end, session_id, "
        "template, send_at, state, fired_at, texts) "
        f"SELECT id, slug, occurrence_date, {occurrence_start}, {occurrence_end}, NULL, "
        f"template, send_at, state, fired_at, {texts} FROM reminders_old"
    )
    connection.execute("DROP TABLE reminders_old")


def _migrate_assignments(connection: sqlite3.Connection) -> None:
    rows = connection.execute("PRAGMA table_info(assignments)").fetchall()
    member_row = next((row for row in rows if row["name"] == "member_id"), None)
    if member_row is None or int(member_row["notnull"]) == 0:
        return
    connection.execute("ALTER TABLE assignments RENAME TO assignments_old")
    connection.execute(
        """
        CREATE TABLE assignments (
            slug TEXT NOT NULL,
            date TEXT NOT NULL,
            member_id TEXT,
            swapped INTEGER NOT NULL CHECK (swapped IN (0, 1)),
            PRIMARY KEY (slug, date),
            FOREIGN KEY (slug) REFERENCES events(slug) ON DELETE CASCADE
        )
        """
    )
    connection.execute(
        "INSERT INTO assignments(slug, date, member_id, swapped) "
        "SELECT slug, date, member_id, swapped FROM assignments_old"
    )
    connection.execute("DROP TABLE assignments_old")


def _configured_data_dir() -> Path:
    configured = os.environ.get("DATA_DIR")
    if configured is None or not configured.strip():
        raise RuntimeError("DATA_DIR is required")
    return Path(configured.strip()).expanduser().resolve()
