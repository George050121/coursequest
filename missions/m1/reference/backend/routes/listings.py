from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from backend import db
from backend.routes.users import current_user

router = APIRouter()


class NewListing(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    course_code: str = Field(default="", max_length=20)
    price_cents: int = Field(ge=0)
    book_condition: Literal["new", "good", "worn"] = "good"


@router.get("/listings/{listing_id}")
def get_listing(listing_id: int) -> dict[str, Any]:
    rows = db.execute("SELECT * FROM listings WHERE id = %s", (listing_id,))
    if not rows:
        raise HTTPException(404, "Listing not found.")
    return rows[0]


@router.post("/listings", status_code=201)
def create_listing(body: NewListing, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    listing_id = db.insert(
        "INSERT INTO listings (seller_id, title, course_code, price_cents, book_condition, created_at) "
        "VALUES (%s, %s, %s, %s, %s, %s)",
        (
            user["id"],
            body.title,
            body.course_code,
            body.price_cents,
            body.book_condition,
            datetime.now(UTC).isoformat(timespec="seconds"),
        ),
    )
    return get_listing(listing_id)


def _is_saved(user_id: int, listing_id: int) -> bool:
    return bool(
        db.execute(
            "SELECT 1 FROM saved_listings WHERE user_id = %s AND listing_id = %s",
            (user_id, listing_id),
        )
    )


@router.post("/listings/{listing_id}/save", status_code=201)
def save_listing(listing_id: int, user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    get_listing(listing_id)  # 404 if the listing does not exist
    if _is_saved(user["id"], listing_id):
        raise HTTPException(409, "Listing is already saved.")
    db.execute(
        "INSERT INTO saved_listings (user_id, listing_id, saved_at) VALUES (%s, %s, %s)",
        (user["id"], listing_id, datetime.now(UTC).isoformat(timespec="seconds")),
    )
    return {"listing_id": listing_id, "saved": True}


@router.delete("/listings/{listing_id}/save", status_code=204)
def unsave_listing(listing_id: int, user: dict[str, Any] = Depends(current_user)) -> None:
    if not _is_saved(user["id"], listing_id):
        raise HTTPException(404, "Listing is not saved.")
    db.execute(
        "DELETE FROM saved_listings WHERE user_id = %s AND listing_id = %s",
        (user["id"], listing_id),
    )


@router.get("/saved")
def saved_listings(user: dict[str, Any] = Depends(current_user)) -> dict[str, Any]:
    rows = db.execute(
        "SELECT listings.* FROM saved_listings "
        "JOIN listings ON listings.id = saved_listings.listing_id "
        "WHERE saved_listings.user_id = %s "
        "ORDER BY saved_listings.saved_at DESC, listings.id DESC",
        (user["id"],),
    )
    return {"items": rows}
