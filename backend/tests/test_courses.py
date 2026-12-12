def test_instructor_creates_course_and_student_joins(make_client):
    prof = make_client("prof@uni.edu", "instructor")
    created = prof.post("/api/courses", json={"title": "CS 639 Full-Stack"})
    assert created.status_code == 201
    course = created.json()
    code = course["join_code"]
    assert len(code) == 8

    sam = make_client("sam@uni.edu")
    joined = sam.post("/api/courses/join", json={"join_code": code.lower()})
    assert joined.status_code == 200
    assert joined.json()["id"] == course["id"]
    assert joined.json()["join_code"] is None  # students never see the code
    assert joined.json()["level"] == "new_grad"
    # Read back from the database, the timestamp still says it is UTC.
    assert joined.json()["created_at"].endswith("Z")

    # Joining again is fine and does not create a second enrollment.
    assert sam.post("/api/courses/join", json={"join_code": code}).status_code == 200
    assert len(sam.get("/api/courses").json()) == 1


def test_wrong_join_code(make_client):
    sam = make_client("sam@uni.edu")
    assert sam.post("/api/courses/join", json={"join_code": "NOPE1234"}).status_code == 404


def test_roles_are_enforced(make_client):
    sam = make_client("sam@uni.edu")
    assert sam.post("/api/courses", json={"title": "Fake"}).status_code == 403

    prof = make_client("prof@uni.edu", "instructor")
    code = prof.post("/api/courses", json={"title": "CS 639"}).json()["join_code"]
    assert prof.post("/api/courses/join", json={"join_code": code}).status_code == 403


def test_signed_out_requests_are_rejected(client):
    assert client.get("/api/courses").status_code == 401
    assert client.get("/api/missions").status_code == 401


def test_users_see_only_their_own_courses(make_client):
    prof_a = make_client("a@uni.edu", "instructor")
    prof_b = make_client("b@uni.edu", "instructor")
    course_a = prof_a.post("/api/courses", json={"title": "Course A"}).json()
    course_b = prof_b.post("/api/courses", json={"title": "Course B"}).json()

    # An instructor cannot open another instructor's course.
    assert prof_a.get(f"/api/courses/{course_b['id']}").status_code == 404
    assert [c["title"] for c in prof_a.get("/api/courses").json()] == ["Course A"]

    # A student sees only the course they joined.
    sam = make_client("sam@uni.edu")
    sam.post("/api/courses/join", json={"join_code": course_a["join_code"]})
    assert sam.get(f"/api/courses/{course_a['id']}").status_code == 200
    assert sam.get(f"/api/courses/{course_b['id']}").status_code == 404
    assert sam.get("/api/courses/9999").status_code == 404


def test_missions_are_seeded_in_order(make_client):
    sam = make_client("sam@uni.edu")
    missions = sam.get("/api/missions").json()
    assert [m["key"] for m in missions] == ["M1", "M2", "M3"]
    m2 = missions[1]
    assert m2["ticket"] == "SHELF-142"
    assert "clear_handoff" in [item["key"] for item in m2["rubric"]]
