"""Reviews: the student's flag, and the instructor's hand scoring and overrides (COU-29).

Every route answers 404 for a review the caller may not touch, so review and attempt ids cannot
be probed. The instructor routes belong to the course's owner only.
"""

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import grading
from app import missions as packages
from app.deps import DbSession, Instructor, Student
from app.models import (
    Attempt,
    AttemptStatus,
    Course,
    Enrollment,
    Flag,
    FlagStatus,
    Mission,
    Review,
    Role,
    User,
)
from app.review_view import review_view
from app.schemas import (
    FlagIn,
    FlagOut,
    FlagPatchIn,
    InstructorReviewIn,
    OverrideIn,
    ReviewOut,
)

router = APIRouter(prefix="/api", tags=["reviews"])


def _review_parts(db: Session, review_id: int) -> tuple[Review, Attempt, Mission, Enrollment]:
    review = db.get(Review, review_id)
    attempt = db.get(Attempt, review.attempt_id) if review is not None else None
    enrollment = db.get(Enrollment, attempt.enrollment_id) if attempt is not None else None
    mission = db.get(Mission, attempt.mission_id) if attempt is not None else None
    if review is None or attempt is None or enrollment is None or mission is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Review not found.")
    return review, attempt, mission, enrollment


def _attempt_parts(db: Session, attempt_id: int) -> tuple[Attempt, Mission, Enrollment]:
    attempt = db.get(Attempt, attempt_id)
    enrollment = db.get(Enrollment, attempt.enrollment_id) if attempt is not None else None
    mission = db.get(Mission, attempt.mission_id) if attempt is not None else None
    if attempt is None or enrollment is None or mission is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found.")
    return attempt, mission, enrollment


def _require_instructor_of(db: Session, enrollment: Enrollment, user: User) -> Course:
    course = db.get(Course, enrollment.course_id)
    if course is None or user.role != Role.instructor or course.instructor_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Review not found.")
    return course


@router.post("/reviews/{review_id}/flags", response_model=FlagOut, status_code=status.HTTP_201_CREATED)
def flag_review(review_id: int, body: FlagIn, user: Student, db: DbSession) -> FlagOut:
    """Ask the instructor to look at this review."""
    review, _, _, enrollment = _review_parts(db, review_id)
    if enrollment.student_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Review not found.")
    open_flag = db.scalar(
        select(Flag).where(Flag.review_id == review.id, Flag.status == FlagStatus.open)
    )
    if open_flag is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "You already flagged this review.")
    flag = Flag(review_id=review.id, student_id=user.id, reason=body.reason)
    db.add(flag)
    db.commit()
    db.refresh(flag)
    return _flag_out(flag)


def _flag_out(flag: Flag) -> FlagOut:
    return FlagOut(
        id=flag.id,
        review_id=flag.review_id,
        reason=flag.reason,
        status=flag.status,
        created_at=flag.created_at,
    )


@router.patch("/flags/{flag_id}", response_model=FlagOut)
def patch_flag(flag_id: int, body: FlagPatchIn, user: Instructor, db: DbSession) -> FlagOut:
    """Mark a flag open or resolved."""
    flag = db.get(Flag, flag_id)
    review = db.get(Review, flag.review_id) if flag is not None else None
    attempt = db.get(Attempt, review.attempt_id) if review is not None else None
    enrollment = db.get(Enrollment, attempt.enrollment_id) if attempt is not None else None
    if flag is None or review is None or attempt is None or enrollment is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Flag not found.")
    _require_instructor_of(db, enrollment, user)
    flag.status = FlagStatus.resolved if body.status == "resolved" else FlagStatus.open
    db.commit()
    db.refresh(flag)
    return _flag_out(flag)


@router.post("/reviews/{review_id}/overrides", response_model=ReviewOut)
def override_score(review_id: int, body: OverrideIn, user: Instructor, db: DbSession) -> ReviewOut:
    """Change one score with a reason; pass/fail and promotion re-run on the new scores."""
    review, _, mission, enrollment = _review_parts(db, review_id)
    _require_instructor_of(db, enrollment, user)
    if body.item not in review.scores:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This review has no such item.")
    grading.apply_override(db, review, mission, body.item, body.score, body.reason, user.id)
    db.refresh(review)
    return review_view(db, review, packages.load_mission(mission.key))


@router.post("/attempts/{attempt_id}/instructor-review", response_model=ReviewOut)
def score_by_hand(
    attempt_id: int, body: InstructorReviewIn, user: Instructor, db: DbSession
) -> ReviewOut:
    """Score a `needs_human_review` attempt by hand, as a review with `model` = instructor."""
    attempt, mission, enrollment = _attempt_parts(db, attempt_id)
    _require_instructor_of(db, enrollment, user)
    if attempt.status != AttemptStatus.needs_human_review:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "This attempt is not waiting for a person to score it."
        )
    existing = db.scalar(select(Review).where(Review.attempt_id == attempt.id))
    if existing is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "This attempt already has a review.")
    items = {item.key: (item.score, item.comment) for item in body.items}
    needed = {str(item.get("key")) for item in mission.rubric if isinstance(item.get("key"), str)}
    if len(items) != len(body.items) or needed - set(items):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            f"Score every rubric item once: {', '.join(sorted(needed))}.",
        )
    review = grading.instructor_review(db, attempt, mission, items)
    return review_view(db, review, packages.load_mission(mission.key))
