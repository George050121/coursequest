"""Database helper used by every route.

Queries use %s placeholders, the MySQL style. On SQLite (tests and local development) they are
rewritten to ?. Values are always passed as params, never formatted into the SQL.
"""

import sqlite3
from pathlib import Path
from typing import Any

SCHEMA = Path(__file__).resolve().parent.parent / "db" / "schema.sql"

_conn: sqlite3.Connection | None = None


def connect(path: str = ":memory:") -> None:
    global _conn
    _conn = sqlite3.connect(path, check_same_thread=False)
    _conn.row_factory = sqlite3.Row
    _conn.execute("PRAGMA foreign_keys = ON")


def create_schema() -> None:
    _connection().executescript(SCHEMA.read_text())


def execute(sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
    """Runs one statement and returns its rows as dicts (empty for INSERT/UPDATE/DELETE)."""
    cursor = _connection().execute(sql.replace("%s", "?"), params)
    rows = [dict(row) for row in cursor.fetchall()]
    _connection().commit()
    return rows


def insert(sql: str, params: tuple[Any, ...] = ()) -> int:
    """Runs one INSERT and returns the new row's id."""
    cursor = _connection().execute(sql.replace("%s", "?"), params)
    _connection().commit()
    return int(cursor.lastrowid or 0)


def _connection() -> sqlite3.Connection:
    if _conn is None:
        raise RuntimeError("db.connect() has not been called")
    return _conn
