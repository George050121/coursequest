"""The shared pass rule (COU-13): average, hidden tests, and the M3 average-only case."""

import pytest

from app import missions
from app.pass_rule import HIDDEN_TESTS_SCORE, PASS_AVERAGE, hidden_tests_key, mission_passed


def m1_scores(**overrides: int) -> dict[str, int]:
    scores = {
        "feature_works": 5,
        "right_place": 2,
        "tests_added": 2,
        "ui_states": 3,
        "pr_description": 4,
    }
    scores.update(overrides)
    return scores


def m2_scores(**overrides: int) -> dict[str, int]:
    scores = {
        "fix_correct": 5,
        "failing_test_first": 3,
        "root_cause": 3,
        "log_evidence": 3,
        "clear_handoff": 3,
        "alternatives": 1,
    }
    scores.update(overrides)
    return scores


def m3_scores(**overrides: int) -> dict[str, int]:
    scores = {
        "measured": 4,
        "alternatives": 3,
        "tradeoffs": 2,
        "follow_ups": 4,
        "verification": 4,
    }
    scores.update(overrides)
    return scores


def test_hidden_tests_key_is_m1_and_m2_only():
    assert hidden_tests_key(missions.load_mission("M1")) == "feature_works"
    assert hidden_tests_key(missions.load_mission("M2")) == "fix_correct"
    assert hidden_tests_key(missions.load_mission("M3")) is None


def test_m1_and_m2_need_average_and_all_hidden_tests():
    assert mission_passed(missions.load_mission("M1"), m1_scores()) is True
    assert mission_passed(missions.load_mission("M1"), m1_scores(feature_works=4)) is False

    assert mission_passed(missions.load_mission("M2"), m2_scores()) is True
    assert mission_passed(missions.load_mission("M2"), m2_scores(fix_correct=4)) is False
    # Average still above 3.0, hidden item below 5: still fails.
    assert mission_passed(missions.load_mission("M2"), m2_scores(fix_correct=4, alternatives=2)) is False


@pytest.mark.parametrize("key", ["M1", "M2"])
def test_an_average_below_three_fails(key):
    scores = m1_scores(feature_works=3, right_place=2, tests_added=2, ui_states=2, pr_description=2)
    if key == "M2":
        scores = m2_scores(fix_correct=5, failing_test_first=1, root_cause=1)
    assert mission_passed(missions.load_mission(key), scores) is False


def test_m3_uses_the_average_only():
    assert mission_passed(missions.load_mission("M3"), m3_scores()) is True
    assert (
        mission_passed(
            missions.load_mission("M3"),
            m3_scores(measured=1, alternatives=1, tradeoffs=1, follow_ups=1, verification=1),
        )
        is False
    )


def test_empty_or_missing_hidden_scores_do_not_pass():
    assert mission_passed(missions.load_mission("M1"), {}) is False
    assert mission_passed(missions.load_mission("M1"), {"right_place": 5, "tests_added": 5}) is False


def test_the_constants_describe_the_rule():
    assert PASS_AVERAGE == 3.0
    assert HIDDEN_TESTS_SCORE == 5
    assert mission_passed(missions.load_mission("M2"), m2_scores(fix_correct=5)) is True
