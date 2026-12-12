"""The one `ReviewOut` the student's attempt and the instructor's routes return.

The shape is the review schema in docs/spec.md (AI pipeline): the item scores after the latest
instructor override, each with the override that changed it, the course passages to revisit, and
the student's latest flag. One function, so the attempt and the instructor routes cannot show two
different shapes.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import missions as packages
from app import scoring
from app.models import Flag, Material, MaterialChunk, Override, Review
from app.schemas import FlagSummaryOut, OverrideSummaryOut, ReviewItemOut, ReviewOut, RevisitOut

EXCERPT_CHARACTERS = 400


def _latest_overrides(db: Session, review: Review) -> dict[str, Override]:
    """The latest override per item, read in the order they happened."""
    overrides: dict[str, Override] = {}
    for override in db.scalars(
        select(Override)
        .where(Override.review_id == review.id)
        .order_by(Override.created_at, Override.id)
    ):
        overrides[override.item] = override
    return overrides


def _items(
    review: Review, scores: dict[str, int], overrides: dict[str, Override], package: packages.Mission
) -> list[ReviewItemOut]:
    """The scored items in rubric order, each with the score to show and its latest override."""
    order = [item["key"] for item in package.rubric]
    keys = sorted(scores, key=lambda key: order.index(key) if key in order else len(order))
    items = []
    for key in keys:
        stored = review.scores.get(key)
        value = stored if isinstance(stored, dict) else {}
        changed = overrides.get(key)
        items.append(
            ReviewItemOut(
                key=key,
                score=scores[key],
                evidence=value.get("evidence") or None,
                comment=value.get("comment") or "",
                override=(
                    OverrideSummaryOut(
                        old_score=changed.old_score, reason=changed.reason, created_at=changed.created_at
                    )
                    if changed is not None
                    else None
                ),
            )
        )
    return items


def _revisit(db: Session, review: Review) -> list[RevisitOut]:
    """Each saved citation with the passage, the file it came from and the place inside it."""
    entries = [entry for entry in (review.revisit or []) if isinstance(entry, dict)]
    ids = [entry["chunk_id"] for entry in entries if isinstance(entry.get("chunk_id"), int)]
    if not ids:
        return []
    rows = db.execute(
        select(MaterialChunk, Material)
        .join(Material, MaterialChunk.material_id == Material.id)
        .where(MaterialChunk.id.in_(ids))
    ).all()
    passages = {chunk.id: (chunk, material) for chunk, material in rows}
    out = []
    for entry in entries:
        found = passages.get(entry.get("chunk_id"))
        if found is None:
            continue  # the material is gone, so there is nothing for the student to read
        chunk, material = found
        out.append(
            RevisitOut(
                chunk_id=chunk.id,
                why=str(entry.get("why") or ""),
                filename=material.filename,
                locator=chunk.locator,
                excerpt=chunk.text[:EXCERPT_CHARACTERS],
            )
        )
    return out


def _flag(db: Session, review: Review) -> FlagSummaryOut | None:
    """The student's latest flag on this review, or None."""
    flag = db.scalars(
        select(Flag).where(Flag.review_id == review.id).order_by(Flag.created_at.desc(), Flag.id.desc())
    ).first()
    if flag is None:
        return None
    return FlagSummaryOut(
        id=flag.id, reason=flag.reason, status=flag.status, created_at=flag.created_at
    )


def review_view(db: Session, review: Review, package: packages.Mission) -> ReviewOut:
    """One review as the API shows it: scores after overrides, what to revisit, and the flag."""
    overrides = _latest_overrides(db, review)
    scores = scoring.review_scores(
        review, {(review.id, item): override.new_score for item, override in overrides.items()}
    )
    return ReviewOut(
        id=review.id,
        model=review.model,
        items=_items(review, scores, overrides, package),
        average=review.average,
        passed=review.passed,
        created_at=review.created_at,
        revisit=_revisit(db, review),
        flag=_flag(db, review),
    )
