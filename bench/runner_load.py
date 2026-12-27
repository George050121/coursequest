"""Load test for the test runner: hands jobs over the way the backend does, many at once, and
measures how long each waits for a slot, how long it runs, and how many jobs finish per second.

Run it against the real, locked-down runner, in its own Compose project (bench/README.md):

    docker compose -p coursequest-bench -f docker-compose.yml -f runner/tests/compose.yml \
        run --rm runner-tests python bench/runner_load.py burst --jobs 30 --kind visible

Two scenarios:
- burst: N students press Run tests at the same moment (a lab section starting a mission).
- closed: C students each press Run tests again as soon as their last run comes back, for S
  seconds. This finds the runner's throughput when it is never idle.

Like the backend (backend/app/runner.py), a job that has no slot after 30 s is given up and
counted as "busy": the student would have seen a 503. Times come from the files' modification
times (job.json renamed, `started` created, result.json renamed), so this script's own polling
does not add to them.
"""

import argparse
import json
import os
import shutil
import sys
import threading
import time
import uuid
from pathlib import Path

from app import missions

JOBS_DIR = Path(os.environ["RUNNER_JOBS_DIR"])
CLAIM_SECONDS = 30  # backend/app/runner.py: RunnerClient.claim_seconds
MARGIN_SECONDS = 15  # backend/app/runner.py: RunnerClient.margin_seconds
POLL_SECONDS = 0.02


def make_job(kind: str) -> dict:
    """M1, as the backend builds it: the starting code's visible tests, or the reference fix
    against the hidden tests."""
    mission = missions.load_mission("M1")
    if kind == "visible":
        return {
            "kind": "visible",
            "files": missions.workspace_files(mission, None),
            "tests": mission.visible_tests,
            "hidden_tests": {},
            "timeout_seconds": 30,
        }
    return {
        "kind": "hidden",
        "files": missions.workspace_files(mission, mission.reference_files()),
        "tests": [],
        "hidden_tests": missions.hidden_test_files(mission),
        "timeout_seconds": 60,
    }


def wait_for(path: Path, seconds: float) -> bool:
    deadline = time.monotonic() + seconds
    while not path.exists():
        if time.monotonic() >= deadline:
            return False
        time.sleep(POLL_SECONDS)
    return True


def run_one(job: dict) -> dict:
    """Hands one job over and waits for it, with timings. Never raises: anything that goes wrong
    (an unreadable result, a full volume) is an "error" outcome, so every job is counted."""
    submitted = time.time()
    try:
        return hand_over(job)
    except Exception as error:
        return {"outcome": "error", "error": repr(error), "submitted": submitted}


def hand_over(job: dict) -> dict:
    """Hands one job over and waits for it, as RunnerClient.run does."""
    job_dir = JOBS_DIR / uuid.uuid4().hex
    job_dir.mkdir()
    job_dir.chmod(0o770)
    try:
        draft = job_dir / "job.json.tmp"
        draft.write_text(json.dumps(job), encoding="utf-8")
        draft.rename(job_dir / "job.json")
        submitted = (job_dir / "job.json").stat().st_mtime
        if not wait_for(job_dir / "started", CLAIM_SECONDS):
            return {"outcome": "busy", "submitted": submitted}
        started = (job_dir / "started").stat().st_mtime
        if not wait_for(job_dir / "result.json", job["timeout_seconds"] + MARGIN_SECONDS):
            return {
                "outcome": "no answer",
                "submitted": submitted,
                "wait": started - submitted,
            }
        done = (job_dir / "result.json").stat().st_mtime
        result = json.loads((job_dir / "result.json").read_text(encoding="utf-8"))
        return {
            "outcome": "ok",
            "status": result["status"],
            "submitted": submitted,
            "done": done,
            "wait": started - submitted,
            "service": done - started,
            "total": done - submitted,
            "runner_ms": result["duration_ms"],
        }
    finally:
        shutil.rmtree(job_dir, ignore_errors=True)


