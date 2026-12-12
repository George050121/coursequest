import os
import time

# Set before the app is imported: settings are read at import time.
os.environ["DATABASE_URL"] = "sqlite://"
os.environ["INSTRUCTOR_INVITE_CODE"] = "test-invite"
os.environ["SECRET_KEY"] = "test-secret"

from collections.abc import Iterator  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import Session, sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

from app.ai import ModelUnavailable, get_model, mock_embedding  # noqa: E402
from app.db import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import seed_missions  # noqa: E402


class FakeModel:
    """Stands in for the model. Tests queue JSON answers (or exceptions) and read the prompts."""

    name = "fake"

    def __init__(self) -> None:
        self.answers: list[str | Exception] = []
        self.prompts: list[tuple[str, str]] = []
        self.embed_fails = False
        self.embed_deadlines: list[float | None] = []

    def embed(self, texts: list[str], task: str, deadline: float | None = None) -> list[list[float]]:
        self.embed_deadlines.append(deadline)
        if self.embed_fails:
            raise ModelUnavailable("timeout")
        if deadline is not None and deadline < time.monotonic():
            raise ModelUnavailable("time ran out")
        return [mock_embedding(t) for t in texts]

    def generate_json(self, system: str, prompt: str, schema: object) -> str:
        self.prompts.append((system, prompt))
        if not self.answers:
            raise ModelUnavailable("no answer queued")
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


@pytest.fixture()
def fake_model() -> FakeModel:
    return FakeModel()


@pytest.fixture()
def client(fake_model: FakeModel) -> Iterator[TestClient]:
    # One in-memory database per test. StaticPool keeps it on a single connection.
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    with TestSession() as db:
        seed_missions(db)

    def override_get_db() -> Iterator[Session]:
        with TestSession() as db:
            yield db

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_model] = lambda: fake_model
    # Not used as a context manager, so the start-up hook (which uses the real engine) does not run.
    yield TestClient(app)
    app.dependency_overrides.clear()
    engine.dispose()


def signup(client: TestClient, email: str, role: str = "student", **extra: str) -> TestClient:
    body = {"email": email, "display_name": email.split("@")[0], "password": "password123", "role": role}
    body.update(extra)
    response = client.post("/api/auth/signup", json=body)
    assert response.status_code == 201, response.text
    return client


@pytest.fixture()
def make_client(client: TestClient):
    """Returns a function that makes a new signed-in client (its own cookie jar) on the same app."""

    def make(email: str, role: str = "student") -> TestClient:
        new = TestClient(app)
        extra = {"invite_code": "test-invite"} if role == "instructor" else {}
        return signup(new, email, role, **extra)

    return make
