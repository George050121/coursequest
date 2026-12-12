# ShelfShare architecture

```
Browser (React, frontend/src)
   │  fetch("/api/...")
   ▼
Campus gateway ── checks the session, adds X-User-Id
   │
   ▼
FastAPI (backend/app.py → backend/routes/*.py)
   │  db.execute(sql, params)
   ▼
MySQL 8 (production) · SQLite (tests and local development)
```

## Request flow: search

1. `frontend/src/SearchPage.tsx` keeps the query and the page number in state and calls
   `searchListings(q, page)` in `frontend/src/api.ts`.
2. `api.ts` calls `GET /api/search?q=...&page=...`. The gateway strips `/api`.
3. `backend/routes/search.py` runs one `SELECT` with `LIMIT` and `OFFSET` and returns
   `{"page": ..., "items": [...]}`.
4. The page renders each item with `frontend/src/ListingCard.tsx`.

## Backend

- **Routes** live in `backend/routes/`. Each module has its own `APIRouter`, included in
  `backend/app.py`.
- **The signed-in user** comes from `current_user` in `backend/routes/users.py`. Add
  `user: dict = Depends(current_user)` to any route that needs one; it returns `401` if nobody is
  signed in.
- **Database access** goes through `backend/db.py`:
  - `db.execute(sql, params)` returns a list of rows as dicts.
  - `db.insert(sql, params)` returns the new row's id.
  - Placeholders are `%s` (MySQL style); on SQLite the helper rewrites them.
- **Schema** changes go in `db/schema.sql`. Tests build the database from that file.

## Data

| Table | What a row is |
|---|---|
| `users` | A student with a ShelfShare account |
| `listings` | A book for sale. `created_at` is UTC in ISO 8601, so it sorts as text. |

About 50,000 listings in production; most searches happen in the first two weeks of term.

## Logs and monitoring

- `logs/api-YYYY-MM-DD.log`: one line per request. Search lines show the ids returned and
  the number of results (`n`).
- `dashboards/search-latency.txt`: search latency (p50 and p95) by week.
