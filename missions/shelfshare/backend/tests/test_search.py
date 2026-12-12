def test_search_returns_the_requested_page_number(client, add_listing):
    add_listing("Calculus")
    response = client.get("/search", params={"q": "calculus", "page": 2})
    assert response.status_code == 200
    assert response.json()["page"] == 2


def test_search_with_no_match_is_empty(client, add_listing):
    add_listing("Calculus")
    response = client.get("/search", params={"q": "linguistics"})
    assert response.json()["items"] == []
