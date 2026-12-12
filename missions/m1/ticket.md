# SHELF-131 · Let people save listings

**Type:** Feature · **Reporter:** Product · **Priority:** Normal

Students compare a few listings before they buy. Right now they keep the tabs open or write the
ids down. Let them save a listing and see their saved listings later.

## Acceptance criteria

- `POST /listings/{id}/save` saves the listing for the signed-in user and returns `201` with
  `{"listing_id": <id>, "saved": true}`.
  - `404` if the listing does not exist.
  - `409` if the user already saved it.
- `DELETE /listings/{id}/save` removes it and returns `204`. `404` if it was not saved.
- `GET /saved` returns `{"items": [...]}`: the signed-in user's saved listings, each in the same
  shape as `GET /listings/{id}`. A user sees only their own saved listings.
- All three need a signed-in user (`401` otherwise).
- Each listing card has a **Save** button. While the request runs, the button is disabled.
  After it succeeds, it says **Saved**. If it fails, the card says so; the button does not
  pretend it worked.

## Notes

- Follow the existing patterns (see `README.md` and `ARCHITECTURE.md`).
- Add tests for the new endpoints.
