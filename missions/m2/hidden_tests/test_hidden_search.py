"""Hidden tests for M2 (SHELF-142). Copied in only after the student's files are in place.

The four checks named on the review screen: pages cover every result once; stable order
(newest first); last partial page; empty search.
"""

import random


def all_pages(client, q, size=20):
    ids, page = [], 1
    while True:
        items = client.get("/search", params={"q": q, "page": page, "size": size}).json()["items"]
        if not items:
            return ids
        ids.extend(item["id"] for item in items)
        page += 1
        assert page < 50, "search never returned an empty page"


def test_pages_cover_every_result_once(client, add_listing):
    expected = {add_listing(f"Calculus vol. {n}") for n in range(45)}
    add_listing("Organic Chemistry")
    ids = all_pages(client, "calculus")
    assert len(ids) == len(set(ids)), "a listing appeared on more than one page"
    assert set(ids) == expected


def test_results_are_newest_first_in_a_stable_order(client, add_listing):
    # Insertion order differs from created_at order, and two listings share a timestamp,
    # so only an explicit ORDER BY created_at DESC, id DESC gives the expected order.
    stamps = [f"2026-11-{day:02d}T10:00:00+00:00" for day in range(1, 26)]
    stamps.append(stamps[10])
    random.Random(142).shuffle(stamps)
    rows = [(add_listing(f"Calculus {n}", created_at=stamp), stamp) for n, stamp in enumerate(stamps)]
    expected = [listing_id for listing_id, _ in sorted(rows, key=lambda r: (r[1], r[0]), reverse=True)]
    assert all_pages(client, "calculus") == expected


def test_last_partial_page(client, add_listing):
    for n in range(45):
        add_listing(f"Calculus {n}")
    pages = [
        len(client.get("/search", params={"q": "calculus", "page": page}).json()["items"])
        for page in (1, 2, 3, 4)
    ]
    assert pages == [20, 20, 5, 0]


def test_empty_search(client, add_listing):
    add_listing("Calculus")
    response = client.get("/search", params={"q": "linguistics", "page": 1})
    assert response.status_code == 200
    assert response.json() == {"page": 1, "items": []}
