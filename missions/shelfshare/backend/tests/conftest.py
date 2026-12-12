"""Test setup: a fresh in-memory database for every test, with two users.

Ana is user 1 and Ben is user 2. Send {"X-User-Id": "1"} to act as Ana.
"""

import itertools
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from backend import db
from backend.app import app


@pytest.fixture()
def client() -> TestClient:
    db.connect(":memory:")
    db.create_schema()
    db.insert("INSERT INTO users (id, name, email) VALUES (1, 'Ana', 'ana@shelfshare.test')")
    db.insert("INSERT INTO users (id, name, email) VALUES (2, 'Ben', 'ben@shelfshare.test')")
    # Not used as a context manager, so the app's start-up does not replace this database.
    return TestClient(app)


@pytest.fixture()
def add_listing(client):
    """Adds a listing straight to the database and returns its id.

    Each call is one minute newer than the one before, unless created_at is given.
    """
    clock = itertools.count()
    start = datetime(2026, 11, 1, 9, 0, tzinfo=UTC)

    def add(title: str, seller_id: int = 1, created_at: str | None = None, **fields) -> int:
        when = created_at or (start + timedelta(minutes=next(clock))).isoformat(timespec="seconds")
        return db.insert(
            "INSERT INTO listings (seller_id, title, course_code, price_cents, book_condition, created_at) "
            "VALUES (%s, %s, %s, %s, %s, %s)",
            (
                seller_id,
                title,
                fields.get("course_code", ""),
                fields.get("price_cents", 1500),
                fields.get("book_condition", "good"),
                when,
            ),
        )

    return add
