from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException

from backend import db

router = APIRouter()


def current_user(x_user_id: int | None = Header(default=None)) -> dict[str, Any]:
    """The signed-in user. The campus gateway checks the session and sets X-User-Id."""
    if x_user_id is None:
        raise HTTPException(401, "Sign in first.")
    rows = db.execute("SELECT id, name, email FROM users WHERE id = %s", (x_user_id,))
    if not rows:
        raise HTTPException(401, "Unknown user.")
    return rows[0]


@router.get("/users/me")
def me(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    return user


@router.get("/users/{user_id}/listings")
def listings_by_seller(user_id: int) -> dict[str, Any]:
    rows = db.execute(
        "SELECT * FROM listings WHERE seller_id = %s ORDER BY created_at DESC, id DESC",
        (user_id,),
    )
    return {"items": rows}
