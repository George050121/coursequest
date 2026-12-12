"""Request and response bodies. Responses never include password hashes."""

import enum
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models import AttemptStatus, FlagStatus, Level, MissionKind, Role, SkillStatus


class SignupIn(BaseModel):
    email: EmailStr
    display_name: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=8, max_length=128)
    role: Role = Role.student
    # Required when role is instructor (see INSTRUCTOR_INVITE_CODE).
    invite_code: str | None = None


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(max_length=128)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    display_name: str
    role: Role


class CourseCreateIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)


class JoinIn(BaseModel):
    join_code: str = Field(min_length=4, max_length=16)


class CourseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    instructor_name: str
    created_at: datetime
    # Only the course's instructor sees the join code.
    join_code: str | None = None
    # Only a student sees their own level in the course.
    level: Level | None = None


class MaterialOut(BaseModel):
    id: int
    filename: str
    content_type: str
    characters: int
    chunks: int
    uploaded_at: datetime


class SkillSource(BaseModel):
    """The passage the skill was found in: the citation shown to the instructor."""

    chunk_id: int
    material_id: int
    filename: str
    locator: str | None
    excerpt: str


class SkillOut(BaseModel):
    id: int
    name: str
    description: str
    status: SkillStatus
    rubric_skill: str | None
    source: SkillSource | None


class SkillCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=1000)
    rubric_skill: str | None = None


class SkillPatchIn(BaseModel):
    """Only the fields sent are changed. `rubric_skill: null` removes the tag."""

    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    status: SkillStatus | None = None
    rubric_skill: str | None = None


class SuggestOut(BaseModel):
    skills: list[SkillOut]
    # Suggestions removed by the checks (a citation to a chunk we did not send, a duplicate).
    dropped: int
    chunks_read: int


class MissionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    key: str
    ticket: str
    title: str
    kind: MissionKind
    expected_minutes: int
    rubric: list[dict]


DashboardMissionStatus = Literal[
    "not_started",
    "in_progress",
    "submitted",
    "passed",
    "changes_requested",
    "needs_human_review",
]


class DashboardMissionOut(BaseModel):
    key: str
    title: str
    expected_minutes: int
    status: DashboardMissionStatus
    best_score: float | None
    # True until the earlier mission(s) this one starts from have passed (M3 waits for M2).
    locked: bool = False
    # The attempt best_score comes from, so the dashboard can link to its review; None before one.
    review_attempt_id: int | None = None


class DashboardSkillOut(BaseModel):
    name: str
    rubric_skill: str | None
    level: int | None


class DashboardPromotionOut(BaseModel):
    passed_missions: int
    total_missions: int
    average_score: float | None
    average_required: float
    rubric_items_scored: int
    rubric_items_total: int
    lowest_item_score: int | None
    item_score_floor: int
    eligible: bool


class DashboardOut(BaseModel):
    missions: list[DashboardMissionOut]
    skills: list[DashboardSkillOut]
    current_level: Level
    promotion_progress: DashboardPromotionOut


# ---------- Attempts (docs/spec.md, Attempt request and response shapes) ----------


class RunStatus(enum.StrEnum):
    passed = "passed"
    failed = "failed"
    error = "error"  # nothing ran, for example a syntax error
    timeout = "timeout"


class RunOutcome(enum.StrEnum):
    passed = "passed"
    failed = "failed"
    error = "error"
    skipped = "skipped"


class RunCaseOut(BaseModel):
    name: str = Field(max_length=500)
    outcome: RunOutcome


class RunOut(BaseModel):
    """One test run, as the runner reports it. Also checks what the runner sends back."""

    status: RunStatus
    duration_ms: int = Field(ge=0)
    ran_at: datetime
    tests: list[RunCaseOut] = Field(max_length=1000)
    # The pytest output, at most 20,000 characters. A hidden run has none.
    output: str | None = None


class AttemptRunsOut(BaseModel):
    visible: RunOut | None = None  # the student's last Run tests
    hidden: RunOut | None = None  # on submit (M1, M2)
    starting_code: RunOut | None = None  # the student's tests on the starting code, on submit


class AttemptFileOut(BaseModel):
    path: str
    editable: bool
    changed: bool  # the student saved their own version


class ReviewItemOut(BaseModel):
    key: str
    score: int  # after the instructor's overrides
    evidence: str | None = None  # the quote, absent for items scored by code (hidden_tests)
    comment: str = ""
    override: "OverrideSummaryOut | None" = None  # the latest change to this score


class OverrideSummaryOut(BaseModel):
    """The instructor's change to one score, with the reason the student must see."""

    old_score: int
    reason: str
    created_at: datetime


class RevisitOut(BaseModel):
    """A course passage the review says to read again, with where to find it."""

    chunk_id: int
    why: str
    filename: str
    locator: str | None
    excerpt: str


class FlagSummaryOut(BaseModel):
    """The student's latest flag on the review, so a reload still shows it. `id` lets the
    instructor resolve it (PATCH /api/flags/{id})."""

    id: int
    reason: str
    status: FlagStatus
    created_at: datetime


