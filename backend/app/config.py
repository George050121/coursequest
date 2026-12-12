"""Settings read from environment variables (the .env file on the server, never committed)."""

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    database_url: str
    secret_key: str
    # Instructor accounts need this code at sign-up. Empty means instructor sign-up is closed.
    instructor_invite_code: str
    session_hours: int
    # Cookies marked Secure are only sent over HTTPS. Off for local http://localhost runs.
    cookie_secure: bool
    # "vertex" on the server; "mock" (the default) for tests and local runs without credentials.
    model_provider: str
    google_cloud_project: str
    google_cloud_location: str
    chat_model: str
    embedding_model: str
    model_timeout_seconds: int


GENERATE_HINT = 'Generate one with: python3 -c "import secrets; print(secrets.token_urlsafe(32))"'


def _is_placeholder(value: str) -> bool:
    """The `change-me` values in .env.template. Anyone who has read the template knows them."""
    return value.strip().lower().startswith("change-me")


def load_settings() -> Settings:
    secret_key = os.getenv("SECRET_KEY", "dev-only-not-secret")
    if not secret_key.strip():
        raise RuntimeError("SECRET_KEY is set but empty. Set it in .env (see .env.template).")
    # Refuse to start rather than sign sessions with a key from the template: anyone could forge
    # a session cookie with it.
    if _is_placeholder(secret_key):
        raise RuntimeError(f"SECRET_KEY in .env is still the placeholder. {GENERATE_HINT}")
    invite_code = os.getenv("INSTRUCTOR_INVITE_CODE", "")
    if _is_placeholder(invite_code):
        raise RuntimeError(
            "INSTRUCTOR_INVITE_CODE in .env is still the placeholder, so anyone could sign up as an "
            f"instructor. {GENERATE_HINT} Or leave it empty to close instructor sign-up."
        )
    return Settings(
        database_url=os.getenv("DATABASE_URL", "sqlite:///./coursequest.db"),
        secret_key=secret_key,
        instructor_invite_code=invite_code,
        session_hours=int(os.getenv("SESSION_HOURS", "12")),
        cookie_secure=os.getenv("COOKIE_SECURE", "false").lower() == "true",
        model_provider=os.getenv("MODEL_PROVIDER", "mock").lower(),
        google_cloud_project=os.getenv("GOOGLE_CLOUD_PROJECT", ""),
        # Gemini 3.x is served only on the global endpoint, and new projects cannot use 2.5 (it
        # answers 404 there). text-embedding-005 works on global too, so one location does both.
        google_cloud_location=os.getenv("GOOGLE_CLOUD_LOCATION", "global"),
        chat_model=os.getenv("CHAT_MODEL", "gemini-3.5-flash"),
        embedding_model=os.getenv("EMBEDDING_MODEL", "text-embedding-005"),
        model_timeout_seconds=int(os.getenv("MODEL_TIMEOUT_SECONDS", "30")),
    )


settings = load_settings()
