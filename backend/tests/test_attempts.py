"""The attempts API (COU-56): start a mission, read and save files, run the visible tests."""

import json
import threading
import time
from pathlib import Path

import pytest

from app import missions
from app.db import get_db
from app.main import app
from app.models import Attempt, AttemptStatus
from app.routers import attempts as attempts_router
from app.runner import RunnerClient, get_runner

PASSING_RUN = {
    "status": "passed",
    "duration_ms": 2140,
    "ran_at": "2026-11-25T18:03:11Z",
    "tests": [{"name": "backend/tests/test_search.py::test_first_page", "outcome": "passed"}],
    "output": "1 passed in 0.12s",
}


@pytest.fixture()
def course(make_client):
    """An instructor's course and a student who joined it."""
    prof = make_client("prof@uni.edu", "instructor")
    created = prof.post("/api/courses", json={"title": "CS 639"}).json()
    sam = make_client("sam@uni.edu")
    assert sam.post("/api/courses/join", json={"join_code": created["join_code"]}).status_code == 200
    return {"id": created["id"], "prof": prof, "sam": sam, "code": created["join_code"]}


def start(client, course_id, key="M2"):
    return client.post(f"/api/courses/{course_id}/missions/{key}/attempts")


def set_status(attempt_id: int, status: AttemptStatus) -> None:
    """Sets an attempt's status straight in the test database (submitting is COU-29)."""
    sessions = app.dependency_overrides[get_db]()
    db = next(sessions)
    db.get(Attempt, attempt_id).status = status
    db.commit()
    sessions.close()


# ---------- Starting a mission ----------


def test_starting_a_mission_creates_an_attempt_and_starting_again_returns_it(course):
    first = start(course["sam"], course["id"])
    assert first.status_code == 201
    attempt = first.json()
    assert attempt["course_id"] == course["id"]
    assert attempt["mission_key"] == "M2"
    assert attempt["status"] == "in_progress"
    assert "Search page 2 is weird" in attempt["brief"]
    assert attempt["test_results"] == {"visible": None, "hidden": None, "starting_code": None}
    assert attempt["pr_title"] is None and attempt["pr_description"] is None
    assert attempt["reviews"] == [] and attempt["submitted_at"] is None
    assert attempt["created_at"].endswith("Z")

    paths = [f["path"] for f in attempt["files"]]
    assert paths == sorted(paths)
    assert "backend/routes/search.py" in paths and "logs/api-2026-11-17.log" in paths
    editable = {f["path"] for f in attempt["files"] if f["editable"]}
    assert editable == set(missions.load_mission("M2").editable_files)
    assert not any(f["changed"] for f in attempt["files"])

    again = start(course["sam"], course["id"], "m2")  # the key in any case
    assert again.status_code == 200
    assert again.json()["id"] == attempt["id"]


def test_the_workspace_never_shows_hidden_tests_or_reference_fixes(course):
    attempt = start(course["sam"], course["id"], "M1").json()
    sam, attempt_id = course["sam"], attempt["id"]
    paths = {f["path"] for f in attempt["files"]}
    assert not any("hidden" in p or "reference" in p for p in paths)
    for path in ["hidden_tests/test_hidden_saved.py", "backend/tests/test_hidden_saved.py", "mission.json"]:
        assert sam.get(f"/api/attempts/{attempt_id}/files", params={"path": path}).status_code == 404
    # The starting code is the base, not the reference solution.
    listings = sam.get(
        f"/api/attempts/{attempt_id}/files", params={"path": "backend/routes/listings.py"}
    ).json()
    assert "/save" not in listings["content"]


def test_m3_opens_only_after_m2_is_passed_and_shows_only_its_files(course):
    sam, course_id = course["sam"], course["id"]
    assert start(sam, course_id, "M3").status_code == 409
    assert start(sam, course_id, "M3").json()["detail"] == "M3 opens after you pass M2."

    m2 = start(sam, course_id, "M2").json()
    set_status(m2["id"], AttemptStatus.changes_requested)
    assert start(sam, course_id, "M3").status_code == 409
    set_status(m2["id"], AttemptStatus.passed)

    m3 = start(sam, course_id, "M3")
    assert m3.status_code == 201
    assert [f["path"] for f in m3.json()["files"]] == sorted(missions.load_mission("M3").readable_files)
    assert not any(f["editable"] for f in m3.json()["files"])
    # M3 starts after the M2 fix, and other files of the codebase stay closed.
    search = sam.get(f"/api/attempts/{m3.json()['id']}/files", params={"path": "backend/routes/search.py"})
    assert (
        search.status_code == 200
        and search.json()["content"]
        == missions.load_mission("M2").reference_files()["backend/routes/search.py"]
    )
    closed = sam.get(f"/api/attempts/{m3.json()['id']}/files", params={"path": "backend/app.py"})
    assert closed.status_code == 404


