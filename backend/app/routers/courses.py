"""Courses and join codes.

Access rule: an instructor sees only the courses they teach, a student only the courses they
joined. Anyone else gets 404, so course ids cannot be probed.
"""

from dataclasses import dataclass
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app import missions as packages
from app import scoring
from app.access import owned_course, readable_course
from app.deps import CurrentUser, DbSession, Instructor, Student
from app.models import (
    Attempt,
    AttemptStatus,
    Course,
    Enrollment,
    Flag,
    FlagStatus,
    Level,
    Mission,
    Override,
    Review,
    Role,
    Skill,
    SkillStatus,
    User,
)
from app.pass_rule import mission_passed
from app.schemas import (
    CourseCreateIn,
    CourseOut,
    DashboardMissionOut,
    DashboardOut,
    DashboardPromotionOut,
    DashboardSkillOut,
    InstructorAttemptOut,
    JoinIn,
    PromotionOut,
    PromotionSkillEvidence,
    PromotionSkillOut,
)
from app.security import new_join_code

router = APIRouter(prefix="/api/courses", tags=["courses"])


def _course_out(
    db: DbSession, course: Course, user: User, enrollment: Enrollment | None = None
) -> CourseOut:
    is_owner = user.role == Role.instructor and course.instructor_id == user.id
    level: Level | None = None
    if enrollment is not None:
        # The stored level stays new_grad: promotion is computed from the scores on every read, with
        # the rule GET /promotion uses (docs/spec.md, Data model). Nothing is written here.
        level = Level.software_engineer if scoring.collect(db, enrollment).eligible else enrollment.level
    return CourseOut(
        id=course.id,
        title=course.title,
        instructor_name=course.instructor.display_name,
        created_at=course.created_at,
        join_code=course.join_code if is_owner else None,
        level=level,
    )


@router.post("", response_model=CourseOut, status_code=status.HTTP_201_CREATED)
def create_course(body: CourseCreateIn, user: Instructor, db: DbSession) -> CourseOut:
    # A clash between two random 8-character codes is very unlikely; retry a few times anyway.
    for _ in range(5):
        course = Course(title=body.title.strip(), instructor_id=user.id, join_code=new_join_code())
        db.add(course)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            continue
        return _course_out(db, course, user)
    raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Could not create a join code. Try again.")


@router.get("", response_model=list[CourseOut])
def list_courses(user: CurrentUser, db: DbSession) -> list[CourseOut]:
    if user.role == Role.instructor:
        courses = db.scalars(
            select(Course).where(Course.instructor_id == user.id).order_by(Course.created_at)
        )
        return [_course_out(db, c, user) for c in courses]
    rows = db.execute(
        select(Course, Enrollment)
        .join(Enrollment, Enrollment.course_id == Course.id)
        .where(Enrollment.student_id == user.id)
        .order_by(Enrollment.joined_at)
    )
    return [_course_out(db, c, user, e) for c, e in rows.all()]


@router.post("/join", response_model=CourseOut)
def join_course(body: JoinIn, user: Student, db: DbSession) -> CourseOut:
    code = body.join_code.strip().upper()
    course = db.scalar(select(Course).where(Course.join_code == code))
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No course has this join code.")
    enrollment = _enrollment(db, course.id, user.id)
    if enrollment is None:  # joining twice is not an error
        enrollment = Enrollment(course_id=course.id, student_id=user.id)
        db.add(enrollment)
        try:
            db.commit()
        except IntegrityError:
            # Another join request from this student committed between the check above and this
            # insert (for example a double-click). Use the enrollment it made.
            db.rollback()
            enrollment = _enrollment(db, course.id, user.id)
            if enrollment is None:
                raise HTTPException(
                    status.HTTP_503_SERVICE_UNAVAILABLE, "Could not join the course. Try again."
                ) from None
    return _course_out(db, course, user, enrollment)


def _enrollment(db: DbSession, course_id: int, student_id: int) -> Enrollment | None:
    return db.scalar(
        select(Enrollment).where(Enrollment.course_id == course_id, Enrollment.student_id == student_id)
    )


