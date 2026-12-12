-- ShelfShare tables. Tests and local development load this file into SQLite.
-- Production runs MySQL 8 with the same tables.

CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE
);

CREATE TABLE listings (
    id INTEGER PRIMARY KEY,
    seller_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    course_code TEXT NOT NULL DEFAULT '',
    price_cents INTEGER NOT NULL,
    book_condition TEXT NOT NULL DEFAULT 'good',
    created_at TEXT NOT NULL  -- UTC, ISO 8601, e.g. 2026-11-17T14:02:11+00:00
);

CREATE INDEX idx_listings_seller ON listings (seller_id);

CREATE TABLE saved_listings (
    user_id INTEGER NOT NULL REFERENCES users(id),
    listing_id INTEGER NOT NULL REFERENCES listings(id),
    saved_at TEXT NOT NULL,  -- UTC, ISO 8601
    PRIMARY KEY (user_id, listing_id)
);
