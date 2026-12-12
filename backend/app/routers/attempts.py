"""Attempts: a student's work on a mission. Start one, read and save its files, run its tests,
submit the pull request or hold the M3 design review (COU-29).

The shapes are in docs/spec.md (Attempt request and response shapes).

Access: only the attempt's student may open its files, run its tests, submit or review it; the
course's instructor may also read the attempt. Anyone else gets 404, as for courses, so attempt
ids cannot be probed. A student only ever reads the mission codebase: never the reference fixes,
the hidden tests or the fix markers, which stay in missions/ on the server.
"""

import logging
import threading
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import design_review, grading
from app import missions as packages
from app.access import readable_course
from app.agents import AgentRateLimited, AgentUnavailable, check_chat_rate
from app.agents import chat as agent_chat
from app.ai import Model, ModelUnavailable
from app.deps import CurrentUser, DbSession, Student
from app.models import Attempt, AttemptStatus, Course, Enrollment, Mission, Review, Role, User
from app.review_view import review_view
from app.runner import RunnerClient, RunnerUnavailable, get_runner
from app.schemas import (
    AttemptFileOut,
    AttemptOut,
    AttemptRunsOut,
    ChatIn,
    ChatOut,
    ConversationTurnOut,
    DesignReviewIn,
    DesignReviewOut,
    FileIn,
    FileOut,
    ReviewOut,
    RunOut,
    SubmitIn,
)

log = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["attempts"])

VISIBLE_RUN_SECONDS = 30
MAX_OUTPUT_CHARACTERS = 20_000


# ---------- Finding an attempt and what it may show ----------


def _find_attempt(
    db: Session, attempt_id: int, user: User, *, instructor_may_read: bool = False
) -> tuple[Attempt, Enrollment, Mission]:
    """The attempt, its enrollment and its mission row, if `user` may see it; else 404."""
    row = db.execute(
        select(Attempt, Enrollment, Mission)
        .join(Enrollment, Enrollment.id == Attempt.enrollment_id)
        .join(Mission, Mission.id == Attempt.mission_id)
        .where(Attempt.id == attempt_id)
    ).first()
    if row is not None:
        attempt, enrollment, mission = row
        if user.role == Role.student and enrollment.student_id == user.id:
            return attempt, enrollment, mission
        if instructor_may_read and user.role == Role.instructor:
            course = db.get(Course, enrollment.course_id)
            if course is not None and course.instructor_id == user.id:
                return attempt, enrollment, mission
    raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found.")


def _shown_paths(package: packages.Mission, workspace: dict[str, str]) -> list[str]:
    """The files a student can open: all of the workspace, or only those the mission lists (M3)."""
    readable = package.readable_files
    paths = workspace if readable is None else [p for p in readable if p in workspace]
    return sorted(paths)


def _valid_path(path: str) -> str:
    try:
        return packages.safe_relative_path(path).as_posix()
    except packages.MissionError as error:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This is not a valid file path.") from error


def _require_in_progress(attempt: Attempt) -> None:
    if attempt.status != AttemptStatus.in_progress:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "This attempt has been submitted, so it cannot change. Start the mission again to keep working.",
        )


def _runs(attempt: Attempt) -> AttemptRunsOut:
    return AttemptRunsOut.model_validate(attempt.test_results or {})


def _reviews(db: Session, attempt: Attempt, package: packages.Mission) -> list[ReviewOut]:
    reviews = db.scalars(
        select(Review)
        .where(Review.attempt_id == attempt.id)
        .order_by(Review.created_at.desc(), Review.id.desc())
    )
    return [review_view(db, review, package) for review in reviews]


def _attempt_out(db: Session, attempt: Attempt, enrollment: Enrollment, mission: Mission) -> AttemptOut:
    package = packages.load_mission(mission.key)
    workspace = packages.workspace_files(package, attempt.files)
    editable = set(package.editable_files)
    design = _is_design_review(package)
    return AttemptOut(
        id=attempt.id,
        course_id=enrollment.course_id,
        mission_key=mission.key,
        status=attempt.status,
        brief=package.brief(),
        files=[
            AttemptFileOut(path=path, editable=path in editable, changed=path in attempt.files)
            for path in _shown_paths(package, workspace)
        ],
        test_results=_runs(attempt),
        pr_title=attempt.pr_title or None,
        pr_description=attempt.pr_description or None,
        reviews=_reviews(db, attempt, package),
        created_at=attempt.created_at,
        submitted_at=attempt.submitted_at,
        conversation=[
            ConversationTurnOut(role=turn["role"], content=str(turn.get("content", "")))
            for turn in design_review.turns(attempt)
            if turn.get("role") in ("student", "rosa")
        ]
        if design
        else [],
        follow_ups_left=(
            max(0, design_review.follow_up_limit(package) - design_review.asked(attempt)) if design else None
        ),
    )


