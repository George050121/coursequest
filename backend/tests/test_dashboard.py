from __future__ import annotations

from collections.abc import Generator
from contextlib import contextmanager

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.main import app
from app.models import (
    Attempt,
    AttemptStatus,
    Enrollment,
    Mission,
    Override,
    Review,
    Role,
    Skill,
    SkillStatus,
    User,
)


@contextmanager
def database() -> Generator[Session, None, None]:
    db_generator = app.dependency_overrides[get_db]()
    db = next(db_generator)
    try:
        yield db
    finally:
        db_generator.close()


def test_dashboard_requires_enrollment_and_returns_empty_progress(make_client):
    instructor = make_client("prof@uni.edu", "instructor")
    course = instructor.post("/api/courses", json={"title": "CS 639"}).json()
    student = make_client("sam@uni.edu")

    url = f"/api/courses/{course['id']}/dashboard"
    assert instructor.get(url).status_code == 404
    assert student.get(url).status_code == 404

    student.post("/api/courses/join", json={"join_code": course["join_code"]})
    response = student.get(url)
    assert response.status_code == 200, response.text
    body = response.json()

    assert [mission["key"] for mission in body["missions"]] == ["M1", "M2", "M3"]
    assert all(mission["status"] == "not_started" for mission in body["missions"])
    assert all(mission["best_score"] is None for mission in body["missions"])
    assert [mission["locked"] for mission in body["missions"]] == [False, False, True]
    assert body["current_level"] == "new_grad"
    assert body["promotion_progress"] == {
        "passed_missions": 0,
        "total_missions": 3,
        "average_score": None,
        "average_required": 3.5,
        "rubric_items_scored": 0,
        "rubric_items_total": 16,
        "lowest_item_score": None,
        "item_score_floor": 2,
        "eligible": False,
    }


def test_dashboard_uses_each_missions_best_attempt(make_client):
    instructor = make_client("prof@uni.edu", "instructor")
    course = instructor.post("/api/courses", json={"title": "CS 639"}).json()
    student = make_client("sam@uni.edu")
    student.post("/api/courses/join", json={"join_code": course["join_code"]})

    with database() as db:
        enrollment = db.scalar(
            select(Enrollment).where(
                Enrollment.course_id == course["id"],
                Enrollment.student_id
                == db.scalar(select(User.id).where(User.email == "sam@uni.edu", User.role == Role.student)),
            )
        )
        assert enrollment is not None
        missions = {mission.key: mission for mission in db.scalars(select(Mission))}
        db.add_all(
            [
                Skill(
                    course_id=course["id"],
                    name="Testing",
                    description="Write tests.",
                    status=SkillStatus.confirmed,
                    rubric_skill="Testing",
                ),
                Skill(
                    course_id=course["id"],
                    name="Unmapped skill",
                    description="No matching rubric tag.",
                    status=SkillStatus.confirmed,
                ),
            ]
        )

        def add_attempt(
            mission_key: str, attempt_status: AttemptStatus, scores: dict[str, int], passed: bool
        ) -> None:
            attempt = Attempt(
                enrollment_id=enrollment.id,
                mission_id=missions[mission_key].id,
                status=attempt_status,
            )
            db.add(attempt)
            db.flush()
            db.add(
                Review(
                    attempt_id=attempt.id,
                    scores={key: {"score": score} for key, score in scores.items()},
                    average=sum(scores.values()) / len(scores),
                    passed=passed,
                    model="test",
                )
            )

        add_attempt(
            "M1",
            AttemptStatus.passed,
            {
                "feature_works": 5,
                "right_place": 2,
                "tests_added": 2,
                "ui_states": 3,
                "pr_description": 4,
            },
            True,
        )
        add_attempt(
            "M1",
            AttemptStatus.changes_requested,
            {
                "feature_works": 4,
                "right_place": 3,
                "tests_added": 3,
                "ui_states": 2,
                "pr_description": 1,
            },
            False,
        )
        add_attempt(
            "M2",
            AttemptStatus.passed,
            {
                "fix_correct": 5,
                "failing_test_first": 4,
                "root_cause": 4,
                "log_evidence": 4,
                "clear_handoff": 3,
                "alternatives": 3,
            },
            True,
        )
        add_attempt(
            "M3",
            AttemptStatus.passed,
            {
                "measured": 4,
                "alternatives": 3,
                "tradeoffs": 2,
                "follow_ups": 4,
                "verification": 4,
            },
            True,
        )
        db.commit()

    body = student.get(f"/api/courses/{course['id']}/dashboard").json()
    missions_out = {mission["key"]: mission for mission in body["missions"]}
    assert missions_out["M1"]["status"] == "passed"
    assert missions_out["M1"]["best_score"] == 3.2  # the passed M1 attempt, not item maxima
    assert missions_out["M1"]["locked"] is False
    assert missions_out["M3"]["locked"] is False  # M2 passed

    skills_out = {skill["name"]: skill for skill in body["skills"]}
    assert skills_out["Testing"]["rubric_skill"] == "Testing"
    assert skills_out["Testing"]["level"] == 3  # M1 passed tests_added=2, M2=4
    assert skills_out["Unmapped skill"]["level"] is None

    progress = body["promotion_progress"]
    assert progress["passed_missions"] == 3
    assert progress["average_score"] == 3.5  # the 16 scores from each mission's best attempt
    assert progress["lowest_item_score"] == 2
    assert progress["eligible"] is True


