"""The model's time budget (COU-42): each call gets the time left, and a spent budget stops the job."""

import time
from types import SimpleNamespace

import pytest

from app.ai import MockProvider, ModelUnavailable, call_timeout


def test_a_call_without_a_deadline_gets_the_default_timeout():
    assert call_timeout(None, 30) == 30


def test_a_call_is_cut_to_the_time_left():
    assert 4.5 <= call_timeout(time.monotonic() + 5, 30) <= 5


def test_a_call_keeps_the_default_when_more_time_is_left_than_it_needs():
    assert call_timeout(time.monotonic() + 120, 30) == 30


def test_no_call_starts_once_the_budget_is_spent():
    with pytest.raises(ModelUnavailable, match="ran out"):
        call_timeout(time.monotonic() - 1, 30)


def test_the_mock_provider_stops_when_the_budget_is_spent():
    with pytest.raises(ModelUnavailable, match="ran out"):
        MockProvider().embed(["one chunk"], "document", deadline=time.monotonic() - 1)


def test_the_mock_provider_embeds_while_the_budget_lasts():
    assert MockProvider().embed(["one chunk"], "document", deadline=time.monotonic() + 5)


# --- the real provider, with the SDK's client replaced by a stand-in -------------------------------


class FakeModels:
    """Records the timeout of each embedding request instead of calling Vertex."""

    def __init__(self) -> None:
        self.timeouts: list[int] = []

    def embed_content(self, *, model: str, contents: list[str], config: object) -> object:
        self.timeouts.append(config.http_options.timeout)  # type: ignore[attr-defined]
        embeddings = [SimpleNamespace(values=[0.0]) for _ in contents]
        return SimpleNamespace(embeddings=embeddings)


@pytest.fixture()
def vertex(monkeypatch):
    """A VertexProvider whose SDK client is a stand-in, with the default 30 s call timeout."""
    from google.genai import types

    from app import ai

    monkeypatch.setattr(ai, "settings", SimpleNamespace(model_timeout_seconds=30, embedding_model="m"))
    models = FakeModels()
    provider = ai.VertexProvider.__new__(ai.VertexProvider)
    provider._types = types
    provider._client = SimpleNamespace(models=models)
    return provider, models


def test_each_embedding_request_is_timed_by_the_time_left(vertex):
    provider, models = vertex
    provider.embed(["chunk"] * 100, "document", deadline=time.monotonic() + 5)  # two requests
    assert len(models.timeouts) == 2
    assert 4000 <= models.timeouts[0] <= 5000  # cut to the ~5 s left, not the 30 s default
    assert models.timeouts[1] <= models.timeouts[0]


def test_an_embedding_request_keeps_the_default_timeout_without_a_deadline(vertex):
    provider, models = vertex
    provider.embed(["chunk"], "document")
    assert models.timeouts == [30_000]


def test_no_embedding_request_starts_once_the_budget_is_gone(vertex):
    provider, models = vertex
    with pytest.raises(ModelUnavailable, match="ran out"):
        provider.embed(["chunk"], "document", deadline=time.monotonic() - 1)
    assert models.timeouts == []
