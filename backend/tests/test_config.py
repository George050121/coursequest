"""Start-up checks on the settings: the placeholders from .env.template are refused."""

import pytest

from app.config import load_settings


@pytest.fixture
def env(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    monkeypatch.setenv("SECRET_KEY", "a-real-random-secret")
    monkeypatch.setenv("INSTRUCTOR_INVITE_CODE", "a-real-invite-code")
    return monkeypatch


def test_real_values_load(env: pytest.MonkeyPatch) -> None:
    settings = load_settings()
    assert settings.secret_key == "a-real-random-secret"
    assert settings.instructor_invite_code == "a-real-invite-code"


@pytest.mark.parametrize("value", ["change-me", "change-me-too", " Change-Me "])
def test_placeholder_secret_key_is_refused(env: pytest.MonkeyPatch, value: str) -> None:
    env.setenv("SECRET_KEY", value)
    with pytest.raises(RuntimeError, match="SECRET_KEY .* placeholder"):
        load_settings()


@pytest.mark.parametrize("value", ["", "   "])
def test_empty_secret_key_is_refused(env: pytest.MonkeyPatch, value: str) -> None:
    env.setenv("SECRET_KEY", value)
    with pytest.raises(RuntimeError, match="SECRET_KEY is set but empty"):
        load_settings()


def test_placeholder_invite_code_is_refused(env: pytest.MonkeyPatch) -> None:
    env.setenv("INSTRUCTOR_INVITE_CODE", "change-me")
    with pytest.raises(RuntimeError, match="INSTRUCTOR_INVITE_CODE .* placeholder"):
        load_settings()


def test_empty_invite_code_closes_instructor_sign_up(env: pytest.MonkeyPatch) -> None:
    env.setenv("INSTRUCTOR_INVITE_CODE", "")
    assert load_settings().instructor_invite_code == ""


def test_error_does_not_echo_the_value(env: pytest.MonkeyPatch) -> None:
    env.setenv("SECRET_KEY", "change-me-but-this-part-is-private")
    with pytest.raises(RuntimeError) as error:
        load_settings()
    assert "private" not in str(error.value)
