"""Course setup: materials (upload, chunk, embed) and the skills found in them.

Only the course's instructor uploads and edits. An enrolled student may read the confirmed
skills of their course. Everyone else gets 404.
"""

import time
from pathlib import PurePath

from fastapi import APIRouter, HTTPException, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.access import owned_course, readable_course
from app.ai import Model, ModelUnavailable
from app.deps import CurrentUser, DbSession, Instructor
from app.models import Material, MaterialChunk, Mission, Skill, SkillStatus
from app.rag import (
    MAX_FILE_BYTES,
    MAX_MATERIALS_PER_COURSE,
    MaterialError,
    build_chunks,
    content_type_for,
    extract_sections,
)
from app.rubric_skills import rubric_skill_tags
from app.schemas import MaterialOut, SkillCreateIn, SkillOut, SkillPatchIn, SkillSource, SuggestOut
from app.skill_extraction import extract_skills

router = APIRouter(prefix="/api/courses/{course_id}", tags=["course setup"])

MODEL_BUSY = "The AI is busy right now. Your files are saved; try again in a minute."
EXCERPT_CHARS = 240
# One upload's whole budget for the model: 50 chunks per request, each timed by what is left of
# this (app/ai.py), so a 400-chunk file answers 503 within nginx's 120 s instead of a 504.
UPLOAD_BUDGET_SECONDS = 90


def _material_out(material: Material, chunks: int) -> MaterialOut:
    return MaterialOut(
        id=material.id,
        filename=material.filename,
        content_type=material.content_type,
        characters=len(material.text),
        chunks=chunks,
        uploaded_at=material.uploaded_at,
    )


@router.post("/materials", response_model=MaterialOut, status_code=status.HTTP_201_CREATED)
def upload_material(
    course_id: int, file: UploadFile, user: Instructor, db: DbSession, model: Model
) -> MaterialOut:
    course = owned_course(db, course_id, user)
    count = db.scalar(select(func.count()).select_from(Material).where(Material.course_id == course.id))
    if (count or 0) >= MAX_MATERIALS_PER_COURSE:
        raise HTTPException(
            status.HTTP_409_CONFLICT, f"A course can have at most {MAX_MATERIALS_PER_COURSE} files."
        )

    filename = PurePath((file.filename or "").replace("\\", "/")).name[:255]
    data = file.file.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Files can be at most 5 MB.")
    try:
        content_type = content_type_for(filename)
        sections = extract_sections(filename, data)
        pieces = build_chunks(sections)
    except MaterialError as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(error)) from error

    try:
        vectors = model.embed(
            [text for _, text in pieces], "document", deadline=time.monotonic() + UPLOAD_BUDGET_SECONDS
        )
    except ModelUnavailable as error:
        # Nothing is saved, so a retry starts clean.
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "The AI is busy right now. Upload the file again in a minute.",
        ) from error

    material = Material(
        course_id=course.id,
        filename=filename,
        content_type=content_type,
        text="\n\n".join(s.text for s in sections),
    )
    db.add(material)
    db.flush()
    for position, ((locator, text), vector) in enumerate(zip(pieces, vectors, strict=True)):
        db.add(
            MaterialChunk(
                material_id=material.id, position=position, locator=locator, text=text, embedding=vector
            )
        )
    db.commit()
    return _material_out(material, len(pieces))


@router.get("/materials", response_model=list[MaterialOut])
def list_materials(course_id: int, user: Instructor, db: DbSession) -> list[MaterialOut]:
    course = owned_course(db, course_id, user)
    rows = db.execute(
        select(Material, func.count(MaterialChunk.id))
        .outerjoin(MaterialChunk, MaterialChunk.material_id == Material.id)
        .where(Material.course_id == course.id)
        .group_by(Material.id)
        .order_by(Material.uploaded_at, Material.id)
    ).all()
    return [_material_out(m, n) for m, n in rows]


# --- skills ------------------------------------------------------------------------------------


def _rubric_skill(db: Session, tag: str | None) -> str | None:
    if tag is None or tag.strip().lower() == "none":
        return None
    canonical = rubric_skill_tags(db.scalars(select(Mission))).get(tag.strip().casefold())
    if canonical is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, f"Unknown rubric skill tag {tag!r}."
        )
    return canonical