def _setup_course(make_client):
    instructor = make_client("prof@uni.edu", "instructor")
    course = instructor.post("/api/courses", json={"title": "CS 639"}).json()
    student = make_client("sam@uni.edu")
    student.post("/api/courses/join", json={"join_code": course["join_code"]})
    with database() as db:
        student_id = db.scalar(
            select(User.id).where(User.email == "sam@uni.edu", User.role == Role.student)
        )
        enrollment_id = db.scalar(
            select(Enrollment.id).where(
                Enrollment.course_id == course["id"], Enrollment.student_id == student_id
            )
        )
        mission_ids = {mission.key: mission.id for mission in db.scalars(select(Mission))}
        instructor_id = db.scalar(
            select(User.id).where(User.email == "prof@uni.edu", User.role == Role.instructor)
        )
    return course, student, enrollment_id, mission_ids, instructor_id


def _add_attempt(db, enrollment_id, mission_id, status, scores, passed) -> Review:
    attempt = Attempt(enrollment_id=enrollment_id, mission_id=mission_id, status=status)
    db.add(attempt)
    db.flush()
    review = Review(
        attempt_id=attempt.id,
        scores={key: {"score": score} for key, score in scores.items()},
        average=sum(scores.values()) / len(scores),
        passed=passed,
        model="test",
    )
    db.add(review)
    db.flush()
    return review


def _add_testing_skill(db, course_id):
    db.add(
        Skill(
            course_id=course_id,
            name="Testing",
            description="Write tests.",
            status=SkillStatus.confirmed,
            rubric_skill="Testing",
        )
    )


def test_promotion_uses_the_counted_attempt_not_item_maxima(make_client):
    course, student, enrollment_id, mission_ids, _ = _setup_course(make_client)
    with database() as db:
        _add_testing_skill(db, course["id"])
        _add_attempt(
            db,
            enrollment_id,
            mission_ids["M1"],
            AttemptStatus.passed,
            {"feature_works": 5, "right_place": 1, "tests_added": 2, "ui_states": 3, "pr_description": 4},
            True,
        )
        # A later failed attempt with high scores must not hide the 1 in the counted attempt.
        _add_attempt(
            db,
            enrollment_id,
            mission_ids["M1"],
            AttemptStatus.changes_requested,
            {"feature_works": 3, "right_place": 5, "tests_added": 5, "ui_states": 5, "pr_description": 5},
            False,
        )
        _add_attempt(
            db,
            enrollment_id,
            mission_ids["M2"],
            AttemptStatus.passed,
            {
                "fix_correct": 5,
                "failing_test_first": 4,
                "root_cause": 4,
                "log_evidence": 4,
                "clear_handoff": 3,
                "alternatives": 3,
            },
            True,
        )
        _add_attempt(
            db,
            enrollment_id,
            mission_ids["M3"],
            AttemptStatus.passed,
            {"measured": 4, "alternatives": 3, "tradeoffs": 2, "follow_ups": 4, "verification": 4},
            True,
        )
        db.commit()

    body = student.get(f"/api/courses/{course['id']}/dashboard").json()
    missions_out = {mission["key"]: mission for mission in body["missions"]}
    assert missions_out["M1"]["best_score"] == 3.0
    assert missions_out["M3"]["locked"] is False
    skills_out = {skill["name"]: skill for skill in body["skills"]}
    assert skills_out["Testing"]["level"] == 3  # M1 counted tests_added=2, not the failed 5
    progress = body["promotion_progress"]
    assert progress["passed_missions"] == 3
    assert progress["average_score"] == 3.4375
    assert progress["lowest_item_score"] == 1
    assert progress["eligible"] is False


