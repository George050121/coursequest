from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy import text

from app import models  # noqa: F401  (registers the tables on Base.metadata)
from app.db import Base, SessionLocal, engine
from app.deps import DbSession
from app.routers import attempts, auth, courses, materials, missions, reviews
from app.seed import seed_missions


def init_db() -> None:
    # Creates missing tables only. Changing an existing table needs a migration (or, before
    # there is real data, `docker compose down -v`).
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        seed_missions(db)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    init_db()
    yield


app = FastAPI(title="CourseQuest API", lifespan=lifespan)
app.include_router(auth.router)
app.include_router(courses.router)
app.include_router(missions.router)
app.include_router(materials.router)
app.include_router(attempts.router)
app.include_router(reviews.router)


@app.get("/api/health")
def health(db: DbSession) -> dict[str, bool]:
    # Checks the database too, so the smoke test fails if MySQL is unreachable.
    db.execute(text("SELECT 1"))
    return {"ok": True}