def _review_scores(review: Review, overrides: dict[tuple[int, str], int]) -> dict[str, int]:
    """The scores the dashboard reads: the latest instructor override wins over the review."""
    scores: dict[str, int] = {}
    for key, result in review.scores.items():
        if not isinstance(result, dict):
            continue
        score = overrides.get((review.id, key), result.get("score"))
        if isinstance(score, int) and not isinstance(score, bool):
            scores[key] = score
    return scores


@dataclass(frozen=True)
class _AttemptScore:
    """One reviewed attempt with the scores and average the dashboard is allowed to use."""

    attempt: Attempt
    review: Review
    scores: dict[str, int]
    average: float
    passed: bool


def _mean(values: list[int]) -> float | None:
    return sum(values) / len(values) if values else None


def _rounded_mean(values: list[int]) -> int | None:
    average = _mean(values)
    return int(average + 0.5) if average is not None else None


@router.get("/{course_id}/dashboard", response_model=DashboardOut)
def get_dashboard(course_id: int, user: CurrentUser, db: DbSession) -> DashboardOut:
    enrollment = _enrollment(db, course_id, user.id)
    if enrollment is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Dashboard not found.")

    missions = list(db.scalars(select(Mission).order_by(Mission.position, Mission.id)))
    skills = list(
        db.scalars(
            select(Skill)
            .where(Skill.course_id == course_id, Skill.status == SkillStatus.confirmed)
            .order_by(Skill.id)
        )
    )
    overrides: dict[tuple[int, str], int] = {}
    override_rows = db.scalars(
        select(Override)
        .join(Review, Override.review_id == Review.id)
        .join(Attempt, Review.attempt_id == Attempt.id)
        .where(Attempt.enrollment_id == enrollment.id)
        .order_by(Override.created_at, Override.id)
    )
    for override in override_rows:
        overrides[(override.review_id, override.item)] = override.new_score

    rows = db.execute(
        select(Attempt, Review)
        .outerjoin(Review, Review.attempt_id == Attempt.id)
        .where(Attempt.enrollment_id == enrollment.id)
        .order_by(Attempt.created_at, Attempt.id, Review.created_at, Review.id)
    ).all()

    attempts: dict[int, Attempt] = {}
    latest_reviews: dict[int, Review] = {}
    for attempt, review in rows:
        attempts[attempt.id] = attempt
        if review is not None:
            latest_reviews[attempt.id] = review

    mission_packages = {mission.id: packages.load_mission(mission.key) for mission in missions}

    latest_attempts: dict[int, Attempt] = {}
    passed_mission_ids: set[int] = set()
    scored: list[_AttemptScore] = []
    for attempt in attempts.values():
        current = latest_attempts.get(attempt.mission_id)
        if current is None or (attempt.created_at, attempt.id) > (current.created_at, current.id):
            latest_attempts[attempt.mission_id] = attempt

        review = latest_reviews.get(attempt.id)
        if review is not None:
            scores = _review_scores(review, overrides)
            package = mission_packages.get(attempt.mission_id)
            passed = package is not None and mission_passed(package, scores)
            if passed:
                passed_mission_ids.add(attempt.mission_id)
            if scores:
                scored.append(
                    _AttemptScore(
                        attempt=attempt,
                        review=review,
                        scores=scores,
                        average=_mean(list(scores.values())) or 0.0,
                        passed=passed,
                    )
                )
        elif attempt.status == AttemptStatus.passed:
            passed_mission_ids.add(attempt.mission_id)

    rubric_items: dict[tuple[int, str], str | None] = {}
    for mission in missions:
        for item in mission.rubric:
            item_key = item.get("key")
            if isinstance(item_key, str):
                tag = item.get("skill")
                rubric_items[(mission.id, item_key)] = tag if isinstance(tag, str) else None

    # One reviewed attempt per mission: the best passed one, or the highest-average fallback
    # while nothing has passed. Its item scores (not a per-item maximum across attempts) are the
    # ones the dashboard and promotion use.
    chosen: dict[int, _AttemptScore] = {}
    for mission in missions:
        candidates = [attempt for attempt in scored if attempt.attempt.mission_id == mission.id]
        passed_candidates = [attempt for attempt in candidates if attempt.passed]
        pool = passed_candidates or candidates
        if pool:
            chosen[mission.id] = max(
                pool,
                key=lambda attempt: (
                    attempt.average,
                    attempt.attempt.submitted_at or attempt.attempt.created_at,
                    attempt.attempt.id,
                ),
            )

    promotion_scores = [
        chosen[mission_id].scores[item_key]
        for (mission_id, item_key) in rubric_items
        if mission_id in chosen and item_key in chosen[mission_id].scores
    ]
    promotion_average = _mean(promotion_scores)
    lowest_item_score = min(promotion_scores) if promotion_scores else None
    passed_missions = len(passed_mission_ids.intersection(m.id for m in missions))
    all_missions_passed = passed_missions == len(missions)
    all_rubric_items_scored = len(promotion_scores) == len(rubric_items)
    eligible = (
        all_missions_passed
        and all_rubric_items_scored
        and promotion_average is not None
        and promotion_average >= 3.5
        and lowest_item_score is not None
        and lowest_item_score >= 2
    )

    mission_by_key = {mission.key: mission for mission in missions}
    mission_outputs: list[DashboardMissionOut] = []
    for mission in missions:
        chosen_attempt = chosen.get(mission.id)
        item_scores = [
            chosen_attempt.scores[item_key]
            for (mission_id, item_key) in rubric_items
            if mission_id == mission.id
            and chosen_attempt is not None
            and item_key in chosen_attempt.scores
        ]
        latest_attempt = latest_attempts.get(mission.id)
        passed = mission.id in passed_mission_ids
        package = packages.load_mission(mission.key)
        locked = any(
            mission_by_key[earlier].id not in passed_mission_ids
            for earlier in package.data.get("starts_from", [])
            if earlier in mission_by_key
        )
        mission_outputs.append(
            DashboardMissionOut(
                key=mission.key,
                title=mission.title,
                expected_minutes=mission.expected_minutes,
                status=(
                    AttemptStatus.passed.value
                    if passed
                    else AttemptStatus.changes_requested.value
                    if latest_attempt is not None and latest_attempt.status == AttemptStatus.passed
                    else latest_attempt.status.value
                    if latest_attempt is not None
                    else "not_started"
                ),
                best_score=_mean(item_scores),
                locked=locked,
                review_attempt_id=chosen_attempt.attempt.id if chosen_attempt is not None else None,
            )
        )

    skill_outputs: list[DashboardSkillOut] = []
    for skill in skills:
        skill_item_scores = [
            chosen[mission_id].scores[item_key]
            for (mission_id, item_key), tag in rubric_items.items()
            if mission_id in chosen
            and item_key in chosen[mission_id].scores
            and tag is not None
            and skill.rubric_skill is not None
            and tag.casefold() == skill.rubric_skill.casefold()
        ]
        skill_outputs.append(
            DashboardSkillOut(
                name=skill.name,
                rubric_skill=skill.rubric_skill,
                level=_rounded_mean(skill_item_scores),
            )
        )

    return DashboardOut(
        missions=mission_outputs,
        skills=skill_outputs,
        current_level=enrollment.level,
        promotion_progress=DashboardPromotionOut(
            passed_missions=passed_missions,
            total_missions=len(missions),
            average_score=promotion_average,
            average_required=3.5,
            rubric_items_scored=len(promotion_scores),
            rubric_items_total=len(rubric_items),
            lowest_item_score=lowest_item_score,
            item_score_floor=2,
            eligible=eligible,
        ),
    )