def test_a_mission_without_a_passed_attempt_uses_its_best_attempt_as_fallback(make_client):
    course, student, enrollment_id, mission_ids, _ = _setup_course(make_client)
    with database() as db:
        _add_testing_skill(db, course["id"])
        _add_attempt(
            db,
            enrollment_id,
            mission_ids["M1"],
            AttemptStatus.changes_requested,
            {"feature_works": 3, "right_place": 4, "tests_added": 5, "ui_states": 5, "pr_description": 4},
            False,
        )
        db.commit()

    body = student.get(f"/api/courses/{course['id']}/dashboard").json()
    missions_out = {mission["key"]: mission for mission in body["missions"]}
    assert missions_out["M1"]["status"] == "changes_requested"
    assert missions_out["M1"]["best_score"] == 4.2
    assert missions_out["M3"]["locked"] is True
    assert {skill["name"]: skill for skill in body["skills"]}["Testing"]["level"] == 5
    progress = body["promotion_progress"]
    assert progress["passed_missions"] == 0
    assert progress["average_score"] == 4.2
    assert progress["rubric_items_scored"] == 5
    assert progress["lowest_item_score"] == 3
    assert progress["eligible"] is False


def test_each_mission_names_the_attempt_its_score_comes_from(make_client):
    course, student, enrollment_id, mission_ids, _ = _setup_course(make_client)
    m1 = {"feature_works": 5, "right_place": 4, "tests_added": 4, "ui_states": 4, "pr_description": 4}
    with database() as db:
        counted = _add_attempt(db, enrollment_id, mission_ids["M1"], AttemptStatus.passed, m1, True)
        # A later attempt with a higher average that fails the hidden tests does not count.
        failed = {**dict.fromkeys(m1, 5), "feature_works": 3}
        _add_attempt(db, enrollment_id, mission_ids["M1"], AttemptStatus.changes_requested, failed, False)
        # Without a passed attempt, the best reviewed one stands in.
        stand_in = _add_attempt(
            db,
            enrollment_id,
            mission_ids["M2"],
            AttemptStatus.changes_requested,
            {"fix_correct": 1, "failing_test_first": 3, "root_cause": 3},
            False,
        )
        db.commit()
        counted_id, stand_in_id = counted.attempt_id, stand_in.attempt_id

    body = student.get(f"/api/courses/{course['id']}/dashboard").json()
    review_ids = {mission["key"]: mission["review_attempt_id"] for mission in body["missions"]}
    assert review_ids == {"M1": counted_id, "M2": stand_in_id, "M3": None}


def test_dashboard_reads_scores_after_an_instructor_override(make_client):
    course, student, enrollment_id, mission_ids, instructor_id = _setup_course(make_client)
    with database() as db:
        _add_testing_skill(db, course["id"])
        m1_review = _add_attempt(
            db,
            enrollment_id,
            mission_ids["M1"],
            AttemptStatus.passed,
            {"feature_works": 5, "right_place": 1, "tests_added": 2, "ui_states": 3, "pr_description": 4},
            True,
        )
        _add_attempt(
            db,
            enrollment_id,
            mission_ids["M2"],
            AttemptStatus.passed,
            {
                "fix_correct": 5,
                "failing_test_first": 4,
                "root_cause": 4,
                "log_evidence": 4,
                "clear_handoff": 3,
                "alternatives": 3,
            },
            True,
        )
        _add_attempt(
            db,
            enrollment_id,
            mission_ids["M3"],
            AttemptStatus.passed,
            {"measured": 4, "alternatives": 3, "tradeoffs": 2, "follow_ups": 4, "verification": 4},
            True,
        )
        db.add(
            Override(
                review_id=m1_review.id,
                instructor_id=instructor_id,
                item="right_place",
                old_score=1,
                new_score=2,
                reason="Corrected on review.",
            )
        )
        db.commit()

    body = student.get(f"/api/courses/{course['id']}/dashboard").json()
    missions_out = {mission["key"]: mission for mission in body["missions"]}
    assert missions_out["M1"]["best_score"] == 3.2  # 5, 2 (overridden), 2, 3, 4
    progress = body["promotion_progress"]
    assert progress["average_score"] == 3.5
    assert progress["lowest_item_score"] == 2
    assert progress["eligible"] is True


