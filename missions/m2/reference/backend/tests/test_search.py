def test_search_returns_the_requested_page_number(client, add_listing):
    add_listing("Calculus")
    response = client.get("/search", params={"q": "calculus", "page": 2})
    assert response.status_code == 200
    assert response.json()["page"] == 2


def test_search_with_no_match_is_empty(client, add_listing):
    add_listing("Calculus")
    response = client.get("/search", params={"q": "linguistics"})
    assert response.json()["items"] == []


def test_first_page_starts_at_first_result(client, add_listing):
    ids = [add_listing(f"Calculus {n}") for n in range(25)]
    items = client.get("/search", params={"q": "calculus", "page": 1}).json()["items"]
    assert items[0]["id"] == ids[-1]  # the newest listing


def test_pages_cover_every_result_once(client, add_listing):
    ids = {add_listing(f"Calculus {n}") for n in range(25)}
    seen = []
    for page in (1, 2):
        seen += [i["id"] for i in client.get("/search", params={"q": "calculus", "page": page}).json()["items"]]
    assert sorted(seen) == sorted(ids)
