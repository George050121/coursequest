"""The backend's side of the test runner (runner/, COU-27): jobs handed over in a shared folder.

The runner has no network, so the backend and the runner share the volume `runner-jobs`
(RUNNER_JOBS_DIR here). For each job (docs/spec.md, Test runner):

1. The backend writes `<job id>/job.json` (written to a temporary name, then renamed, so the
   runner never reads half a file).
2. The runner's supervisor writes `<job id>/started` when it takes the job. It runs at most two
   at once; the backend waits up to 30 s for `started`, then gives up: "busy" (503).
3. The runner writes `<job id>/result.json`, a test run, the same way (temporary name, then
   rename). The backend waits up to the job's time limit plus a margin, then gives up (503).
4. The backend deletes the job folder, whatever happened. A runner that finds the folder gone
   drops the job.

Without RUNNER_JOBS_DIR (local runs and tests before the runner exists), every run answers 503.
"""

import json
import os
import shutil
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

RUNNER_JOBS_DIR = os.getenv("RUNNER_JOBS_DIR", "")


class RunnerUnavailable(Exception):
    """The runner is not there, is busy or did not answer. The message is shown to the student."""


@dataclass(frozen=True)
class RunnerClient:
    jobs_dir: Path | None
    claim_seconds: float = 30  # how long a job may wait for a free slot
    margin_seconds: float = 15  # on top of the job's own time limit: start-up, writing the result
    poll_seconds: float = 0.2

    def run(self, job: dict[str, Any]) -> Any:
        """Hands the job to the runner and returns its result.json, parsed but not yet checked."""
        if self.jobs_dir is None or not self.jobs_dir.is_dir():
            raise RunnerUnavailable("The test runner is not available. Try again later.")
        job_dir = self.jobs_dir / uuid.uuid4().hex
        job_dir.mkdir()
        job_dir.chmod(0o770)  # the runner writes here through the group (docker-compose.yml)
        try:
            draft = job_dir / "job.json.tmp"
            draft.write_text(json.dumps(job), encoding="utf-8")
            draft.rename(job_dir / "job.json")
            if not self._wait_for(job_dir / "started", self.claim_seconds):
                raise RunnerUnavailable("The test runner is busy. Try again in a minute.")
            if not self._wait_for(job_dir / "result.json", job["timeout_seconds"] + self.margin_seconds):
                raise RunnerUnavailable("The test runner did not answer. Try again in a minute.")
            try:
                return json.loads((job_dir / "result.json").read_text(encoding="utf-8"))
            except (OSError, ValueError) as error:
                raise RunnerUnavailable("The test runner sent a result we could not read.") from error
        finally:
            shutil.rmtree(job_dir, ignore_errors=True)

    def _wait_for(self, path: Path, seconds: float) -> bool:
        deadline = time.monotonic() + seconds
        while not path.exists():
            if time.monotonic() >= deadline:
                return False
            time.sleep(self.poll_seconds)
        return True


def get_runner() -> RunnerClient:
    """A request dependency, so tests can put a fake runner's folder in its place."""
    return RunnerClient(Path(RUNNER_JOBS_DIR) if RUNNER_JOBS_DIR else None)
