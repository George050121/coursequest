"""Checks that each mission package in missions/ works as a mission.

For the code missions (M1, M2):
- the starting codebase passes its own visible tests (the bug is not already caught);
- the hidden tests fail on the starting codebase (there is something to fix);
- the reference solution passes the visible and the hidden tests.
"""

import json

import pytest

from app import missions
from app.seed import MISSIONS as SEEDED

pytestmark = pytest.mark.skipif(
    not missions.MISSIONS_DIR.is_dir(), reason="missions/ is not present (for example in a Docker image)"
)


@pytest.fixture(params=["M1", "M2"])
def code_mission(request):
    return missions.load_mission(request.param)


def test_starting_code_passes_its_visible_tests(code_mission, tmp_path):
    ws = missions.build_workspace(code_mission, tmp_path / "ws")
    run = missions.run_tests(ws)
    assert run.passed, run.output


def test_hidden_tests_fail_on_starting_code(code_mission, tmp_path):
    ws = missions.build_workspace(code_mission, tmp_path / "ws", with_hidden_tests=True)
    run = missions.run_tests(ws, *_hidden_test_paths(code_mission))
    assert not run.passed, "the hidden tests already pass before any change"


def test_reference_solution_passes_everything(code_mission, tmp_path):
    reference = code_mission.reference_files()
    missions.check_student_files(code_mission, reference)  # the reference edits only allowed files
    ws = missions.build_workspace(code_mission, tmp_path / "ws", reference, with_hidden_tests=True)
    run = missions.run_tests(ws)
    assert run.passed, run.output


def _hidden_test_paths(mission):
    return [f"backend/tests/{name.rsplit('/', 1)[-1]}" for name in mission.data["hidden_tests"]]


@pytest.mark.parametrize(
    "partial_fix",
    [
        ("offset = page * size", "offset = (page - 1) * size"),  # offset only, no ORDER BY
        ('"LIMIT %s', '"ORDER BY created_at DESC, id DESC "\n        "LIMIT %s'),  # order only
    ],
    ids=["offset-only", "order-only"],
)
def test_m2_needs_both_parts_of_the_fix(partial_fix, tmp_path):
    m2 = missions.load_mission("M2")
    base = (missions.MISSIONS_DIR / "shelfshare/backend/routes/search.py").read_text(encoding="utf-8")
    old, new = partial_fix
    assert old in base
    files = {"backend/routes/search.py": base.replace(old, new)}
    ws = missions.build_workspace(m2, tmp_path / "ws", files, with_hidden_tests=True)
    assert not missions.run_tests(ws, *_hidden_test_paths(m2)).passed


def test_m2_reference_tests_fail_on_the_original_code(tmp_path):
    """The reference PR's new tests are a real 'failing test first'."""
    m2 = missions.load_mission("M2")
    tests_only = {"backend/tests/test_search.py": m2.reference_files()["backend/tests/test_search.py"]}
    ws = missions.build_workspace(m2, tmp_path / "ws", tests_only)
    assert not missions.run_tests(ws, "backend/tests/test_search.py").passed


@pytest.mark.parametrize("key", missions.MISSION_KEYS)
def test_hidden_test_files_are_by_name_and_not_in_the_workspace(key):
    mission = missions.load_mission(key)
    hidden = missions.hidden_test_files(mission)
    assert sorted(hidden) == sorted(name.rsplit("/", 1)[-1] for name in mission.data["hidden_tests"])
    assert all("def test_" in content for content in hidden.values())
    workspace_names = {path.rsplit("/", 1)[-1] for path in missions.workspace_files(mission)}
    assert not workspace_names & set(hidden)


def test_m3_starts_after_the_m2_fix(tmp_path):
    m3 = missions.load_mission("M3")
    ws = missions.build_workspace(m3, tmp_path / "ws")
    search = (ws / "backend/routes/search.py").read_text(encoding="utf-8")
    assert "(page - 1) * size" in search
    for path in m3.data["readable_files"]:
        assert (ws / path).is_file(), path


@pytest.mark.parametrize("key", missions.MISSION_KEYS)
def test_package_matches_the_database_seed(key):
    mission = missions.load_mission(key)
    seeded = next(m for m in SEEDED if m["key"] == key)
    for field in ("ticket", "title", "expected_minutes"):
        assert mission.data[field] == seeded[field], field
    assert mission.data["kind"] == seeded["kind"].value
    package_rubric = [{k: item[k] for k in ("key", "label", "source", "skill")} for item in mission.rubric]
    assert package_rubric == seeded["rubric"]
    assert all(set(item["levels"]) == {"1", "3", "5"} for item in mission.rubric)
    assert mission.brief().strip()


@pytest.mark.parametrize("key", missions.MISSION_KEYS)
def test_editable_files_exist_and_fix_markers_are_in_the_reference(key):
    mission = missions.load_mission(key)
    base = missions.MISSIONS_DIR / missions.BASE_DIR_NAME
    for path in mission.editable_files:
        assert (base / path).is_file(), path
    reference = "\n".join(mission.reference_files().values())
    for marker in mission.data["fix_markers"]:
        assert marker in reference, marker


@pytest.mark.parametrize(
    "path", ["../secret.txt", "/etc/passwd", "backend/../../x", "C:/x", "C:\\x", ""]
)
def test_unsafe_paths_are_rejected(path):
    with pytest.raises(missions.MissionError):
        missions.safe_relative_path(path)


def test_students_cannot_edit_other_files():
    m2 = missions.load_mission("M2")
    missions.check_student_files(m2, {"backend/routes/search.py": ""})
    for path in ("backend/tests/conftest.py", "hidden_tests/test_hidden_search.py", "db/schema.sql"):
        with pytest.raises(missions.MissionError):
            missions.check_student_files(m2, {path: ""})


def test_mission_json_files_are_valid_json():
    for key in missions.MISSION_KEYS:
        json.loads((missions.MISSIONS_DIR / key.lower() / "mission.json").read_text(encoding="utf-8"))