# ---------- Start a mission ----------


@router.post(
    "/courses/{course_id}/missions/{key}/attempts",
    response_model=AttemptOut,
    status_code=status.HTTP_201_CREATED,
    responses={200: {"description": "My attempt in progress, returned again"}},
)
def start_attempt(course_id: int, key: str, user: Student, db: DbSession, response: Response) -> AttemptOut:
    """My attempt in progress at this mission, or a new one with the files of my latest attempt."""
    _, found = readable_course(db, course_id, user)
    if found is None:  # cannot happen: for a student, readable_course returns the enrollment
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found.")
    # Locks my enrollment until the commit, so two clicks on Start make one attempt (MySQL).
    enrollment = db.scalars(select(Enrollment).where(Enrollment.id == found.id).with_for_update()).one()
    mission = db.scalar(select(Mission).where(Mission.key == key.upper()))
    if mission is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Mission not found.")
    package = packages.load_mission(mission.key)

    mine = select(Attempt).where(Attempt.enrollment_id == enrollment.id, Attempt.mission_id == mission.id)
    latest = db.scalar(mine.order_by(Attempt.created_at.desc(), Attempt.id.desc()))
    if latest is not None and latest.status == AttemptStatus.in_progress:
        db.commit()
        response.status_code = status.HTTP_200_OK
        return _attempt_out(db, latest, enrollment, mission)

    # A mission that starts from another one's fix opens once that one is passed (M3 after M2).
    for earlier in package.starts_from:
        passed = db.scalar(
            select(Attempt.id)
            .join(Mission, Mission.id == Attempt.mission_id)
            .where(
                Attempt.enrollment_id == enrollment.id,
                Mission.key == earlier,
                Attempt.status == AttemptStatus.passed,
            )
            .limit(1)
        )
        if passed is None:
            db.rollback()
            raise HTTPException(status.HTTP_409_CONFLICT, f"{mission.key} opens after you pass {earlier}.")

    # A resubmit after "changes requested" keeps my work: the files and, for a pull request, its
    # title and description to start from. M3's hold the graded conversation, so M3 starts empty.
    # Rosa reads only the text sent with the next submit.
    earlier_pr = latest if latest is not None and not _is_design_review(package) else None
    attempt = Attempt(
        enrollment_id=enrollment.id,
        mission_id=mission.id,
        files=dict(latest.files) if latest else {},
        pr_title=earlier_pr.pr_title if earlier_pr else "",
        pr_description=earlier_pr.pr_description if earlier_pr else "",
    )
    db.add(attempt)
    db.commit()
    return _attempt_out(db, attempt, enrollment, mission)


# ---------- Read an attempt and its files ----------


@router.get("/attempts/{attempt_id}", response_model=AttemptOut)
def get_attempt(attempt_id: int, user: CurrentUser, db: DbSession) -> AttemptOut:
    attempt, enrollment, mission = _find_attempt(db, attempt_id, user, instructor_may_read=True)
    return _attempt_out(db, attempt, enrollment, mission)


@router.get("/attempts/{attempt_id}/files", response_model=FileOut)
def read_file(
    attempt_id: int,
    user: CurrentUser,
    db: DbSession,
    path: Annotated[str, Query(min_length=1, max_length=300)],
) -> FileOut:
    """One file of the mission codebase: my version if I saved one."""
    attempt, _, mission = _find_attempt(db, attempt_id, user)
    rel = _valid_path(path)
    package = packages.load_mission(mission.key)
    workspace = packages.workspace_files(package, attempt.files)
    if rel not in _shown_paths(package, workspace):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This mission has no such file.")
    return FileOut(
        path=rel, content=workspace[rel], editable=rel in package.editable_files, changed=rel in attempt.files
    )


