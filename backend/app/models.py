"""Database tables. See docs/proposal.md (Architecture, Data) for what each one is for.

The same models run on MySQL (docker compose, production) and SQLite (unit tests).
"""

import enum
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import (
    JSON,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    TypeDecorator,
    UniqueConstraint,
)
from sqlalchemy.dialects.mysql import DATETIME as MYSQL_DATETIME
from sqlalchemy.dialects.mysql import LONGTEXT
from sqlalchemy.ext.mutable import MutableDict, MutableList
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base

# Course materials can be longer than MySQL's TEXT limit (64 KB).
LongText = Text().with_variant(LONGTEXT(), "mysql")

# JSON columns that code changes in place, such as `attempt.files[path] = text` or
# `attempt.conversation.append(turn)`. With plain JSON, SQLAlchemy only notices when a whole new
# value is assigned, so commit() silently skipped in-place changes. Only the top level is tracked:
# to change a value inside a nested dict (`review.scores[item]["score"]`), assign a new dict to
# the key: `review.scores[item] = {**review.scores[item], "score": 4}`.
JSONDict = MutableDict.as_mutable(JSON)
JSONList = MutableList.as_mutable(JSON)


def utcnow() -> datetime:
    return datetime.now(UTC)


class UTCDateTime(TypeDecorator[datetime]):
    """Stores UTC and always reads back a timezone-aware UTC datetime.

    MySQL DATETIME keeps no timezone, so without this a value read back is naive and the API
    would send "03:41:04" instead of "03:41:04Z". On MySQL it is DATETIME(6): plain DATETIME
    rounds to the whole second, so two rows written in the same second would tie on `created_at`.
    """

    impl = DateTime
    cache_ok = True

    def load_dialect_impl(self, dialect: Any) -> Any:
        if dialect.name == "mysql":
            return dialect.type_descriptor(MYSQL_DATETIME(fsp=6))
        return dialect.type_descriptor(DateTime())

    def process_bind_param(self, value: datetime | None, dialect: Any) -> datetime | None:
        if value is not None and value.tzinfo is not None:
            value = value.astimezone(UTC).replace(tzinfo=None)
        return value

    def process_result_value(self, value: datetime | None, dialect: Any) -> datetime | None:
        return value.replace(tzinfo=UTC) if value is not None else None


def str_enum(cls: type[enum.Enum]) -> Enum:
    # Stored as VARCHAR with the enum's values, so adding a value needs no ALTER TYPE.
    return Enum(cls, native_enum=False, length=32, values_callable=lambda e: [m.value for m in e])


class Role(enum.StrEnum):
    student = "student"
    instructor = "instructor"


class Level(enum.StrEnum):
    new_grad = "new_grad"
    software_engineer = "software_engineer"


class SkillStatus(enum.StrEnum):
    suggested = "suggested"  # proposed by the model, not yet checked
    confirmed = "confirmed"  # kept by the instructor
    rejected = "rejected"


class MissionKind(enum.StrEnum):
    feature = "feature"
    bug = "bug"
    design_review = "design_review"


class AttemptStatus(enum.StrEnum):
    in_progress = "in_progress"
    submitted = "submitted"
    passed = "passed"
    changes_requested = "changes_requested"
    needs_human_review = "needs_human_review"


