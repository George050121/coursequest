import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from backend import db
from backend.routes import listings, search, users


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    db.connect(os.getenv("SHELFSHARE_DB", "shelfshare.db"))
    yield


app = FastAPI(title="ShelfShare API", lifespan=lifespan)
app.include_router(listings.router)
app.include_router(search.router)
app.include_router(users.router)
