"""Hidden tests for M1 (SHELF-131). Copied in only after the student's files are in place."""

AS_ANA = {"X-User-Id": "1"}
AS_BEN = {"X-User-Id": "2"}


def saved_ids(client, headers):
    response = client.get("/saved", headers=headers)
    assert response.status_code == 200
    return [item["id"] for item in response.json()["items"]]


def test_save_then_listed(client, add_listing):
    listing_id = add_listing("Calculus")
    response = client.post(f"/listings/{listing_id}/save", headers=AS_ANA)
    assert response.status_code == 201
    assert response.json() == {"listing_id": listing_id, "saved": True}
    assert saved_ids(client, AS_ANA) == [listing_id]


def test_saved_items_have_the_listing_shape(client, add_listing):
    listing_id = add_listing("Calculus", course_code="MATH 221")
    client.post(f"/listings/{listing_id}/save", headers=AS_ANA)
    item = client.get("/saved", headers=AS_ANA).json()["items"][0]
    assert item == client.get(f"/listings/{listing_id}").json()


def test_save_twice_is_409(client, add_listing):
    listing_id = add_listing("Calculus")
    client.post(f"/listings/{listing_id}/save", headers=AS_ANA)
    assert client.post(f"/listings/{listing_id}/save", headers=AS_ANA).status_code == 409
    assert saved_ids(client, AS_ANA) == [listing_id]


def test_save_missing_listing_is_404(client):
    assert client.post("/listings/999/save", headers=AS_ANA).status_code == 404


def test_unsave(client, add_listing):
    listing_id = add_listing("Calculus")
    client.post(f"/listings/{listing_id}/save", headers=AS_ANA)
    assert client.delete(f"/listings/{listing_id}/save", headers=AS_ANA).status_code == 204
    assert saved_ids(client, AS_ANA) == []
    assert client.delete(f"/listings/{listing_id}/save", headers=AS_ANA).status_code == 404


def test_saved_listings_are_per_user(client, add_listing):
    first = add_listing("Calculus")
    second = add_listing("Physics")
    client.post(f"/listings/{first}/save", headers=AS_ANA)
    client.post(f"/listings/{second}/save", headers=AS_BEN)
    assert saved_ids(client, AS_ANA) == [first]
    assert saved_ids(client, AS_BEN) == [second]


def test_needs_sign_in(client, add_listing):
    listing_id = add_listing("Calculus")
    assert client.post(f"/listings/{listing_id}/save").status_code == 401
    assert client.delete(f"/listings/{listing_id}/save").status_code == 401
    assert client.get("/saved").status_code == 401