@router.put("/attempts/{attempt_id}/files", response_model=FileOut)
def save_file(attempt_id: int, body: FileIn, user: CurrentUser, db: DbSession) -> FileOut:
    """Saves my version of an editable file. Saving the starting content again undoes my change."""
    attempt, _, mission = _find_attempt(db, attempt_id, user)
    _require_in_progress(attempt)
    rel = _valid_path(body.path)
    package = packages.load_mission(mission.key)
    if rel not in package.editable_files:
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"{rel} cannot be changed in {mission.key}.")
    files = dict(attempt.files)  # a new dict, so SQLAlchemy sees the change
    if body.content == packages.starting_files(package).get(rel):
        files.pop(rel, None)
    else:
        files[rel] = body.content
    attempt.files = files
    db.commit()
    return FileOut(path=rel, content=body.content, editable=True, changed=rel in files)


# ---------- Run the visible tests ----------

# One run at a time per attempt, and at most a few requests waiting for the runner at once, so
# a class pressing Run tests together cannot use up the server's request threads. The backend
# runs as one process (backend/Dockerfile), so a lock in memory is enough.
_running: set[int] = set()
_running_lock = threading.Lock()
_waiting_runs = threading.BoundedSemaphore(8)


@router.post("/attempts/{attempt_id}/run-tests", response_model=RunOut)
def run_tests(
    attempt_id: int,
    user: CurrentUser,
    db: DbSession,
    runner: Annotated[RunnerClient, Depends(get_runner)],
) -> RunOut:
    """Runs the mission's visible tests on my workspace in the runner and saves the run."""
    attempt, _, mission = _find_attempt(db, attempt_id, user)
    _require_in_progress(attempt)
    package = packages.load_mission(mission.key)
    if not package.visible_tests:
        raise HTTPException(status.HTTP_409_CONFLICT, f"{mission.key} has no tests to run.")
    job = {
        "kind": "visible",
        "files": packages.workspace_files(package, attempt.files),
        "tests": package.visible_tests,
        "hidden_tests": {},
        "timeout_seconds": VISIBLE_RUN_SECONDS,
    }
    # Gives the database connection back while the runner works, which can take a minute.
    db.commit()

    with _running_lock:
        if attempt.id in _running:
            raise HTTPException(
                status.HTTP_409_CONFLICT, "Your tests are already running. Wait for that run."
            )
        _running.add(attempt.id)
    try:
        if not _waiting_runs.acquire(blocking=False):
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE, "The test runner is busy. Try again in a minute."
            )
        try:
            raw = runner.run(job)
        finally:
            _waiting_runs.release()
    except RunnerUnavailable as error:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(error)) from error
    finally:
        with _running_lock:
            _running.discard(attempt.id)

    try:
        run = RunOut.model_validate(raw)
    except ValidationError as error:
        log.warning("Runner result for attempt %s does not match the shape: %s", attempt.id, error)
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "The test runner sent a result we could not read."
        ) from error
    if run.output is not None:
        run.output = run.output[:MAX_OUTPUT_CHARACTERS]

    db.refresh(attempt)  # files or status may have changed while the tests ran
    attempt.test_results = {**(attempt.test_results or {}), "visible": run.model_dump(mode="json")}
    db.commit()
    return run


# ---------- Submitting a pull request, and the M3 design review (COU-29) ----------

ROSA_BUSY = "Rosa is busy; your pull request is saved and will be reviewed when you retry."
ROSA_BUSY_DESIGN = "Rosa is busy. Your message was not sent; send it again in a minute."
ROSA_BUSY_FINISH = "Rosa is busy; your design review is saved and will be reviewed when you retry."
DESIGN_REVIEW_TITLE = "Design review"


def _is_design_review(package: packages.Mission) -> bool:
    return str(package.data.get("kind")) == "design_review"


def _review_count(db: Session, attempt: Attempt) -> int:
    return len(db.scalars(select(Review).where(Review.attempt_id == attempt.id)).all())


def _can_submit(db: Session, attempt: Attempt) -> bool:
    """An `in_progress` attempt, or a `submitted` one whose review never happened (the retry)."""
    if attempt.status == AttemptStatus.in_progress:
        return True
    return attempt.status == AttemptStatus.submitted and _review_count(db, attempt) == 0


