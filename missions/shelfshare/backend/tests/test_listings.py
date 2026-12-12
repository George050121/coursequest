AS_ANA = {"X-User-Id": "1"}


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
