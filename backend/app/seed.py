"""The three ShelfShare missions, written to the database at start-up.

The mission content (code, tickets, reference fixes, hidden tests, rubric levels) lives in
missions/. This file holds what the API serves from the database. tests/test_mission_content.py
checks that the two agree.
"""

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Mission, MissionKind


def _rubric(*items: tuple[str, str, str, str | None]) -> list[dict[str, Any]]:
    return [{"key": k, "label": label, "source": source, "skill": skill} for k, label, source, skill in items]


MISSIONS: list[dict[str, Any]] = [
    {
        "key": "M1",
        "ticket": "SHELF-131",
        "title": "Let people save listings",
        "kind": MissionKind.feature,
        "expected_minutes": 45,
        "position": 1,
        "rubric": _rubric(
            ("feature_works", "Feature works", "hidden_tests", "REST API design"),
            ("right_place", "Change in the right place", "review", "REST API design"),
            ("tests_added", "Tests for the new endpoints", "review", "Testing"),
            ("ui_states", "Button handles loading, saved and errors", "review", "React state & forms"),
            ("pr_description", "Clear pull request", "review", None),
        ),
    },
    {
        "key": "M2",
        "ticket": "SHELF-142",
        "title": "Search page 2 is weird",
        "kind": MissionKind.bug,
        "expected_minutes": 60,
        "position": 2,
        "rubric": _rubric(
            ("fix_correct", "Fix is correct", "hidden_tests", None),
            ("failing_test_first", "Failing test first", "review", "Testing"),
            ("root_cause", "Root cause explained", "review", "SQL pagination & joins"),
            ("log_evidence", "Evidence from logs", "review", "Debugging from logs"),
            ("clear_handoff", "Clear handoff", "review", None),
            ("alternatives", "Alternatives considered", "review", None),
        ),
    },
    {
        "key": "M3",
        "ticket": "",  # a design review, not a ticket
        "title": "Design review: Search is slow",
        "kind": MissionKind.design_review,
        "expected_minutes": 45,
        "position": 3,
        "rubric": _rubric(
            ("measured", "Measured the problem before solving it", "review", "Database indexes & caching"),
            (
                "alternatives",
                "Considered alternatives and explained the choice",
                "review",
                "Database indexes & caching",
            ),
            ("tradeoffs", "Trade-offs and failure cases", "review", None),
            ("follow_ups", "Answered follow-ups with evidence", "review", None),
            ("verification", "How to verify the change worked", "review", None),
        ),
    },
]


def seed_missions(db: Session) -> None:
    """Inserts missing missions and updates existing ones, so content changes reach old databases."""
    existing = {m.key: m for m in db.scalars(select(Mission))}
    for data in MISSIONS:
        mission = existing.get(data["key"])
        if mission is None:
            db.add(Mission(**data))
        else:
            for field, value in data.items():
                setattr(mission, field, value)
    db.commit()
