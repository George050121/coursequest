"""Password hashing and session tokens.

Passwords are hashed with scrypt from the standard library (a memory-hard KDF), with a random
salt per password. Each hash carries its own scrypt work factors (`n`, `r`, `p`), so they can be
raised later without invalidating the hashes written before. The session is a signed JWT in an
HttpOnly cookie, so page scripts cannot read it, and SameSite=Lax keeps other sites from sending
it with a POST.
"""

import base64
import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta

import jwt

from app.config import settings

SESSION_COOKIE = "cq_session"
_ALGORITHM = "HS256"

# What new hashes use: the scheme plus the work factors, written into the hash itself. n must be
# a power of two.
_SCRYPT_SCHEME = "scrypt"
_SCRYPT_DEFAULTS = {"n": 2**14, "r": 8, "p": 1}
# Bounds for what a stored hash may ask for: a row changed in the database must not be able to make
# a sign-in allocate gigabytes.
_SCRYPT_MAX = {"n": 2**20, "r": 32, "p": 16}
_SCRYPT_MAX_MEMORY = 64 * 1024 * 1024


def _memory_bytes(n: int, r: int, p: int) -> int:
    """What scrypt allocates: 128 * r * (n + 2) for the blocks, plus 128 * r * p for the lanes."""
    return 128 * r * (n + 2) + 128 * r * p


def _params_ok(n: int, r: int, p: int) -> bool:
    return (
        2 <= n <= _SCRYPT_MAX["n"]
        and n & (n - 1) == 0  # a power of two, as scrypt requires
        and 1 <= r <= _SCRYPT_MAX["r"]
        and 1 <= p <= _SCRYPT_MAX["p"]
        and _memory_bytes(n, r, p) <= _SCRYPT_MAX_MEMORY
    )


def _digest(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    # maxmem has to cover what these parameters allocate: with maxmem=0 OpenSSL caps at 32 MB,
    # which is less than the largest parameters a stored hash may name.
    maxmem = _memory_bytes(n, r, p) + 4096
    return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, maxmem=maxmem)


def hash_password(password: str) -> str:
    """A hash that carries its work factors: `scrypt$n$r$p$salt$digest` (all base64 but the numbers)."""
    salt = secrets.token_bytes(16)
    n, r, p = _SCRYPT_DEFAULTS["n"], _SCRYPT_DEFAULTS["r"], _SCRYPT_DEFAULTS["p"]
    digest = _digest(password, salt, n, r, p)
    fields = _SCRYPT_SCHEME, str(n), str(r), str(p)
    return "$".join([*fields, base64.b64encode(salt).decode(), base64.b64encode(digest).decode()])


def verify_password(password: str, stored: str) -> bool:
    """Whether `password` matches `stored`, hashing again with the factors that string names.

    Hashes written before the factors were stored are `scrypt$salt$digest`; they were made with
    `_SCRYPT_DEFAULTS`, so they still verify.
    """
    parts = stored.split("$")
    if len(parts) == 3:  # from before the factors were stored
        scheme, salt_b64, digest_b64 = parts
        n, r, p = _SCRYPT_DEFAULTS["n"], _SCRYPT_DEFAULTS["r"], _SCRYPT_DEFAULTS["p"]
    elif len(parts) == 6:
        scheme, n_text, r_text, p_text, salt_b64, digest_b64 = parts
        try:
            n, r, p = int(n_text), int(r_text), int(p_text)
        except ValueError:
            return False
    else:
        return False
    if scheme != _SCRYPT_SCHEME or not _params_ok(n, r, p):
        return False
    try:
        salt = base64.b64decode(salt_b64, validate=True)
        expected = base64.b64decode(digest_b64, validate=True)
    except ValueError:  # binascii.Error, for a hash that is not base64
        return False
    return hmac.compare_digest(_digest(password, salt, n, r, p), expected)


def create_session_token(user_id: int) -> str:
    now = datetime.now(UTC)
    payload = {"sub": str(user_id), "iat": now, "exp": now + timedelta(hours=settings.session_hours)}
    return jwt.encode(payload, settings.secret_key, algorithm=_ALGORITHM)


def read_session_token(token: str) -> int | None:
    """The user id in a valid, unexpired token, or None."""
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[_ALGORITHM])
        return int(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


# No 0/O or 1/I, so a code read aloud in class is typed correctly.
_JOIN_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def new_join_code() -> str:
    return "".join(secrets.choice(_JOIN_ALPHABET) for _ in range(8))