class FlagStatus(enum.StrEnum):
    open = "open"
    resolved = "resolved"


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(100))
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[Role] = mapped_column(str_enum(Role))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Course(Base):
    __tablename__ = "courses"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    instructor_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    join_code: Mapped[str] = mapped_column(String(16), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    instructor: Mapped[User] = relationship()


class Enrollment(Base):
    """A student in a course, with their career level in that course."""

    __tablename__ = "enrollments"
    __table_args__ = (UniqueConstraint("course_id", "student_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    level: Mapped[Level] = mapped_column(str_enum(Level), default=Level.new_grad)
    joined_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Material(Base):
    """A course file the instructor uploaded, as extracted text."""

    __tablename__ = "materials"

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"), index=True)
    filename: Mapped[str] = mapped_column(String(255))
    content_type: Mapped[str] = mapped_column(String(100))
    text: Mapped[str] = mapped_column(LongText)
    uploaded_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class MaterialChunk(Base):
    """A passage of a material, with its embedding for retrieval (RAG)."""

    __tablename__ = "material_chunks"

    id: Mapped[int] = mapped_column(primary_key=True)
    material_id: Mapped[int] = mapped_column(ForeignKey("materials.id"), index=True)
    position: Mapped[int] = mapped_column(Integer)
    # Where in the file the chunk is, for citations: "p.3" (PDF page), "§2" (Markdown section).
    locator: Mapped[str | None] = mapped_column(String(32), nullable=True)
    text: Mapped[str] = mapped_column(Text)
    # A list of floats. The corpus per course is small, so similarity is computed in Python.
    embedding: Mapped[list[float] | None] = mapped_column(JSON, nullable=True)


class Skill(Base):
    __tablename__ = "skills"

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[SkillStatus] = mapped_column(str_enum(SkillStatus), default=SkillStatus.suggested)
    # Where the model found the skill (the citation shown to the instructor).
    source_chunk_id: Mapped[int | None] = mapped_column(
        ForeignKey("material_chunks.id"), nullable=True
    )
    rubric_skill: Mapped[str | None] = mapped_column(String(100), nullable=True)


class Mission(Base):
    """One of the ShelfShare missions (M1-M3). Shared by every course."""

    __tablename__ = "missions"

    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(16), unique=True)  # "M1"
    ticket: Mapped[str] = mapped_column(String(32))  # "SHELF-142"
    title: Mapped[str] = mapped_column(String(200))
    kind: Mapped[MissionKind] = mapped_column(str_enum(MissionKind))
    expected_minutes: Mapped[int] = mapped_column(Integer)
    position: Mapped[int] = mapped_column(Integer)
    # [{"key": "root_cause", "label": "Root cause explained"}, ...]
    rubric: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)


class Attempt(Base):
    """A student's work on one mission: their changed files, pull request or design conversation."""

    __tablename__ = "attempts"

    id: Mapped[int] = mapped_column(primary_key=True)
    enrollment_id: Mapped[int] = mapped_column(ForeignKey("enrollments.id"), index=True)
    mission_id: Mapped[int] = mapped_column(ForeignKey("missions.id"), index=True)
    status: Mapped[AttemptStatus] = mapped_column(
        str_enum(AttemptStatus), default=AttemptStatus.in_progress
    )
    files: Mapped[dict[str, str]] = mapped_column(JSONDict, default=dict)  # path -> new content
    pr_title: Mapped[str] = mapped_column(String(200), default="")
    pr_description: Mapped[str] = mapped_column(Text, default="")
    conversation: Mapped[list[dict[str, Any]]] = mapped_column(JSONList, default=list)  # M3 only
    test_results: Mapped[dict[str, Any] | None] = mapped_column(JSONDict, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    submitted_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)


class Review(Base):
    """The AI senior engineer's rubric scores for one submitted attempt."""

    __tablename__ = "reviews"

    id: Mapped[int] = mapped_column(primary_key=True)
    attempt_id: Mapped[int] = mapped_column(ForeignKey("attempts.id"), index=True)
    # {"root_cause": {"score": 5, "evidence": "...", "comment": "..."}, ...}
    scores: Mapped[dict[str, Any]] = mapped_column(JSONDict)
    average: Mapped[float] = mapped_column(Float)
    passed: Mapped[bool]  # computed by code from the scores, never by the model
    model: Mapped[str] = mapped_column(String(100))
    # [{"chunk_id": 4, "why": "..."}]: the course passages the review says to revisit.
    revisit: Mapped[list[dict[str, Any]] | None] = mapped_column(
        JSONList, nullable=True, default=list
    )
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Override(Base):
    """An instructor's change to one rubric score, with the logged reason."""

    __tablename__ = "overrides"

    id: Mapped[int] = mapped_column(primary_key=True)
    review_id: Mapped[int] = mapped_column(ForeignKey("reviews.id"), index=True)
    instructor_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    item: Mapped[str] = mapped_column(String(64))
    old_score: Mapped[int] = mapped_column(Integer)
    new_score: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Flag(Base):
    """A student asking the instructor to look at a review."""

    __tablename__ = "flags"

    id: Mapped[int] = mapped_column(primary_key=True)
    review_id: Mapped[int] = mapped_column(ForeignKey("reviews.id"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    reason: Mapped[str] = mapped_column(Text)
    status: Mapped[FlagStatus] = mapped_column(str_enum(FlagStatus), default=FlagStatus.open)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