@router.get("/{course_id}/promotion", response_model=PromotionOut)
def get_promotion(course_id: int, user: Student, db: DbSession) -> PromotionOut:
    """My promotion status and the skill-evidence table (screen 6)."""
    enrollment = _enrollment(db, course_id, user.id)
    if enrollment is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Promotion not found.")
    state = scoring.collect(db, enrollment)
    skills = scoring.confirmed_skills(db, course_id)
    mission_keys = {mission.id: mission.key for mission in state.missions}
    skill_outputs: list[PromotionSkillOut] = []
    for skill in skills:
        evidence: list[PromotionSkillEvidence] = []
        if skill.rubric_skill is not None:
            tagged = skill.rubric_skill.casefold()
            for (mission_id, item_key), tag in state.rubric_items.items():
                chosen = state.chosen.get(mission_id)
                if tag is None or chosen is None or tag.casefold() != tagged:
                    continue
                score = chosen.review.scores.get(item_key) or {}
                if item_key not in chosen.scores:
                    continue
                evidence.append(
                    PromotionSkillEvidence(
                        mission_key=mission_keys.get(mission_id, ""),
                        item=item_key,
                        score=chosen.scores[item_key],
                        quote=score.get("evidence"),
                        comment=score.get("comment") or "",
                    )
                )
        skill_outputs.append(
            PromotionSkillOut(
                name=skill.name,
                rubric_skill=skill.rubric_skill,
                level=scoring.rounded_mean(state.scores_tagged_with(skill.rubric_skill)),
                evidence=evidence,
            )
        )
    return PromotionOut(
        current_level=enrollment.level,
        next_level=Level.software_engineer if state.eligible else None,
        eligible=state.eligible,
        passed_missions=state.passed_missions,
        total_missions=len(state.missions),
        average_score=state.promotion_average,
        average_required=scoring.AVERAGE_REQUIRED,
        rubric_items_scored=len(state.promotion_scores),
        rubric_items_total=len(state.rubric_items),
        lowest_item_score=state.lowest_item_score,
        item_score_floor=scoring.ITEM_SCORE_FLOOR,
        skills=skill_outputs,
    )