def _skills_out(db: Session, skills: list[Skill]) -> list[SkillOut]:
    chunk_ids = [s.source_chunk_id for s in skills if s.source_chunk_id is not None]
    sources: dict[int, SkillSource] = {}
    if chunk_ids:
        rows = db.execute(
            select(MaterialChunk, Material)
            .join(Material, MaterialChunk.material_id == Material.id)
            .where(MaterialChunk.id.in_(chunk_ids))
        ).all()
        for chunk, material in rows:
            excerpt = (
                chunk.text if len(chunk.text) <= EXCERPT_CHARS else chunk.text[:EXCERPT_CHARS].rstrip() + "…"
            )
            sources[chunk.id] = SkillSource(
                chunk_id=chunk.id,
                material_id=material.id,
                filename=material.filename,
                locator=chunk.locator,
                excerpt=excerpt,
            )
    return [
        SkillOut(
            id=s.id,
            name=s.name,
            description=s.description,
            status=s.status,
            rubric_skill=s.rubric_skill,
            source=sources.get(s.source_chunk_id) if s.source_chunk_id is not None else None,
        )
        for s in skills
    ]


@router.post("/skills/suggest", response_model=SuggestOut)
def suggest_skills(course_id: int, user: Instructor, db: DbSession, model: Model) -> SuggestOut:
    """Replaces the unchecked suggestions with new ones. Confirmed and rejected skills stay."""
    course = owned_course(db, course_id, user)
    try:
        result = extract_skills(db, model, course.id)
    except ModelUnavailable as error:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, MODEL_BUSY) from error
    except ValueError as error:
        raise HTTPException(status.HTTP_409_CONFLICT, str(error)) from error

    existing = list(db.scalars(select(Skill).where(Skill.course_id == course.id)))
    for skill in existing:
        if skill.status == SkillStatus.suggested:
            db.delete(skill)
    checked = {s.name.lower() for s in existing if s.status != SkillStatus.suggested}

    added: list[Skill] = []
    for suggestion in result.skills:
        if suggestion.name.lower() in checked:
            continue  # the instructor already decided about this one
        skill = Skill(
            course_id=course.id,
            name=suggestion.name,
            description=" ".join(suggestion.description.split())[:1000],
            status=SkillStatus.suggested,  # always: only the instructor confirms
            source_chunk_id=suggestion.chunk_id,
            rubric_skill=_rubric_skill(db, suggestion.rubric_skill),
        )
        db.add(skill)
        added.append(skill)
    db.commit()
    return SuggestOut(skills=_skills_out(db, added), dropped=result.dropped, chunks_read=result.chunks_sent)


@router.get("/skills", response_model=list[SkillOut])
def list_skills(course_id: int, user: CurrentUser, db: DbSession) -> list[SkillOut]:
    course, enrollment = readable_course(db, course_id, user)
    query = select(Skill).where(Skill.course_id == course.id).order_by(Skill.id)
    if enrollment is not None:  # students see only what the instructor confirmed
        query = query.where(Skill.status == SkillStatus.confirmed)
    return _skills_out(db, list(db.scalars(query)))


@router.post("/skills", response_model=SkillOut, status_code=status.HTTP_201_CREATED)
def add_skill(course_id: int, body: SkillCreateIn, user: Instructor, db: DbSession) -> SkillOut:
    """A skill the instructor adds by hand. It is confirmed, and has no citation."""
    course = owned_course(db, course_id, user)
    skill = Skill(
        course_id=course.id,
        name=" ".join(body.name.split()),
        description=body.description.strip(),
        status=SkillStatus.confirmed,
        rubric_skill=_rubric_skill(db, body.rubric_skill),
    )
    db.add(skill)
    db.commit()
    return _skills_out(db, [skill])[0]


@router.patch("/skills/{skill_id}", response_model=SkillOut)
def update_skill(
    course_id: int, skill_id: int, body: SkillPatchIn, user: Instructor, db: DbSession
) -> SkillOut:
    course = owned_course(db, course_id, user)
    skill = db.get(Skill, skill_id)
    if skill is None or skill.course_id != course.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Skill not found.")
    if body.name is not None:
        skill.name = " ".join(body.name.split())
    if body.description is not None:
        skill.description = body.description.strip()
    if body.status is not None:
        skill.status = body.status
    if "rubric_skill" in body.model_fields_set:
        skill.rubric_skill = _rubric_skill(db, body.rubric_skill)
    db.commit()
    return _skills_out(db, [skill])[0]
