"""The one pass rule (COU-13): used by the dashboard now, and by review/override code later.

A mission passes when the average of its scored rubric items is at least 3.0. For M1 and M2 the
`hidden_tests` item must also be 5 (all hidden tests passed). M3 has no hidden-tests item, so it
uses the average alone. The caller supplies the scores after any instructor overrides, so the
same function serves the review code and the dashboard.
"""

from app import missions as packages

PASS_AVERAGE = 3.0
HIDDEN_TESTS_SCORE = 5


def hidden_tests_key(mission: packages.Mission) -> str | None:
    """The rubric key scored by code from the hidden tests, or None for M3."""
    for item in mission.rubric:
        key = item.get("key")
        if item.get("source") == "hidden_tests" and isinstance(key, str):
            return key
    return None


def mission_passed(mission: packages.Mission, scores: dict[str, int]) -> bool:
    """Whether the mission passes with these (already overridden) item scores."""
    if not scores:
        return False
    average = sum(scores.values()) / len(scores)
    if average < PASS_AVERAGE:
        return False
    hidden_key = hidden_tests_key(mission)
    return hidden_key is None or scores.get(hidden_key) == HIDDEN_TESTS_SCORE
