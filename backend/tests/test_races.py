"""Two requests at once (for example a double-click) must not end in a 500.

Sign-up and join check for an existing row, then insert. A second request can pass the check
before the first one commits; the unique index then rejects its insert. These tests make the
check miss once while the row is already in the database, which is what the second request sees.
"""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.main import app


def miss_check(monkeypatch: pytest.MonkeyPatch, call_number: int) -> None:
    """The `call_number`-th `db.scalar` call of the next request returns None."""
    real_scalar = Session.scalar
    calls = 0

    def scalar(self: Session, *args: object, **kwargs: object) -> object:
        nonlocal calls
        calls += 1
        if calls == call_number:
            return None
        return real_scalar(self, *args, **kwargs)

    monkeypatch.setattr(Session, "scalar", scalar)


def test_second_signup_with_the_same_email_gets_409(client, monkeypatch):
    body = {"email": "ana@example.com", "display_name": "Ana", "password": "password123", "role": "student"}
    assert client.post("/api/auth/signup", json=body).status_code == 201

    miss_check(monkeypatch, 1)  # the email check
    second = TestClient(app).post("/api/auth/signup", json=body)

    assert second.status_code == 409
    assert second.json()["detail"] == "An account with this email already exists."
    assert "set-cookie" not in second.headers  # no session for the losing request


def test_second_join_returns_the_existing_enrollment(make_client, monkeypatch):
    prof = make_client("prof@example.com", "instructor")
    code = prof.post("/api/courses", json={"title": "CS 639"}).json()["join_code"]
    student = make_client("ana@example.com")
    first = student.post("/api/courses/join", json={"join_code": code})
    assert first.status_code == 200

    miss_check(monkeypatch, 2)  # 1 is the course lookup, 2 the enrollment check
    second = student.post("/api/courses/join", json={"join_code": code})

    assert second.status_code == 200
    assert second.json() == first.json()
    monkeypatch.undo()
    assert len(student.get("/api/courses").json()) == 1