def test_a_new_attempt_keeps_the_work_of_the_last_one(course):
    sam, course_id = course["sam"], course["id"]
    first = start(sam, course_id).json()
    sam.put(
        f"/api/attempts/{first['id']}/files", json={"path": "backend/routes/search.py", "content": "# mine\n"}
    )
    set_status(first["id"], AttemptStatus.changes_requested)

    second = start(sam, course_id)
    assert second.status_code == 201
    assert second.json()["id"] != first["id"]
    changed = [f["path"] for f in second.json()["files"] if f["changed"]]
    assert changed == ["backend/routes/search.py"]


def test_a_new_attempt_starts_from_the_last_pull_request_text(course):
    sam, course_id = course["sam"], course["id"]
    first = start(sam, course_id).json()
    assert first["pr_title"] is None and first["pr_description"] is None
    sessions = app.dependency_overrides[get_db]()
    db = next(sessions)
    row = db.get(Attempt, first["id"])
    row.pr_title, row.pr_description = "Start pages at the first result", "Page 2 skipped a row."
    row.status = AttemptStatus.changes_requested
    db.commit()
    sessions.close()

    second = start(sam, course_id).json()
    assert second["status"] == "in_progress"
    assert second["pr_title"] == "Start pages at the first result"
    assert second["pr_description"] == "Page 2 skipped a row."


def test_a_new_design_review_starts_empty(course):
    """M3 keeps the graded conversation in the pull request fields, so it is not carried over."""
    sam, course_id = course["sam"], course["id"]
    m2 = start(sam, course_id).json()
    set_status(m2["id"], AttemptStatus.passed)
    first = start(sam, course_id, "M3").json()
    sessions = app.dependency_overrides[get_db]()
    db = next(sessions)
    row = db.get(Attempt, first["id"])
    row.pr_title, row.pr_description = "Design review", "STUDENT: Add an index."
    row.status = AttemptStatus.changes_requested
    db.commit()
    sessions.close()

    second = start(sam, course_id, "M3").json()
    assert second["id"] != first["id"]
    assert second["pr_title"] is None and second["pr_description"] is None


def test_who_can_start_a_mission(course, make_client):
    assert start(course["sam"], course["id"], "M9").status_code == 404
    assert start(course["sam"], 9999).status_code == 404
    # A student who did not join the course, and the course's instructor.
    assert start(make_client("ines@uni.edu"), course["id"]).status_code == 404
    assert start(course["prof"], course["id"]).status_code == 403


# ---------- Reading an attempt ----------


def test_only_the_student_and_their_instructor_can_read_an_attempt(course, make_client):
    attempt_id = start(course["sam"], course["id"]).json()["id"]
    assert course["sam"].get(f"/api/attempts/{attempt_id}").status_code == 200
    assert course["prof"].get(f"/api/attempts/{attempt_id}").status_code == 200

    other_student = make_client("ines@uni.edu")
    other_student.post("/api/courses/join", json={"join_code": course["code"]})
    other_prof = make_client("pat@uni.edu", "instructor")
    for client in (other_student, other_prof):
        assert client.get(f"/api/attempts/{attempt_id}").status_code == 404
    # The instructor reads the attempt, but its files and tests are the student's.
    assert (
        course["prof"].get(f"/api/attempts/{attempt_id}/files", params={"path": "README.md"}).status_code
        == 404
    )
    assert (
        other_student.put(
            f"/api/attempts/{attempt_id}/files", json={"path": "backend/routes/search.py", "content": "x"}
        ).status_code
        == 404
    )
    assert course["sam"].get("/api/attempts/9999").status_code == 404


# ---------- Files ----------


def test_saving_an_editable_file_and_reading_it_back(course):
    sam = course["sam"]
    attempt_id = start(sam, course["id"]).json()["id"]
    path = "backend/routes/search.py"
    original = sam.get(f"/api/attempts/{attempt_id}/files", params={"path": path}).json()
    assert original == {
        "path": path,
        "content": missions.base_files()[path],
        "editable": True,
        "changed": False,
    }

    saved = sam.put(f"/api/attempts/{attempt_id}/files", json={"path": path, "content": "# my fix\n"})
    assert saved.status_code == 200
    assert saved.json() == {"path": path, "content": "# my fix\n", "editable": True, "changed": True}
    assert (
        sam.get(f"/api/attempts/{attempt_id}/files", params={"path": path}).json()["content"] == "# my fix\n"
    )
    listed = {f["path"]: f for f in sam.get(f"/api/attempts/{attempt_id}").json()["files"]}
    assert listed[path]["changed"] is True

    # Saving the starting content again undoes the change.
    undone = sam.put(f"/api/attempts/{attempt_id}/files", json={"path": path, "content": original["content"]})
    assert undone.json()["changed"] is False


