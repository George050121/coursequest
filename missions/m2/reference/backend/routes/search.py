from fastapi import APIRouter

from backend import db

router = APIRouter()


@router.get("/search")
def search(q: str, page: int = 1, size: int = 20):
    offset = (page - 1) * size
    rows = db.execute(
        "SELECT * FROM listings WHERE title LIKE %s "
        "ORDER BY created_at DESC, id DESC "
        "LIMIT %s OFFSET %s",
        (f"%{q}%", size, offset))
    return {"page": page, "items": rows}
