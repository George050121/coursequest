"""Changes made in place to JSON columns are saved by commit() (see JSONDict in app/models.py)."""

from collections.abc import Iterator

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base
from app.models import Attempt, Course, Enrollment, Mission, Review, Role, User
from app.seed import seed_missions


@pytest.fixture
def new_session() -> Iterator[sessionmaker[Session]]:
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    yield sessionmaker(bind=engine, expire_on_commit=False)
    engine.dispose()


@pytest.fixture
def attempt_id(new_session: sessionmaker[Session]) -> int:
    with new_session() as db:
        seed_missions(db)
        prof = User(email="prof@example.com", display_name="Prof", password_hash="x", role=Role.instructor)
        ana = User(email="ana@example.com", display_name="Ana", password_hash="x", role=Role.student)
        db.add_all([prof, ana])
        db.flush()
        course = Course(title="CS 639", instructor_id=prof.id, join_code="ABCD2345")
        db.add(course)
        db.flush()
        enrollment = Enrollment(course_id=course.id, student_id=ana.id)
        db.add(enrollment)
        db.flush()
        m2 = db.scalar(select(Mission).where(Mission.key == "M2"))
        attempt = Attempt(enrollment_id=enrollment.id, mission_id=m2.id, test_results={"passed": 0})
        db.add(attempt)
        db.commit()
        return attempt.id


def test_in_place_changes_to_attempt_json_are_saved(new_session, attempt_id):
    with new_session() as db:
        attempt = db.get(Attempt, attempt_id)
        attempt.files["backend/routes/search.py"] = "fixed"
        attempt.conversation.append({"role": "student", "text": "My proposal"})
        attempt.test_results["passed"] = 4
        db.commit()

    with new_session() as db:  # a fresh session reads from the database, not from memory
        attempt = db.get(Attempt, attempt_id)
        assert attempt.files == {"backend/routes/search.py": "fixed"}
        assert attempt.conversation == [{"role": "student", "text": "My proposal"}]
        assert attempt.test_results == {"passed": 4}


def test_replacing_a_review_item_is_saved(new_session, attempt_id):
    with new_session() as db:
        review = Review(
            attempt_id=attempt_id,
            scores={"root_cause": {"score": 3, "evidence": "q", "comment": "c"}},
            average=3.0,
            passed=True,
            model="fake",
        )
        db.add(review)
        db.commit()
        review_id = review.id

    with new_session() as db:
        review = db.get(Review, review_id)
        # The documented way to change a nested value: assign a new dict to the key.
        review.scores["root_cause"] = {**review.scores["root_cause"], "score": 4}
        db.commit()

    with new_session() as db:
        assert db.get(Review, review_id).scores["root_cause"]["score"] == 4