def test_only_editable_files_can_be_saved(course):
    sam = course["sam"]
    attempt_id = start(sam, course["id"]).json()["id"]
    url = f"/api/attempts/{attempt_id}/files"
    not_editable = sam.put(url, json={"path": "backend/app.py", "content": "x"})
    assert not_editable.status_code == 403
    assert not_editable.json()["detail"] == "backend/app.py cannot be changed in M2."
    assert (
        sam.put(url, json={"path": "backend/tests/test_hidden_search.py", "content": "x"}).status_code == 403
    )
    assert sam.put(url, json={"path": "new_file.py", "content": "x"}).status_code == 403


@pytest.mark.parametrize(
    "path",
    [
        "../missions/m2/mission.json",
        "/etc/passwd",
        "backend/../../x",
        "C:/x",
        "..\\x",
        "backend/routes/../..",
    ],
)
def test_paths_outside_the_workspace_are_refused(course, path):
    sam = course["sam"]
    attempt_id = start(sam, course["id"]).json()["id"]
    assert sam.get(f"/api/attempts/{attempt_id}/files", params={"path": path}).status_code == 400
    assert (
        sam.put(f"/api/attempts/{attempt_id}/files", json={"path": path, "content": "x"}).status_code == 400
    )


def test_a_file_can_be_at_most_100_kb(course):
    sam = course["sam"]
    attempt_id = start(sam, course["id"]).json()["id"]
    url = f"/api/attempts/{attempt_id}/files"
    path = "backend/routes/search.py"
    assert sam.put(url, json={"path": path, "content": "x" * 100 * 1024}).status_code == 200
    too_big = sam.put(url, json={"path": path, "content": "é" * 60 * 1024})  # 120 KB in UTF-8
    assert too_big.status_code == 422
    assert "at most 100 KB" in json.dumps(too_big.json())


def test_a_submitted_attempt_cannot_change(course):
    sam = course["sam"]
    attempt_id = start(sam, course["id"]).json()["id"]
    set_status(attempt_id, AttemptStatus.submitted)
    saved = sam.put(
        f"/api/attempts/{attempt_id}/files", json={"path": "backend/routes/search.py", "content": "x"}
    )
    assert saved.status_code == 409
    assert sam.post(f"/api/attempts/{attempt_id}/run-tests").status_code == 409


# ---------- Running the visible tests ----------


class FakeRunner:
    """Plays the runner's side of the shared folder (app/runner.py) in a thread."""

    def __init__(
        self, folder: Path, result: object = PASSING_RUN, *, claim: bool = True, delay: float = 0
    ) -> None:
        self.folder, self.result, self.claim, self.delay = folder, result, claim, delay
        self.jobs: list[dict] = []
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self.serve, daemon=True)

    def serve(self) -> None:
        seen: set[Path] = set()
        while not self.stop.is_set():
            for job_file in self.folder.glob("*/job.json"):
                if job_file in seen:
                    continue
                seen.add(job_file)
                self.jobs.append(json.loads(job_file.read_text()))
                if not self.claim:
                    continue
                body = self.result if isinstance(self.result, str) else json.dumps(self.result)
                try:
                    (job_file.parent / "started").touch()
                    time.sleep(self.delay)
                    draft = job_file.parent / "result.json.tmp"
                    draft.write_text(body)
                    draft.rename(job_file.parent / "result.json")
                except FileNotFoundError:
                    pass  # the backend gave up and removed the job folder: drop the job
            time.sleep(0.01)

    def __enter__(self) -> "FakeRunner":
        self.thread.start()
        return self

    def __exit__(self, *_: object) -> None:
        self.stop.set()
        self.thread.join()


@pytest.fixture()
def runner_dir(tmp_path):
    """Points the API at a fake runner's folder, with short waits: 0.5 s for a slot, and 1 s for
    the result (the job's 30 s limit plus a margin of -29 s)."""
    app.dependency_overrides[get_runner] = lambda: RunnerClient(
        tmp_path, claim_seconds=0.5, margin_seconds=-29, poll_seconds=0.01
    )
    yield tmp_path


