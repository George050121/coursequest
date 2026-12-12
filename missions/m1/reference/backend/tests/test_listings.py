AS_ANA = {"X-User-Id": "1"}
AS_BEN = {"X-User-Id": "2"}


def test_get_listing(client, add_listing):
    listing_id = add_listing("Calculus: Early Transcendentals", course_code="MATH 221")
    response = client.get(f"/listings/{listing_id}")
    assert response.status_code == 200
    assert response.json()["course_code"] == "MATH 221"


def test_missing_listing_is_404(client):
    assert client.get("/listings/999").status_code == 404


def test_create_listing_needs_sign_in(client):
    response = client.post("/listings", json={"title": "Organic Chemistry", "price_cents": 2000})
    assert response.status_code == 401


def test_create_listing(client):
    response = client.post(
        "/listings", json={"title": "Organic Chemistry", "price_cents": 2000}, headers=AS_ANA
    )
    assert response.status_code == 201
    assert response.json()["seller_id"] == 1


def test_save_and_list_saved(client, add_listing):
    listing_id = add_listing("Calculus")
    assert client.post(f"/listings/{listing_id}/save", headers=AS_ANA).status_code == 201
    items = client.get("/saved", headers=AS_ANA).json()["items"]
    assert [item["id"] for item in items] == [listing_id]


def test_save_twice_returns_409(client, add_listing):
    listing_id = add_listing("Calculus")
    client.post(f"/listings/{listing_id}/save", headers=AS_ANA)
    assert client.post(f"/listings/{listing_id}/save", headers=AS_ANA).status_code == 409


def test_save_unknown_listing_returns_404(client):
    assert client.post("/listings/999/save", headers=AS_ANA).status_code == 404


def test_unsave(client, add_listing):
    listing_id = add_listing("Calculus")
    client.post(f"/listings/{listing_id}/save", headers=AS_ANA)
    assert client.delete(f"/listings/{listing_id}/save", headers=AS_ANA).status_code == 204
    assert client.get("/saved", headers=AS_ANA).json()["items"] == []


def test_other_users_saved_listings_are_not_shown(client, add_listing):
    listing_id = add_listing("Calculus")
    client.post(f"/listings/{listing_id}/save", headers=AS_BEN)
    assert client.get("/saved", headers=AS_ANA).json()["items"] == []