@router.post("/attempts/{attempt_id}/submit", response_model=AttemptOut)
def submit_attempt(
    attempt_id: int,
    body: SubmitIn,
    user: Student,
    db: DbSession,
    model: Model,
    runner: Annotated[RunnerClient, Depends(get_runner)],
) -> AttemptOut:
    """Save the pull request, run the scored tests, then ask Rosa for the review."""
    attempt, enrollment, mission = _find_attempt(db, attempt_id, user)
    package = packages.load_mission(mission.key)
    if _is_design_review(package):
        raise HTTPException(status.HTTP_409_CONFLICT, f"{mission.key} uses the design review.")
    if not _can_submit(db, attempt):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "This attempt was already submitted. Start the mission again to keep working.",
        )
    attempt.pr_title = body.pr_title
    attempt.pr_description = body.pr_description
    attempt.status = AttemptStatus.submitted
    attempt.submitted_at = datetime.now(UTC)
    db.commit()

    try:
        grading.run_scored_tests(attempt, package, runner)
    except RunnerUnavailable as error:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(error)) from error
    db.commit()

    try:
        grading.grade(db, model, attempt, mission, enrollment.course_id, body.pr_title, body.pr_description)
    except ModelUnavailable as error:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, ROSA_BUSY) from error
    return _attempt_out(db, attempt, enrollment, mission)


@router.post("/attempts/{attempt_id}/design-review", response_model=DesignReviewOut)
def design_review_turn(
    attempt_id: int, body: DesignReviewIn, user: Student, db: DbSession, model: Model
) -> DesignReviewOut:
    """Add the student's message, then Rosa's next question (at most three)."""
    attempt, _, mission = _find_attempt(db, attempt_id, user)
    package = packages.load_mission(mission.key)
    if not _is_design_review(package):
        raise HTTPException(status.HTTP_409_CONFLICT, f"{mission.key} has no design review.")
    _require_in_progress(attempt)
    conversation = list(attempt.conversation or [])
    conversation.append({"role": "student", "content": body.message})
    attempt.conversation = conversation
    db.commit()

    try:
        question = design_review.next_question(model, package, attempt)
    except (ModelUnavailable, ValueError) as error:
        # Take the message back out, so sending it again does not add it twice. The browser keeps
        # the text. ValueError is an answer that was not the JSON asked for.
        attempt.conversation = conversation[:-1]
        db.commit()
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, ROSA_BUSY_DESIGN) from error
    if question is not None:
        conversation = list(attempt.conversation or [])
        conversation.append({"role": "rosa", "content": question})
        attempt.conversation = conversation
        db.commit()
    left = design_review.follow_up_limit(package) - design_review.asked(attempt)
    return DesignReviewOut(question=question, done=question is None, follow_ups_left=max(0, left))


@router.post("/attempts/{attempt_id}/design-review/finish", response_model=AttemptOut)
def finish_design_review(
    attempt_id: int, user: Student, db: DbSession, model: Model
) -> AttemptOut:
    """End the conversation and review what the student wrote."""
    attempt, enrollment, mission = _find_attempt(db, attempt_id, user)
    package = packages.load_mission(mission.key)
    if not _is_design_review(package):
        raise HTTPException(status.HTTP_409_CONFLICT, f"{mission.key} has no design review.")
    # In progress, or finished already while Rosa was busy (the retry).
    if not _can_submit(db, attempt):
        _require_in_progress(attempt)
    if not any(turn.get("role") == "student" for turn in attempt.conversation or []):
        raise HTTPException(status.HTTP_409_CONFLICT, "Write your proposal before finishing.")
    attempt.pr_title = DESIGN_REVIEW_TITLE
    attempt.pr_description = design_review.conversation_text(attempt)
    attempt.status = AttemptStatus.submitted
    attempt.submitted_at = attempt.submitted_at or datetime.now(UTC)
    db.commit()
    try:
        grading.grade(
            db, model, attempt, mission, enrollment.course_id, attempt.pr_title, attempt.pr_description
        )
    except ModelUnavailable as error:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, ROSA_BUSY_FINISH) from error
    return _attempt_out(db, attempt, enrollment, mission)
# ---------- Chat with Maya or Dev ----------


@router.post("/attempts/{attempt_id}/chat", response_model=ChatOut)
def chat_with_agent(
    attempt_id: int, body: ChatIn, user: CurrentUser, db: DbSession, model: Model
) -> ChatOut:
    """Ask Maya (mentor) or Dev (teammate); the read-only tool loop is in app/agents.py."""
    attempt, enrollment, mission = _find_attempt(db, attempt_id, user)
    try:
        check_chat_rate(user.id)
    except AgentRateLimited as error:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, str(error)) from error
    try:
        return agent_chat(db, model, attempt, mission, enrollment.course_id, body)
    except (AgentUnavailable, ModelUnavailable) as error:
        persona = "Maya" if body.agent == "maya" else "Dev"
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            f"{persona} is in a meeting, try again in a minute.",
        ) from error
