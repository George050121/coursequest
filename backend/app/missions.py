"""The mission world: the ShelfShare codebase and the M1-M3 mission packages in missions/.

A mission package (missions/m1, m2, m3) has:
- mission.json: metadata, rubric, which files the student may edit, visible and hidden tests,
  and fix_markers (strings from the reference fix, used later by the mentor-hint guardrail);
- the brief (ticket.md or brief.md);
- reference/: the reference solution, as full copies of the files it changes;
- hidden_tests/: tests that are copied in only after the student's files are in place.

A workspace is a copy of the ShelfShare base, plus the reference solutions of earlier missions
it starts from (M3 starts after the M2 fix), plus the student's files, plus the hidden tests.
build_workspace writes one to disk (for our own tests); workspace_files gives the same files,
without hidden tests, as a dict (for the attempts API and the test runner's jobs).
"""

import json
import os
import shutil
import subprocess  # noqa: S404  (runs pytest on mission code; see run_tests)
import sys
from dataclasses import dataclass
from functools import cache
from pathlib import Path, PurePosixPath
from typing import Any

MISSIONS_DIR = Path(os.getenv("MISSIONS_DIR", Path(__file__).resolve().parents[2] / "missions"))
BASE_DIR_NAME = "shelfshare"
MISSION_KEYS = ("M1", "M2", "M3")


class MissionError(ValueError):
    pass


@dataclass(frozen=True)
class Mission:
    key: str
    path: Path
    data: dict[str, Any]

    @property
    def editable_files(self) -> list[str]:
        return list(self.data["editable_files"])

    @property
    def rubric(self) -> list[dict[str, Any]]:
        return list(self.data["rubric"])

    @property
    def visible_tests(self) -> list[str]:
        return list(self.data["visible_tests"])

    @property
    def starts_from(self) -> list[str]:
        """Missions whose reference fixes this one starts from, and which must be passed first."""
        return list(self.data.get("starts_from", []))

    @property
    def readable_files(self) -> list[str] | None:
        """The only files a student sees, if the mission limits them (M3), else None (all)."""
        files = self.data.get("readable_files")
        return list(files) if files is not None else None

    def brief(self) -> str:
        return (self.path / self.data["brief"]).read_text(encoding="utf-8")

    def reference_files(self) -> dict[str, str]:
        """The reference solution as {relative path: content}."""
        root = self.path / "reference"
        if not root.is_dir():
            return {}
        return {
            p.relative_to(root).as_posix(): p.read_text(encoding="utf-8")
            for p in sorted(root.rglob("*"))
            if p.is_file()
        }


@cache
def load_mission(key: str) -> Mission:
    if key not in MISSION_KEYS:
        raise MissionError(f"Unknown mission {key!r}")
    path = MISSIONS_DIR / key.lower()
    data = json.loads((path / "mission.json").read_text(encoding="utf-8"))
    if data.get("key") != key:
        raise MissionError(f"{path}/mission.json has key {data.get('key')!r}, expected {key!r}")
    return Mission(key=key, path=path, data=data)


def safe_relative_path(path: str) -> PurePosixPath:
    """A path inside the workspace, or MissionError. Blocks absolute paths and '..'."""
    rel = PurePosixPath(path.replace("\\", "/"))
    if rel.is_absolute() or not rel.parts or ".." in rel.parts or ":" in rel.parts[0]:
        raise MissionError(f"Invalid path: {path!r}")
    return rel


def check_student_files(mission: Mission, files: dict[str, str]) -> None:
    """Students may change only the files their mission lists as editable."""
    allowed = set(mission.editable_files)
    for path in files:
        if safe_relative_path(path).as_posix() not in allowed:
            raise MissionError(f"{path} cannot be changed in {mission.key}")


# Never part of a workspace, even if a local test run left them in missions/shelfshare.
_SKIPPED_PARTS = {"__pycache__", ".pytest_cache", "node_modules"}


@cache
def base_files() -> dict[str, str]:
    """The ShelfShare base as {relative path: content}. Read once: missions/ does not change."""
    root = MISSIONS_DIR / BASE_DIR_NAME
    files = {}
    for path in sorted(root.rglob("*")):
        rel = path.relative_to(root)
        if path.is_file() and not _SKIPPED_PARTS & set(rel.parts) and path.suffix != ".pyc":
            files[rel.as_posix()] = path.read_text(encoding="utf-8")
    return files


def starting_files(mission: Mission) -> dict[str, str]:
    """The workspace before the student changes anything: the base and earlier missions' fixes."""
    files = dict(base_files())
    for earlier in mission.starts_from:
        files.update(load_mission(earlier).reference_files())
    return files


def workspace_files(mission: Mission, files: dict[str, str] | None = None) -> dict[str, str]:
    """What build_workspace writes, without hidden tests, as {relative path: content}."""
    workspace = starting_files(mission)
    for path, content in (files or {}).items():
        workspace[safe_relative_path(path).as_posix()] = content
    return workspace


def hidden_test_files(mission: Mission) -> dict[str, str]:
    """The mission's hidden tests as {file name: content}, for a hidden run in the test runner.

    They never go into a workspace: the runner gives them only to the grader (runner/README.md).
    """
    return {
        Path(test).name: (mission.path / test).read_text(encoding="utf-8")
        for test in mission.data.get("hidden_tests", [])
    }


def build_workspace(
    mission: Mission,
    dest: Path,
    files: dict[str, str] | None = None,
    *,
    with_hidden_tests: bool = False,
) -> Path:
    """Creates the mission's codebase in dest (which must not exist yet) and returns it."""
    shutil.copytree(MISSIONS_DIR / BASE_DIR_NAME, dest)
    for earlier in mission.data.get("starts_from", []):
        _write_files(dest, load_mission(earlier).reference_files())
    if files:
        _write_files(dest, files)
    if with_hidden_tests:
        # Copied last, so a student file with the same name cannot replace a hidden test.
        for test in mission.data["hidden_tests"]:
            source = mission.path / test
            shutil.copy(source, dest / "backend" / "tests" / source.name)
    return dest


def _write_files(root: Path, files: dict[str, str]) -> None:
    for path, content in files.items():
        target = root / safe_relative_path(path)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")


@dataclass(frozen=True)
class TestRun:
    passed: bool
    exit_code: int
    output: str


def run_tests(workspace: Path, *paths: str, timeout: int = 60) -> TestRun:
    """Runs pytest in the workspace.

    For trusted code only (our own reference solutions, in our own tests). Student code runs in
    the isolated test-runner container instead (no network, time and memory limits).
    """
    command = [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", *paths]
    result = subprocess.run(  # noqa: S603  (fixed command, no shell)
        command, cwd=workspace, capture_output=True, text=True, timeout=timeout, check=False
    )
    return TestRun(passed=result.returncode == 0, exit_code=result.returncode, output=result.stdout)
