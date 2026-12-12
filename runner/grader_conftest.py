"""Fixtures for the hidden tests, in the grader's own process (runner/supervisor.py, hidden runs).

The hidden tests in missions/*/hidden_tests/ use the same two fixtures as ShelfShare's own
conftest (missions/shelfshare/backend/tests/conftest.py), which runs the app in the test
process. Here the student's app runs under Uvicorn as another Unix user, so:

- `client` sends real HTTP requests to the app over its Unix socket. httpx.Client has the same
  interface as FastAPI's TestClient, so the hidden tests do not change.
- `add_listing` writes to the app's SQLite file with fixed SQL.

Before every test the database is emptied and gets the same two users, Ana (1) and Ben (2).
Nothing here imports the student's code.
"""

import itertools
import os
import sqlite3
from datetime import UTC, datetime, timedelta

import httpx
import pytest

SOCKET = os.environ["SHELFSHARE_SOCKET"]
DATABASE = os.environ["SHELFSHARE_DB"]


def _connect() -> sqlite3.Connection:
    connection = sqlite3.connect(DATABASE, timeout=10, isolation_level=None)
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


def _quoted(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _reset_database() -> None:
    connection = _connect()
    try:
        connection.execute("PRAGMA foreign_keys = OFF")
        tables = [
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
            )
        ]
        connection.execute("BEGIN")
        for table in tables:
            # A table name cannot be a query parameter; _quoted escapes it as an identifier.
            connection.execute(f"DELETE FROM {_quoted(table)}")  # noqa: S608
        if connection.execute("SELECT 1 FROM sqlite_master WHERE name = 'sqlite_sequence'").fetchone():
            connection.execute("DELETE FROM sqlite_sequence")
        connection.execute("INSERT INTO users (id, name, email) VALUES (1, 'Ana', 'ana@shelfshare.test')")
        connection.execute("INSERT INTO users (id, name, email) VALUES (2, 'Ben', 'ben@shelfshare.test')")
        connection.execute("COMMIT")
    finally:
        connection.close()


@pytest.fixture()
def client():
    if not os.path.exists(SOCKET):
        pytest.fail("The app did not start.", pytrace=False)
    _reset_database()
    transport = httpx.HTTPTransport(uds=SOCKET)
    with httpx.Client(transport=transport, base_url="http://shelfshare", timeout=10) as http:
        yield http


@pytest.fixture()
def add_listing(client):
    """Adds a listing straight to the database and returns its id, as ShelfShare's conftest does.

    Each call is one minute newer than the one before, unless created_at is given.
    """
    clock = itertools.count()
    start = datetime(2026, 11, 1, 9, 0, tzinfo=UTC)

    def add(title: str, seller_id: int = 1, created_at: str | None = None, **fields) -> int:
        when = created_at or (start + timedelta(minutes=next(clock))).isoformat(timespec="seconds")
        connection = _connect()
        try:
            cursor = connection.execute(
                "INSERT INTO listings "
                "(seller_id, title, course_code, price_cents, book_condition, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (
                    seller_id,
                    title,
                    fields.get("course_code", ""),
                    fields.get("price_cents", 1500),
                    fields.get("book_condition", "good"),
                    when,
                ),
            )
            return int(cursor.lastrowid or 0)
        finally:
            connection.close()

    return add