def percentile(values: list[float], p: float) -> float:
    """Nearest rank: the smallest value with at least p% of the values at or below it."""
    ordered = sorted(values)
    rank = max(1, -(-len(ordered) * p // 100))
    return ordered[int(rank) - 1]


def summarize(name: str, runs: list[dict], seconds: float) -> dict:
    ok = [r for r in runs if r["outcome"] == "ok"]
    summary = {
        "scenario": name,
        "jobs": len(runs),
        "ok": len(ok),
        "busy": sum(r["outcome"] == "busy" for r in runs),
        "no_answer": sum(r["outcome"] == "no answer" for r in runs),
        "errors": sum(r["outcome"] == "error" for r in runs),
        "not_passed": sum(r["status"] != "passed" for r in ok),
        "seconds": round(seconds, 2),
        "throughput_per_s": round(len(ok) / seconds, 3) if seconds else None,
    }
    errors = [r["error"] for r in runs if r["outcome"] == "error"]
    if errors:
        summary["first_error"] = errors[0]
    for key in ("wait", "service", "total"):
        values = [r[key] for r in ok]
        if values:
            summary[key] = {
                "p50": round(percentile(values, 50), 3),
                "p95": round(percentile(values, 95), 3),
                "max": round(max(values), 3),
            }
    return summary


def burst(job: dict, jobs: int) -> tuple[list[dict], float]:
    """All jobs handed over at the same moment; the time until the last one is done."""
    runs: list[dict] = []
    lock = threading.Lock()
    gate = threading.Barrier(jobs)

    def student() -> None:
        gate.wait()
        run = run_one(job)
        with lock:
            runs.append(run)

    threads = [threading.Thread(target=student) for _ in range(jobs)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    first = min((r["submitted"] for r in runs), default=0.0)
    last = max((r["done"] for r in runs if r["outcome"] == "ok"), default=first)
    return runs, last - first


def closed(job: dict, clients: int, seconds: float) -> tuple[list[dict], float]:
    """Each client hands over its next job as soon as the last one is back. After a 1 s
    warm-up, counts the jobs handed over in the window and finished by its end."""
    runs: list[dict] = []
    lock = threading.Lock()
    begin = time.time() + 1  # warm-up: each client's first job starts before `begin`
    end = begin + seconds

    def client() -> None:
        while time.time() < end:
            run = run_one(job)
            if run["submitted"] >= begin and run.get("done", run["submitted"]) <= end:
                with lock:
                    runs.append(run)

    threads = [threading.Thread(target=client) for _ in range(clients)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    return runs, seconds


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = parser.add_subparsers(dest="scenario", required=True)
    b = sub.add_parser("burst")
    b.add_argument("--jobs", type=int, default=30)
    c = sub.add_parser("closed")
    c.add_argument("--clients", type=int, default=4)
    c.add_argument("--seconds", type=float, default=60)
    for p in (b, c):
        p.add_argument("--kind", choices=["visible", "hidden"], default="visible")
        p.add_argument("--label", default="", help="a name for this setup, copied to the output")
        p.add_argument(
            "--check",
            action="store_true",
            help="exit with 1 unless every job got a slot, finished and passed (for CI)",
        )
    args = parser.parse_args()

    job = make_job(args.kind)
    run_one(job)  # warm the page cache, so the first measured job is not the slowest
    if args.scenario == "burst":
        runs, seconds = burst(job, args.jobs)
        name = f"burst of {args.jobs} {args.kind}"
    else:
        runs, seconds = closed(job, args.clients, args.seconds)
        name = f"closed, {args.clients} clients, {args.kind}"
    summary = {"label": args.label, **summarize(name, runs, seconds)}
    json.dump(summary, sys.stdout)
    sys.stdout.write("\n")
    if args.check and not passed_check(summary, args.jobs if args.scenario == "burst" else None):
        sys.exit(1)


def passed_check(summary: dict, expected: int | None) -> bool:
    """Every job handed over was counted, got a slot, came back and passed."""
    counted = summary["jobs"] > 0 and (expected is None or summary["jobs"] == expected)
    return counted and summary["ok"] == summary["jobs"] and not summary["not_passed"]


if __name__ == "__main__":
    main()
