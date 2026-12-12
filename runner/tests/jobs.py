"""Jobs for the runner, built from the mission packages the way the backend builds them."""

import os
from pathlib import Path

from app import missions
from app.runner import RunnerClient
from app.schemas import RunOut

runner = RunnerClient(Path(os.environ["RUNNER_JOBS_DIR"]))


def run(job: dict) -> RunOut:
    """Hands the job to the runner and checks the result as the backend's run-tests route does."""
    return RunOut.model_validate(runner.run(job))


def visible(key: str, files: dict[str, str] | None = None, *, tests=None, timeout: int = 30) -> dict:
    mission = missions.load_mission(key)
    return {
        "kind": "visible",
        "files": missions.workspace_files(mission, files),
        "tests": tests or mission.visible_tests,
        "hidden_tests": {},
        "timeout_seconds": timeout,
    }


def hidden(key: str, files: dict[str, str] | None = None) -> dict:
    mission = missions.load_mission(key)
    return {
        "kind": "hidden",
        "files": missions.workspace_files(mission, files),
        "tests": [],
        "hidden_tests": missions.hidden_test_files(mission),
        "timeout_seconds": 60,
    }


def starting_code(key: str, test_files: dict[str, str]) -> dict:
    """The student's test files on the starting code (M1 and M2 submit)."""
    mission = missions.load_mission(key)
    return {
        "kind": "starting_code",
        "files": {**missions.starting_files(mission), **test_files},
        "tests": sorted(test_files),
        "hidden_tests": {},
        "timeout_seconds": 30,
    }


def base_file(path: str) -> str:
    return (missions.MISSIONS_DIR / missions.BASE_DIR_NAME / path).read_text(encoding="utf-8")


def hidden_count(key: str) -> int:
    return sum(
        text.count("\ndef test_") for text in missions.hidden_test_files(missions.load_mission(key)).values()
    )