@router.get("/{course_id}/attempts", response_model=list[InstructorAttemptOut])
def list_course_attempts(
    course_id: int,
    user: Instructor,
    db: DbSession,
    only: Annotated[str | None, Query(alias="status")] = None,
    needs_human_review: bool | None = None,
    flagged: bool | None = None,
) -> list[InstructorAttemptOut]:
    """Every attempt of the course, newest first, filterable by status, needs_human_review, flagged."""
    course = owned_course(db, course_id, user)
    rows = db.execute(
        select(Attempt, Enrollment, User, Mission)
        .join(Enrollment, Enrollment.id == Attempt.enrollment_id)
        .join(User, User.id == Enrollment.student_id)
        .join(Mission, Mission.id == Attempt.mission_id)
        .where(Enrollment.course_id == course.id)
        .order_by(Attempt.submitted_at.desc(), Attempt.created_at.desc(), Attempt.id.desc())
    ).all()
    reviews = {
        review.attempt_id: review
        for review in db.scalars(
            select(Review).where(Review.attempt_id.in_([attempt.id for attempt, *_ in rows]))
        )
    }
    flagged_attempts = {
        attempt_id
        for attempt_id in db.scalars(
            select(Review.attempt_id)
            .join(Flag, Flag.review_id == Review.id)
            .where(Flag.status == FlagStatus.open)
        )
    }
    out: list[InstructorAttemptOut] = []
    for attempt, _enrollment, student, mission in rows:
        if only is not None and attempt.status.value != only:
            continue
        waiting = attempt.status == AttemptStatus.needs_human_review
        if needs_human_review is not None and waiting != needs_human_review:
            continue
        if flagged is not None and (attempt.id in flagged_attempts) != flagged:
            continue
        review = reviews.get(attempt.id)
        out.append(
            InstructorAttemptOut(
                id=attempt.id,
                student_name=student.display_name,
                student_email=student.email,
                mission_key=mission.key,
                status=attempt.status,
                submitted_at=attempt.submitted_at,
                review_average=review.average if review is not None else None,
                needs_human_review=attempt.status == AttemptStatus.needs_human_review,
                flagged=attempt.id in flagged_attempts,
            )
        )
    return out


@router.get("/{course_id}", response_model=CourseOut)
def get_course(course_id: int, user: CurrentUser, db: DbSession) -> CourseOut:
    course, enrollment = readable_course(db, course_id, user)
    return _course_out(db, course, user, enrollment)