def test_run_tests_hands_the_workspace_to_the_runner_and_saves_the_run(course, runner_dir):
    sam = course["sam"]
    attempt_id = start(sam, course["id"]).json()["id"]
    sam.put(
        f"/api/attempts/{attempt_id}/files", json={"path": "backend/routes/search.py", "content": "# fix\n"}
    )

    with FakeRunner(runner_dir) as runner:
        ran = sam.post(f"/api/attempts/{attempt_id}/run-tests")
    assert ran.status_code == 200
    assert ran.json() == PASSING_RUN

    [job] = runner.jobs
    assert job["kind"] == "visible"
    assert job["tests"] == ["backend/tests"]
    assert job["hidden_tests"] == {} and job["timeout_seconds"] == 30
    assert job["files"]["backend/routes/search.py"] == "# fix\n"
    assert job["files"] == missions.workspace_files(
        missions.load_mission("M2"), {"backend/routes/search.py": "# fix\n"}
    )
    assert not any("hidden" in path for path in job["files"])
    assert list(runner_dir.iterdir()) == []  # the job folder is removed

    assert sam.get(f"/api/attempts/{attempt_id}").json()["test_results"]["visible"] == PASSING_RUN


def test_run_output_is_cut_to_20000_characters(course, runner_dir):
    sam = course["sam"]
    attempt_id = start(sam, course["id"]).json()["id"]
    with FakeRunner(runner_dir, {**PASSING_RUN, "output": "x" * 30_000}):
        ran = sam.post(f"/api/attempts/{attempt_id}/run-tests")
    assert len(ran.json()["output"]) == 20_000


@pytest.mark.parametrize(
    ("runner", "detail"),
    [
        ({"claim": False}, "The test runner is busy. Try again in a minute."),
        ({"result": "not json"}, "The test runner sent a result we could not read."),
        ({"result": {"status": "great"}}, "The test runner sent a result we could not read."),
        ({"delay": 1.5}, "The test runner did not answer. Try again in a minute."),
    ],
)
def test_run_tests_says_when_the_runner_cannot_help(course, runner_dir, runner, detail):
    sam = course["sam"]
    attempt_id = start(sam, course["id"]).json()["id"]
    with FakeRunner(runner_dir, **runner):
        ran = sam.post(f"/api/attempts/{attempt_id}/run-tests")
    assert ran.status_code == 503
    assert ran.json()["detail"] == detail
    assert sam.get(f"/api/attempts/{attempt_id}").json()["test_results"]["visible"] is None


def test_run_tests_without_a_runner(course):
    # No RUNNER_JOBS_DIR in tests: the runner is not there.
    sam = course["sam"]
    attempt_id = start(sam, course["id"]).json()["id"]
    ran = sam.post(f"/api/attempts/{attempt_id}/run-tests")
    assert ran.status_code == 503
    assert ran.json()["detail"] == "The test runner is not available. Try again later."


def test_one_run_at_a_time_per_attempt(course, runner_dir):
    sam = course["sam"]
    attempt_id = start(sam, course["id"]).json()["id"]
    attempts_router._running.add(attempt_id)  # a run already going
    try:
        busy = sam.post(f"/api/attempts/{attempt_id}/run-tests")
    finally:
        attempts_router._running.discard(attempt_id)
    assert busy.status_code == 409
    assert busy.json()["detail"] == "Your tests are already running. Wait for that run."


def test_only_the_student_runs_their_tests_and_m3_has_none(course, runner_dir):
    sam = course["sam"]
    m2 = start(sam, course["id"]).json()
    assert course["prof"].post(f"/api/attempts/{m2['id']}/run-tests").status_code == 404
    set_status(m2["id"], AttemptStatus.passed)
    m3 = start(sam, course["id"], "M3").json()
    no_tests = sam.post(f"/api/attempts/{m3['id']}/run-tests")
    assert no_tests.status_code == 409
    assert no_tests.json()["detail"] == "M3 has no tests to run."


# ---------- The workspace as a dict ----------


@pytest.mark.parametrize("key", ["M1", "M2", "M3"])
def test_workspace_files_match_what_build_workspace_writes(key, tmp_path):
    mission = missions.load_mission(key)
    mine = {mission.editable_files[0]: "# mine\n"} if mission.editable_files else {}
    root = missions.build_workspace(mission, tmp_path / "ws", mine)
    on_disk = {
        p.relative_to(root).as_posix(): p.read_text(encoding="utf-8")
        for p in root.rglob("*")
        if p.is_file() and "__pycache__" not in p.parts
    }
    assert missions.workspace_files(mission, mine) == on_disk
