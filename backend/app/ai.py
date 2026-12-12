"""The model provider: embeddings and structured (JSON) generation.

Every model call goes through a `ModelProvider`. Routes get one with the `Model` dependency, so
tests replace it with a fake and never need credentials.

- `vertex`: Gemini and a text-embedding model on Vertex AI. Credentials come from the VM's
  attached service account (Application Default Credentials); nothing is stored in the repo.
- `mock` (default, and in CI): deterministic word-hash embeddings, and no text generation, so a
  route that needs the model answers 503 instead of making something up.

Each call has a timeout and one retry. After that it raises `ModelUnavailable`, which routes turn
into a clear 503 message. A caller with an overall budget (a material upload) passes a `deadline`
(monotonic seconds): every attempt then gets the time left instead of the full timeout, which is
how a long upload stays under nginx's 120 s.
"""

import hashlib
import json
import math
import re
import time
from collections.abc import Callable
from functools import lru_cache
from typing import Annotated, Any, Literal, Protocol

from fastapi import Depends
from pydantic import BaseModel

from app.config import settings

EmbedTask = Literal["document", "query"]


class ModelUnavailable(Exception):
    """The model did not answer in time, or answered with an error, twice."""


def call_timeout(deadline: float | None, default_seconds: float) -> float:
    """The seconds one model call may take: `default_seconds`, cut to the time left.

    Raises `ModelUnavailable` once the caller's budget is spent, so a job stops between calls
    instead of starting one it cannot finish.
    """
    if deadline is None:
        return default_seconds
    left = deadline - time.monotonic()
    if left <= 0:
        raise ModelUnavailable("The time for this request ran out.")
    return min(default_seconds, left)


class ModelProvider(Protocol):
    name: str

    def embed(
        self, texts: list[str], task: EmbedTask, deadline: float | None = None
    ) -> list[list[float]]: ...

    def generate_json(self, system: str, prompt: str, schema: type[BaseModel]) -> str:
        """Returns the model's raw JSON text. The caller validates it."""
        ...


# --- mock ------------------------------------------------------------------------------------

MOCK_DIMENSIONS = 256
_WORD = re.compile(r"[a-z0-9]+")


def mock_embedding(text: str) -> list[float]:
    """A bag of words hashed into a fixed-size vector. Texts sharing words are close."""
    vector = [0.0] * MOCK_DIMENSIONS
    for word in _WORD.findall(text.lower()):
        digest = hashlib.sha256(word.encode()).digest()
        vector[int.from_bytes(digest[:4], "big") % MOCK_DIMENSIONS] += 1.0
    norm = math.sqrt(sum(v * v for v in vector)) or 1.0
    return [v / norm for v in vector]


class MockProvider:
    name = "mock"

    def embed(
        self, texts: list[str], task: EmbedTask, deadline: float | None = None
    ) -> list[list[float]]:
        if deadline is not None:
            call_timeout(deadline, settings.model_timeout_seconds)  # same "ran out" check as Vertex
        return [mock_embedding(t) for t in texts]

    def generate_json(self, system: str, prompt: str, schema: type[BaseModel]) -> str:
        raise ModelUnavailable("MODEL_PROVIDER is mock, which does not generate text.")


# --- Vertex AI -------------------------------------------------------------------------------

# Vertex allows up to 250 texts per embedding request, and about 20,000 tokens. Chunks are about
# 800 characters (about 200 tokens), so 50 per request stays well inside both.
EMBED_BATCH = 50


class VertexProvider:
    name = "vertex"

    def __init__(self) -> None:
        # Imported here so the mock provider and the tests do not need the Google SDK set up.
        from google import genai
        from google.genai import types

        self._types = types
        self._client = genai.Client(
            vertexai=True,
            project=settings.google_cloud_project or None,
            location=settings.google_cloud_location,
            http_options=types.HttpOptions(timeout=settings.model_timeout_seconds * 1000),
        )

    def _call(self, request: Callable[[float], Any], deadline: float | None = None) -> Any:
        """Runs the request with one retry, each attempt timed by `call_timeout`."""
        last: Exception | None = None
        for _ in range(2):  # one retry
            seconds = call_timeout(deadline, settings.model_timeout_seconds)
            try:
                return request(seconds)
            except Exception as error:  # timeouts, quota, 5xx: all mean "not now"
                last = error
        raise ModelUnavailable(str(last)) from last

    def embed(
        self, texts: list[str], task: EmbedTask, deadline: float | None = None
    ) -> list[list[float]]:
        task_type = "RETRIEVAL_DOCUMENT" if task == "document" else "RETRIEVAL_QUERY"
        vectors: list[list[float]] = []
        for start in range(0, len(texts), EMBED_BATCH):
            batch = texts[start : start + EMBED_BATCH]
            result = self._call(
                lambda seconds, batch=batch: self._client.models.embed_content(
                    model=settings.embedding_model,
                    contents=batch,
                    config=self._types.EmbedContentConfig(
                        task_type=task_type,
                        # Each batch gets what is left of the caller's budget, not a full timeout.
                        http_options=self._types.HttpOptions(timeout=int(seconds * 1000)),
                    ),
                ),
                deadline,
            )
            vectors.extend(list(e.values) for e in result.embeddings)
        if len(vectors) != len(texts):
            raise ModelUnavailable("The embedding model returned the wrong number of vectors.")
        return vectors

    def generate_json(self, system: str, prompt: str, schema: type[BaseModel]) -> str:
        result = self._call(
            lambda _seconds: self._client.models.generate_content(
                model=settings.chat_model,
                contents=prompt,
                config=self._types.GenerateContentConfig(
                    system_instruction=system,
                    response_mime_type="application/json",
                    response_schema=schema,
                    temperature=0.2,
                ),
            )
        )
        return result.text or ""


@lru_cache
def _provider() -> ModelProvider:
    if settings.model_provider == "vertex":
        return VertexProvider()
    if settings.model_provider == "mock":
        return MockProvider()
    raise RuntimeError(f"Unknown MODEL_PROVIDER {settings.model_provider!r}. Use vertex or mock.")


def get_model() -> ModelProvider:
    return _provider()


Model = Annotated[ModelProvider, Depends(get_model)]


def parse_json[T: BaseModel](raw: str, schema: type[T]) -> T:
    """Validates the model's JSON. Raises ValueError with a message the model can act on."""
    try:
        return schema.model_validate(json.loads(raw))
    except (json.JSONDecodeError, ValueError) as error:
        raise ValueError(f"The answer was not valid JSON for the schema: {error}") from error
