# ShelfShare

ShelfShare is Lumen Labs' campus textbook exchange. Students list the books they no longer need,
and other students search for them by title or course code.

> This codebase is fictional. It was written for CourseQuest missions and has no real users.

## What it does

- **Listings.** A seller posts a book with a title, course code, price and condition.
- **Search.** Anyone can search listings by title. Results are **newest first** (the most
  recently listed book is the first result on page 1), 20 per page. Pages start at 1.
- **Users.** Signed-in users can create listings. Sign-in is handled by the campus gateway,
  which passes the user's id to the API in the `X-User-Id` header.

## Run the tests

```sh
pip install fastapi httpx pytest
python -m pytest backend/tests
```

The tests use an in-memory SQLite database built from `db/schema.sql`. They need no MySQL.

## Where things are

| Path | What is there |
|---|---|
| `backend/app.py` | The FastAPI app; includes the route modules |
| `backend/routes/` | One module per area: `listings.py`, `search.py`, `users.py` |
| `backend/db.py` | The database helper every route uses |
| `backend/tests/` | API tests (`conftest.py` sets up the database and the test client) |
| `db/schema.sql` | The tables |
| `frontend/src/` | The React app: `SearchPage.tsx`, `ListingCard.tsx`, `api.ts` |
| `logs/` | Recent API access logs |
| `dashboards/` | Latency numbers from the monitoring dashboard |

See `ARCHITECTURE.md` for how a request flows through the system.

## Conventions

- Routes call `db.execute(sql, params)` with `%s` placeholders. Never format values into SQL.
- A missing record is `404`. A request that conflicts with the current state is `409`.
- Every bug fix comes with a test that fails without the fix.