def test_m3_locked_until_m2_passes(make_client):
    course, student, enrollment_id, mission_ids, _ = _setup_course(make_client)
    body = student.get(f"/api/courses/{course['id']}/dashboard").json()
    missions_out = {mission["key"]: mission for mission in body["missions"]}
    assert missions_out["M3"]["locked"] is True

    with database() as db:
        _add_attempt(
            db,
            enrollment_id,
            mission_ids["M2"],
            AttemptStatus.passed,
            {
                "fix_correct": 5,
                "failing_test_first": 4,
                "root_cause": 4,
                "log_evidence": 4,
                "clear_handoff": 3,
                "alternatives": 3,
            },
            True,
        )
        db.commit()

    body = student.get(f"/api/courses/{course['id']}/dashboard").json()
    missions_out = {mission["key"]: mission for mission in body["missions"]}
    assert missions_out["M3"]["locked"] is False


def test_overrides_re_run_pass_fail_and_lock_m3(make_client):
    """The reviewer's probe: an M2 review passed at 3.0, then two 3s become 1s."""
    course, student, enrollment_id, mission_ids, instructor_id = _setup_course(make_client)
    with database() as db:
        m2_review = _add_attempt(
            db,
            enrollment_id,
            mission_ids["M2"],
            AttemptStatus.passed,
            {
                "fix_correct": 5,
                "failing_test_first": 3,
                "root_cause": 3,
                "log_evidence": 3,
                "clear_handoff": 3,
                "alternatives": 1,
            },
            True,
        )
        db.add_all(
            [
                Override(
                    review_id=m2_review.id,
                    instructor_id=instructor_id,
                    item="failing_test_first",
                    old_score=3,
                    new_score=1,
                    reason="Test does not prove the bug.",
                ),
                Override(
                    review_id=m2_review.id,
                    instructor_id=instructor_id,
                    item="root_cause",
                    old_score=3,
                    new_score=1,
                    reason="Only one cause explained.",
                ),
            ]
        )
        db.commit()

    body = student.get(f"/api/courses/{course['id']}/dashboard").json()
    missions_out = {mission["key"]: mission for mission in body["missions"]}
    # 5 + 1 + 1 + 3 + 3 + 1 = 14 / 6
    assert missions_out["M2"]["best_score"] == pytest.approx(14 / 6)
    assert missions_out["M2"]["status"] == "changes_requested"
    assert missions_out["M3"]["locked"] is True
    progress = body["promotion_progress"]
    assert progress["passed_missions"] == 0
    assert progress["average_score"] == pytest.approx(14 / 6)
    assert progress["lowest_item_score"] == 1
    assert progress["eligible"] is False


def test_your_courses_shows_the_level_the_rule_gives_and_stores_nothing(make_client):
    """Promotion is computed on every read (docs/spec.md); the stored level stays new_grad."""
    course, student, enrollment_id, mission_ids, instructor_id = _setup_course(make_client)
    assert [c["level"] for c in student.get("/api/courses").json()] == ["new_grad"]
    with database() as db:
        _add_attempt(
            db,
            enrollment_id,
            mission_ids["M1"],
            AttemptStatus.passed,
            {"feature_works": 5, "right_place": 2, "tests_added": 2, "ui_states": 3, "pr_description": 4},
            True,
        )
        _add_attempt(
            db,
            enrollment_id,
            mission_ids["M2"],
            AttemptStatus.passed,
            {
                "fix_correct": 5,
                "failing_test_first": 4,
                "root_cause": 4,
                "log_evidence": 4,
                "clear_handoff": 3,
                "alternatives": 3,
            },
            True,
        )
        m3_review_id = _add_attempt(
            db,
            enrollment_id,
            mission_ids["M3"],
            AttemptStatus.passed,
            {"measured": 4, "alternatives": 3, "tradeoffs": 2, "follow_ups": 4, "verification": 4},
            True,
        ).id
        db.commit()

    dashboard = student.get(f"/api/courses/{course['id']}/dashboard").json()
    assert dashboard["promotion_progress"]["eligible"] is True  # 56 / 16 = 3.5, lowest item 2
    assert dashboard["current_level"] == "new_grad"  # the dashboard still reports the stored level
    assert [c["level"] for c in student.get("/api/courses").json()] == ["software_engineer"]
    assert student.get(f"/api/courses/{course['id']}").json()["level"] == "software_engineer"
    with database() as db:
        assert db.get(Enrollment, enrollment_id).level == "new_grad"  # nothing was written

    # An instructor change that breaks the rule takes the promotion back on the next read.
    with database() as db:
        db.add(
            Override(
                review_id=m3_review_id,
                instructor_id=instructor_id,
                item="tradeoffs",
                old_score=2,
                new_score=1,
                reason="No trade-off is named.",
            )
        )
        db.commit()
    assert [c["level"] for c in student.get("/api/courses").json()] == ["new_grad"]
