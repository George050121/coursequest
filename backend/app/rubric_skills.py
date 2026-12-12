"""Helpers for the skill tags shared by mission rubrics."""

from collections.abc import Iterable

from app.models import Mission


def rubric_skill_tags(missions: Iterable[Mission]) -> dict[str, str]:
    """Return canonical rubric tags indexed by their case-folded spelling."""
    tags: dict[str, str] = {}
    for mission in missions:
        for item in mission.rubric:
            tag = item.get("skill")
            if isinstance(tag, str) and tag.strip():
                canonical = tag.strip()
                tags.setdefault(canonical.casefold(), canonical)
    return tags
