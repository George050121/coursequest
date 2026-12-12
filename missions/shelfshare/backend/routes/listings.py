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
