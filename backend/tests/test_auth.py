import base64
import hashlib
import secrets

import pytest

from app.security import _SCRYPT_DEFAULTS, hash_password, verify_password


def test_health(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"ok": True}


def test_password_hash_round_trip():
    stored = hash_password("correct horse")
    assert stored.startswith("scrypt$")
    assert verify_password("correct horse", stored)
    assert not verify_password("wrong horse", stored)
    assert not verify_password("anything", "not-a-hash")


def test_the_hash_carries_its_scrypt_parameters():
    scheme, n, r, p, salt, digest = hash_password("correct horse").split("$")
    assert scheme == "scrypt"
    assert (int(n), int(r), int(p)) == (_SCRYPT_DEFAULTS["n"], _SCRYPT_DEFAULTS["r"], _SCRYPT_DEFAULTS["p"])
    assert salt and digest  # both base64, so no empty fields


def test_a_hash_made_with_weaker_parameters_still_verifies():
    """Raising the defaults later must not invalidate the hashes already stored."""
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(b"correct horse", salt=salt, n=2**12, r=8, p=1, maxmem=8 * 1024 * 1024)
    stored = f"scrypt$4096$8$1${base64.b64encode(salt).decode()}${base64.b64encode(digest).decode()}"
    assert verify_password("correct horse", stored)
    assert not verify_password("wrong horse", stored)


def test_a_hash_from_before_the_parameters_were_stored_still_verifies():
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        b"correct horse",
        salt=salt,
        n=_SCRYPT_DEFAULTS["n"],
        r=_SCRYPT_DEFAULTS["r"],
        p=_SCRYPT_DEFAULTS["p"],
        maxmem=32 * 1024 * 1024,
    )
    stored = f"scrypt${base64.b64encode(salt).decode()}${base64.b64encode(digest).decode()}"
    assert verify_password("correct horse", stored)


@pytest.mark.parametrize(
    "parameters",
    ["1073741824$8$1", "12345$8$1", "16384$64$1", "16384$8$64"],  # too much memory, not a power of two
)
def test_a_hash_asking_for_impossible_parameters_is_refused(parameters):
    """A row edited in the database must not make a sign-in allocate what it cannot afford."""
    stored = f"scrypt${parameters}$c2FsdA==$ZGlnZXN0"
    assert not verify_password("correct horse", stored)


def test_signup_signs_in_and_hides_password(client):
    response = client.post(
        "/api/auth/signup",
        json={"email": "Sam@Uni.edu", "display_name": "Sam", "password": "password123"},
    )
    assert response.status_code == 201
    body = response.json()
    assert body["email"] == "sam@uni.edu"
    assert body["role"] == "student"
    assert "password" not in str(body)

    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == "sam@uni.edu"


def test_duplicate_email_is_rejected(client):
    body = {"email": "sam@uni.edu", "display_name": "Sam", "password": "password123"}
    assert client.post("/api/auth/signup", json=body).status_code == 201
    assert client.post("/api/auth/signup", json=body).status_code == 409


def test_short_password_is_rejected(client):
    response = client.post(
        "/api/auth/signup", json={"email": "sam@uni.edu", "display_name": "Sam", "password": "short"}
    )
    assert response.status_code == 422


def test_instructor_signup_needs_invite_code(client):
    body = {"email": "prof@uni.edu", "display_name": "Prof", "password": "password123", "role": "instructor"}
    assert client.post("/api/auth/signup", json=body).status_code == 403
    assert client.post("/api/auth/signup", json={**body, "invite_code": "wrong"}).status_code == 403
    ok = client.post("/api/auth/signup", json={**body, "invite_code": "test-invite"})
    assert ok.status_code == 201
    assert ok.json()["role"] == "instructor"


def test_login_logout(client):
    client.post(
        "/api/auth/signup", json={"email": "sam@uni.edu", "display_name": "Sam", "password": "password123"}
    )
    client.post("/api/auth/logout")
    assert client.get("/api/auth/me").status_code == 401

    wrong = client.post("/api/auth/login", json={"email": "sam@uni.edu", "password": "nope-nope"})
    unknown = client.post("/api/auth/login", json={"email": "who@uni.edu", "password": "password123"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()  # does not reveal which accounts exist

    ok = client.post("/api/auth/login", json={"email": "SAM@uni.edu", "password": "password123"})
    assert ok.status_code == 200
    assert client.get("/api/auth/me").status_code == 200


def test_tampered_session_cookie_is_rejected(client):
    client.cookies.set("cq_session", "not.a.token", path="/api")
    assert client.get("/api/auth/me").status_code == 401