class ReviewOut(BaseModel):
    id: int
    model: str  # the model that scored it, or "instructor"
    items: list[ReviewItemOut]
    average: float
    passed: bool
    created_at: datetime
    revisit: list[RevisitOut] = Field(default_factory=list)
    flag: FlagSummaryOut | None = None


class ConversationTurnOut(BaseModel):
    """One turn of the M3 design review: the student's message or Rosa's question."""

    role: Literal["student", "rosa"]
    content: str


class AttemptOut(BaseModel):
    id: int
    course_id: int
    mission_key: str
    status: AttemptStatus
    brief: str  # the ticket and handoff, Markdown
    files: list[AttemptFileOut]  # every file the student can open, sorted by path
    test_results: AttemptRunsOut
    pr_title: str | None
    pr_description: str | None
    reviews: list[ReviewOut]  # newest first
    created_at: datetime
    submitted_at: datetime | None
    # The M3 design review so far, so a reload shows it; empty for M1 and M2.
    conversation: list[ConversationTurnOut] = Field(default_factory=list)
    # How many more follow-up questions Rosa can ask (M3), or None for a mission without them.
    follow_ups_left: int | None = None


MAX_FILE_BYTES = 100 * 1024


class FileIn(BaseModel):
    path: str = Field(min_length=1, max_length=300)
    content: str

    @field_validator("content")
    @classmethod
    def at_most_100_kb(cls, content: str) -> str:
        if len(content.encode("utf-8")) > MAX_FILE_BYTES:
            raise ValueError("A file can be at most 100 KB.")
        return content


class FileOut(BaseModel):
    path: str
    content: str
    editable: bool
    changed: bool


# ---------- Submitting, the design review and the instructor (COU-29) ----------


class SubmitIn(BaseModel):
    pr_title: str = Field(min_length=1, max_length=120)
    pr_description: str = Field(default="", max_length=10_000)


class DesignReviewIn(BaseModel):
    message: str = Field(min_length=1, max_length=2_000)


class DesignReviewOut(BaseModel):
    """Rosa's next question, or `done` once the follow-ups are used up."""

    question: str | None
    done: bool
    follow_ups_left: int


class PromotionSkillEvidence(BaseModel):
    mission_key: str
    item: str
    score: int
    quote: str | None
    comment: str


class PromotionSkillOut(BaseModel):
    name: str
    rubric_skill: str | None
    level: int | None
    evidence: list[PromotionSkillEvidence]


class PromotionOut(BaseModel):
    """My promotion status and the skill-evidence table (screen 6)."""

    current_level: Level
    next_level: Level | None
    eligible: bool
    passed_missions: int
    total_missions: int
    average_score: float | None
    average_required: float
    rubric_items_scored: int
    rubric_items_total: int
    lowest_item_score: int | None
    item_score_floor: int
    skills: list[PromotionSkillOut]


class InstructorAttemptOut(BaseModel):
    """One row of the instructor's attempt list (screen 8)."""

    id: int
    student_name: str
    student_email: str
    mission_key: str
    status: AttemptStatus
    submitted_at: datetime | None
    review_average: float | None
    needs_human_review: bool
    flagged: bool


class OverrideIn(BaseModel):
    item: str = Field(min_length=1, max_length=64)
    score: int = Field(ge=1, le=5)
    reason: str = Field(min_length=1, max_length=400)


class FlagIn(BaseModel):
    reason: str = Field(min_length=1, max_length=400)


class FlagOut(BaseModel):
    id: int
    review_id: int
    reason: str
    status: FlagStatus
    created_at: datetime


class FlagPatchIn(BaseModel):
    status: Literal["open", "resolved"]


class InstructorReviewItemIn(BaseModel):
    key: str
    score: int = Field(ge=1, le=5)
    comment: str = Field(default="", max_length=400)


class InstructorReviewIn(BaseModel):
    items: list[InstructorReviewItemIn] = Field(min_length=1, max_length=12)
# ---------- Chat with Maya or Dev (COU-28) ----------


class ChatTurnIn(BaseModel):
    """One earlier turn the browser sends back, so a follow-up keeps its context."""

    role: Literal["student", "agent"]
    content: str = Field(min_length=1, max_length=2000)


class ChatIn(BaseModel):
    agent: Literal["maya", "dev"] = "maya"
    message: str = Field(min_length=1, max_length=2000)
    history: list[ChatTurnIn] = Field(default_factory=list, max_length=8)


class ChatSourceOut(BaseModel):
    """A course-material chunk the reply cited, with enough to show where it came from."""

    chunk_id: int
    filename: str
    locator: str | None
    excerpt: str


class ChatOut(BaseModel):
    reply: str
    sources: list[ChatSourceOut] = Field(default_factory=list)
    # True when the guard replaced the model's answer with the standard hint, so the screen can say
    # so. Set only after the guard has decided; the hint itself is unchanged.
    replaced: bool = False
