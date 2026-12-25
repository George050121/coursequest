"""The test runner's supervisor (COU-27): takes jobs from the shared folder and runs them.

The hand-over is in docs/spec.md (Test runner) and backend/app/runner.py: the backend writes
`<job id>/job.json`; when a slot is free, this writes `<job id>/started`, runs the job, and
writes `<job id>/result.json` (to a temporary name, then renamed). The backend deletes the folder.

This process runs as root in a container with no network and only CAP_SETUID, CAP_SETGID and
CAP_KILL (docker-compose.yml). So it can start processes as the job users and stop them, but it
cannot read or write their files: it runs runner/jobtool.py as the right user for that.

Two slots, each with its own users and folders (each folder is its own tmpfs):

    /work/sN  studentN   the workspace; in a visible or starting-code run, everything runs here
    /work/gN  graderN    the hidden tests, the grader's conftest and its report (hidden runs)
    /work/dN  jobN group the app's SQLite file and Unix socket, shared by studentN and graderN
    /work/out root       what the job printed, written through a file this process opened;
                         deleted after each job (reset)

Kinds of job:
- visible, starting_code: pytest on `tests` as the student. The output goes back.
- hidden: the student's app runs under Uvicorn as the student; the hidden tests run as the
  grader and call it over the socket (runner/grader_conftest.py). The result is the grader's
  JUnit report, so student code cannot change it. No output goes back.
"""

import grp
import json
import logging
import os
import pwd
import queue
import signal
import subprocess
import sys
import threading
import time
import xml.etree.ElementTree as ElementTree
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

JOBS_DIR = Path(os.getenv("RUNNER_JOBS_DIR", "/srv/private/jobs"))
WORK = Path("/work")
HERE = Path(__file__).resolve().parent
JOBTOOL = str(HERE / "jobtool.py")
GRADER_CONFTEST = HERE / "grader_conftest.py"
PYTHON = sys.executable

SLOT_NUMBERS = (1, 2)
POLL_SECONDS = 0.1
STALE_SECONDS = 60  # the backend stops waiting for `started` after 30 s
KINDS = ("visible", "hidden", "starting_code")
MAX_TIMEOUT_SECONDS = 120

MEMORY_BYTES = 512 * 1024 * 1024
PROCESSES = 64
FILE_BYTES = 10 * 1024 * 1024
OUTPUT_CHARACTERS = 20_000
REPORT_BYTES = 2 * 1024 * 1024
MAX_CASES = 1000
MAX_NAME = 500
APP_START_SECONDS = 15
STEP_SECONDS = 20  # unpacking, reading a report, cleaning up
# The longest a job and its cleanup can take: a slot busy for longer is stuck.
DRAIN_SECONDS = MAX_TIMEOUT_SECONDS + 4 * STEP_SECONDS
OUT = WORK / "out"  # one tmpfs for both slots (16 MB)
HEARTBEAT = OUT / "alive"

log = logging.getLogger("runner")

# Set when a slot could not be cleaned up: main() stops taking jobs and exits (fail closed).
BROKEN = threading.Event()
# Slot number -> when its job started, for the slots running a job. The main loop reads it while
# work() threads remove their slot, so every use holds BUSY_LOCK.
BUSY_SINCE: dict[int, float] = {}
BUSY_LOCK = threading.Lock()


class BadJob(ValueError):
    """job.json is not a job this runner can run (a backend bug, not the student's)."""


class SlotBroken(RuntimeError):
    """A slot could not be cleaned up. The runner takes no more jobs and restarts (main)."""


@dataclass(frozen=True)
class Account:
    name: str
    uid: int
    gid: int
    home: Path


@dataclass(frozen=True)
class Slot:
    number: int
    student: Account
    grader: Account
    shared_gid: int  # the jobN group: studentN and graderN, for /work/dN
    shared: Path


@dataclass(frozen=True)
class Job:
    kind: str
    files: dict[str, str]
    tests: list[str]
    hidden_tests: dict[str, str]
    timeout_seconds: int


def make_slot(number: int) -> Slot:
    def account(name: str, home: Path) -> Account:
        entry = pwd.getpwnam(name)
        return Account(name, entry.pw_uid, entry.pw_gid, home)

    return Slot(
        number=number,
        student=account(f"student{number}", WORK / f"s{number}"),
        grader=account(f"grader{number}", WORK / f"g{number}"),
        shared_gid=grp.getgrnam(f"job{number}").gr_gid,
        shared=WORK / f"d{number}",
    )


# --- the job file -------------------------------------------------------------------------------


def parse_job(raw: Any) -> Job:
    if not isinstance(raw, dict):
        raise BadJob("not an object")
    kind = raw.get("kind")
    if kind not in KINDS:
        raise BadJob(f"unknown kind {kind!r}")
    files = raw.get("files")
    hidden = raw.get("hidden_tests", {})
    tests = raw.get("tests", [])
    timeout = raw.get("timeout_seconds")
    for name, value in (("files", files), ("hidden_tests", hidden)):
        if not isinstance(value, dict) or not all(
            isinstance(k, str) and isinstance(v, str) for k, v in value.items()
        ):
            raise BadJob(f"{name} must map paths to text")
    if not isinstance(tests, list) or not all(
        isinstance(t, str) and t and not t.startswith("-") for t in tests
    ):
        raise BadJob("tests must be a list of paths")
    if kind == "hidden":
        bad = [n for n in hidden if "/" in n or "\\" in n or not n.endswith(".py") or n == "conftest.py"]
        if not hidden or bad:
            raise BadJob("hidden_tests must be test files by name")
    elif not tests:
        raise BadJob("tests is empty")
    if not isinstance(timeout, int) or isinstance(timeout, bool) or not 1 <= timeout <= MAX_TIMEOUT_SECONDS:
        raise BadJob("timeout_seconds must be 1 to 120")
    return Job(kind, files, tests, hidden, timeout)


# --- processes as the job users -----------------------------------------------------------------


def environment(account: Account, **extra: str) -> dict[str, str]:
    return {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "HOME": str(account.home),
        "TMPDIR": str(account.home / "tmp"),
        "LANG": "C.UTF-8",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONUNBUFFERED": "1",
        "MALLOC_ARENA_MAX": "2",  # glibc reserves address space per thread arena; RLIMIT_AS counts it
        **extra,
    }


def tool(
    account: Account, *args: str, data: bytes | None = None, extra_groups: tuple[int, ...] = ()
) -> subprocess.CompletedProcess:
    """Runs one jobtool step as the account. extra_groups is always given, so the supervisor's
    own groups (the backend's, for the jobs folder) never reach a job user."""
    return subprocess.run(
        [PYTHON, "-I", "-B", JOBTOOL, *args],
        input=data,
        capture_output=True,
        timeout=STEP_SECONDS,
        user=account.uid,
        group=account.gid,
        extra_groups=list(extra_groups),
        umask=0o077,
        env=environment(account),
        check=False,
    )


def start(
    account: Account,
    command: list[str],
    *,
    cwd: Path,
    seconds: int,
    stdout: int,
    extra_groups: tuple[int, ...] = (),
    umask: int = 0o077,
    env: dict[str, str] | None = None,
) -> subprocess.Popen:
    """Starts a job command as the account, in its own process group, with the job's limits."""
    limits = [
        f"--cwd={cwd}",
        f"--memory={MEMORY_BYTES}",
        f"--processes={PROCESSES}",
        f"--file-size={FILE_BYTES}",
        f"--cpu-seconds={seconds + 5}",
    ]
    return subprocess.Popen(
        [PYTHON, "-I", "-B", JOBTOOL, "exec", *limits, "--", *command],
        stdin=subprocess.DEVNULL,
        stdout=stdout,
        stderr=subprocess.STDOUT,
        user=account.uid,
        group=account.gid,
        extra_groups=list(extra_groups),
        umask=umask,
        env=env or environment(account),
        process_group=0,
    )


def wait(process: subprocess.Popen, deadline: float) -> bool:
    """Waits for the process until the deadline. False, with the process killed, if late."""
    try:
        process.wait(timeout=max(0.0, deadline - time.monotonic()))
        return True
    except subprocess.TimeoutExpired:
        stop(process)
        return False


def stop(process: subprocess.Popen) -> None:
    """Kills the process and its process group, then reaps it.

    The job can move its main process into another group (setpgid), so killing the group alone
    can miss it: the pid itself is killed too. Whatever else the job left running, in any group or
    session, reset() kills by user. The wait is bounded, so a process that will not die breaks
    the slot instead of hanging this thread."""
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    process.kill()
    try:
        process.wait(timeout=STEP_SECONDS)
    except subprocess.TimeoutExpired:
        raise SlotBroken(f"process {process.pid} did not stop") from None


def live_processes(uids: set[int]) -> int:
    """Processes (not zombies) owned by these users, from /proc."""
    count = 0
    for entry in os.scandir("/proc"):
        if not entry.name.isdigit():
            continue
        try:
            status = Path(entry.path, "status").read_text()
        except OSError:
            continue
        fields = dict(line.split(":", 1) for line in status.splitlines() if ":" in line)
        if fields.get("State", "").strip().startswith("Z"):
            continue
        if int(fields.get("Uid", "-1 ").split()[0]) in uids:
            count += 1
    return count


def output(slot: Slot, step: str) -> Path:
    """The file a step of the slot's job prints to. A job can fill it up to the 10 MB file limit,
    so reset() deletes it: what one job printed never takes the room the next jobs need."""
    return OUT / f"{slot.number}-{step}.txt"


def reset(slot: Slot) -> None:
    """Kills everything the slot's users still run, deletes what the job printed and empties the
    users' folders."""
    accounts = (slot.student, slot.grader)
    for _ in range(50):
        if not live_processes({a.uid for a in accounts}):
            break
        for account in accounts:
            tool(account, "killall")
        time.sleep(0.05)
    else:
        raise SlotBroken(f"slot {slot.number}: processes are still running")
    for path in OUT.glob(f"{slot.number}-*.txt"):
        path.unlink(missing_ok=True)
    for account in accounts:
        if tool(account, "wipe", str(account.home)).returncode != 0:
            raise SlotBroken(f"slot {slot.number}: {account.home} is not empty")
    if tool(slot.student, "wipe", str(slot.shared), extra_groups=(slot.shared_gid,)).returncode != 0:
        raise SlotBroken(f"slot {slot.number}: {slot.shared} is not empty")


# --- results ------------------------------------------------------------------------------------


def node_id(file: str | None, classname: str, name: str) -> str:
    """pytest's node id (path::Class::test) from a JUnit testcase (junit_family=xunit1)."""
    if not file:
        return f"{classname}::{name}" if classname else name
    parts = [file]
    module = file[:-3].replace("/", ".") if file.endswith(".py") else ""
    if module and classname.startswith(module + "."):
        parts += classname[len(module) + 1 :].split(".")
    parts.append(name)
    return "::".join(parts)


def parse_report(xml: bytes) -> list[dict[str, str]]:
    """Test cases from a JUnit report. In a visible run the student can write this file, so: at
    most REPORT_BYTES, and no DTD (pytest never writes one), which rules out entity expansion."""
    if not xml or b"<!DOCTYPE" in xml or b"<!ENTITY" in xml:
        return []
    try:
        root = ElementTree.fromstring(xml)  # noqa: S314  (checked above; defusedxml is not installed)
    except ElementTree.ParseError:
        return []
    cases = []
    for case in root.iter("testcase"):
        tags = {child.tag for child in case}
        outcome = (
            "failed"
            if "failure" in tags
            else "error"
            if "error" in tags
            else "skipped"
            if "skipped" in tags
            else "passed"
        )
        name = node_id(case.get("file"), case.get("classname", ""), case.get("name", ""))
        cases.append({"name": name[:MAX_NAME], "outcome": outcome})
    return cases[:MAX_CASES]


def run_status(finished: bool, exit_code: int | None, cases: list[dict[str, str]]) -> str:
    if not finished:
        return "timeout"
    if exit_code not in (0, 1) or not cases:
        return "error"  # nothing ran: a collection or syntax error, no tests, pytest stopped
    if exit_code == 0 and all(c["outcome"] in ("passed", "skipped") for c in cases):
        return "passed"
    return "failed"


def read_output(path: Path) -> str:
    with open(path, "rb") as file:
        text = file.read(OUTPUT_CHARACTERS * 4).decode("utf-8", errors="replace")
    return text[:OUTPUT_CHARACTERS].replace("\0", "")


def read_report(account: Account, path: Path) -> list[dict[str, str]]:
    done = tool(account, "read", str(path), str(REPORT_BYTES))
    return parse_report(done.stdout) if done.returncode == 0 else []


def result(status: str, began: float, ran_at: datetime, cases: list, output: str | None) -> dict:
    return {
        "status": status,
        "duration_ms": int((time.monotonic() - began) * 1000),
        "ran_at": ran_at.isoformat(timespec="seconds").replace("+00:00", "Z"),
        "tests": cases,
        "output": output,
    }


# --- running a job ------------------------------------------------------------------------------


def unpack(account: Account, dest: Path, files: dict[str, str], extra_groups: tuple[int, ...] = ()) -> None:
    done = tool(account, "unpack", str(dest), data=json.dumps(files).encode(), extra_groups=extra_groups)
    if done.returncode != 0:
        raise BadJob(f"could not write the files: {done.stderr.decode(errors='replace')[-300:]}")


def run_pytest(slot: Slot, job: Job, began: float, ran_at: datetime) -> dict:
    """A visible or starting-code run: pytest on the workspace as the student."""
    student = slot.student
    workspace = student.home / "ws"
    report = student.home / "report.xml"
    unpack(student, workspace, job.files)
    command = [
        PYTHON, "-m", "pytest", *job.tests,
        "-p", "no:cacheprovider", "--color=no", "--tb=short", "-q",
        f"--junitxml={report}", "-o", "junit_family=xunit1",
    ]  # fmt: skip
    output_file = output(slot, "pytest")
    with open(output_file, "wb") as out:
        process = start(student, command, cwd=workspace, seconds=job.timeout_seconds, stdout=out.fileno())
        finished = wait(process, began + job.timeout_seconds)
    cases = read_report(student, report) if finished else []
    status = run_status(finished, process.returncode, cases)
    return result(status, began, ran_at, cases, read_output(output_file))


def run_hidden(slot: Slot, job: Job, began: float, ran_at: datetime) -> dict:
    """A hidden run: the student's app as the student, the hidden tests as the grader."""
    student, grader, shared = slot.student, slot.grader, (slot.shared_gid,)
    deadline = began + job.timeout_seconds
    workspace = student.home / "ws"
    database = slot.shared / "shelfshare.db"
    socket_path = slot.shared / "app.sock"
    unpack(student, workspace, job.files)

    app_log = output(slot, "app")
    grader_log = output(slot, "grader")
    with open(app_log, "wb") as out:
        # The schema is the student's SQL, so it runs as the student, with limits.
        schema = start(
            student,
            [PYTHON, "-I", "-B", JOBTOOL, "schema", str(database), str(workspace / "db" / "schema.sql")],
            cwd=workspace,
            seconds=job.timeout_seconds,
            stdout=out.fileno(),
            extra_groups=shared,
            umask=0o007,
        )
        if not wait(schema, min(deadline, time.monotonic() + APP_START_SECONDS)):
            return result("timeout", began, ran_at, [], None)

        app = start(
            student,
            [
                PYTHON,
                "-m",
                "uvicorn",
                "backend.app:app",
                "--uds",
                str(socket_path),
                "--lifespan",
                "on",
                "--no-access-log",
                "--log-level",
                "warning",
            ],  # fmt: skip
            cwd=workspace,
            seconds=job.timeout_seconds,
            stdout=out.fileno(),
            extra_groups=shared,
            umask=0o007,
            env=environment(student, SHELFSHARE_DB=str(database)),
        )
        try:
            ready_by = min(deadline, time.monotonic() + APP_START_SECONDS)
            while not socket_path.exists() and app.poll() is None and time.monotonic() < ready_by:
                time.sleep(0.05)
            # The grader runs even if the app did not start: every hidden test then fails by
            # name, which is what scores the hidden_tests item.
            tests = grader.home / "tests"
            report = grader.home / "report.xml"
            files = {
                **job.hidden_tests,
                "conftest.py": GRADER_CONFTEST.read_text(encoding="utf-8"),
                "pytest.ini": "[pytest]\n",
            }
            unpack(grader, tests, files)
            command = [
                PYTHON, "-I", "-B", "-m", "pytest", str(tests),
                "--rootdir", str(tests), "-c", str(tests / "pytest.ini"),
                "-p", "no:cacheprovider", "--tb=no", "-q", "--color=no",
                f"--junitxml={report}", "-o", "junit_family=xunit1",
            ]  # fmt: skip
            env = environment(grader, SHELFSHARE_SOCKET=str(socket_path), SHELFSHARE_DB=str(database))
            with open(grader_log, "wb") as grader_out:
                grading = start(
                    grader,
                    command,
                    cwd=tests,
                    seconds=job.timeout_seconds,
                    stdout=grader_out.fileno(),
                    extra_groups=shared,
                    umask=0o007,
                    env=env,
                )
                finished = wait(grading, deadline)
        finally:
            stop(app)
    cases = read_report(grader, report) if finished else []
    return result(run_status(finished, grading.returncode, cases), began, ran_at, cases, None)


def run_job(slot: Slot, raw: Any) -> dict:
    began, ran_at = time.monotonic(), datetime.now(UTC)
    try:
        job = parse_job(raw)
        if job.kind == "hidden":
            return run_hidden(slot, job, began, ran_at)
        return run_pytest(slot, job, began, ran_at)
    except BadJob as error:
        log.error("slot %s: bad job: %s", slot.number, error)
        hidden = isinstance(raw, dict) and raw.get("kind") == "hidden"
        return result(
            "error", began, ran_at, [], None if hidden else "The test runner could not run this job."
        )


# --- the jobs folder ----------------------------------------------------------------------------


def write_result(job_dir: Path, data: dict) -> None:
    draft = job_dir / "result.json.tmp"
    try:
        draft.write_text(json.dumps(data), encoding="utf-8")
        draft.rename(job_dir / "result.json")
    except FileNotFoundError:
        log.info("%s: the backend stopped waiting; result dropped", job_dir.name)


def pending_jobs(claimed: set[str]) -> list[Path]:
    """Job folders with a job.json and no `started`, oldest first."""
    now = time.time()
    jobs = []
    names = set()
    for entry in os.scandir(JOBS_DIR):
        names.add(entry.name)
        if entry.name in claimed or not entry.is_dir(follow_symlinks=False):
            continue
        job_file = Path(entry.path, "job.json")
        try:
            written = job_file.stat().st_mtime
        except FileNotFoundError:
            continue  # still being written, or the backend just deleted the folder
        if now - written < STALE_SECONDS and not Path(entry.path, "started").exists():
            jobs.append((written, Path(entry.path)))
    claimed.intersection_update(names)  # forget folders the backend has deleted
    return [path for _, path in sorted(jobs)]


def claim(job_dir: Path) -> bool:
    try:
        os.close(os.open(job_dir / "started", os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o644))
        return True
    except (FileExistsError, FileNotFoundError):
        return False


def work(slot: Slot, job_dir: Path, free: "queue.Queue[Slot]") -> None:
    try:
        try:
            raw = json.loads((job_dir / "job.json").read_text(encoding="utf-8"))
        except FileNotFoundError:
            return  # the backend gave up and deleted the folder
        except ValueError:
            raw = None
        data = run_job(slot, raw)
        write_result(job_dir, data)
        log.info("slot %s: %s %s in %s ms", slot.number, job_dir.name, data["status"], data["duration_ms"])
    except Exception:
        log.exception("slot %s: %s failed", slot.number, job_dir.name)
        write_result(job_dir, result("error", time.monotonic(), datetime.now(UTC), [], None))
    finally:
        try:
            reset(slot)
        except Exception:
            # Never give the next job a slot that may still hold this job's files or processes.
            log.exception("slot %s could not be cleaned up; the runner will restart", slot.number)
            BROKEN.set()
        with BUSY_LOCK:
            BUSY_SINCE.pop(slot.number, None)
        if not BROKEN.is_set():
            free.put(slot)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    os.umask(0o022)  # started and result.json must be readable by the backend
    slots = [make_slot(n) for n in SLOT_NUMBERS]
    free: queue.Queue[Slot] = queue.Queue()
    for slot in slots:
        reset(slot)
        free.put(slot)
    log.info("runner ready: %s slots, jobs in %s", len(slots), JOBS_DIR)

    claimed: set[str] = set()
    drain_until = None
    last_beat = 0.0
    while True:
        now = time.monotonic()
        if BROKEN.is_set():
            # Fail closed: take no more jobs, let the running ones finish, then exit. Docker
            # restarts the container (restart: unless-stopped) with every tmpfs empty.
            drain_until = drain_until or now + DRAIN_SECONDS
            with BUSY_LOCK:
                idle = not BUSY_SINCE
            if idle or now > drain_until:
                log.critical("exiting, so that the container restarts with clean slots")
                logging.shutdown()
                os._exit(1)
            time.sleep(POLL_SECONDS)
            continue
        # The healthcheck (docker-compose.yml): this loop runs and no slot is stuck in a job.
        with BUSY_LOCK:
            oldest = min(BUSY_SINCE.values(), default=now)
        if now - last_beat >= 1 and now - oldest < DRAIN_SECONDS:
            HEARTBEAT.touch()
            last_beat = now
        for job_dir in pending_jobs(claimed):
            try:
                slot = free.get_nowait()
            except queue.Empty:
                break
            if not claim(job_dir):
                free.put(slot)
                continue
            claimed.add(job_dir.name)
            with BUSY_LOCK:
                BUSY_SINCE[slot.number] = time.monotonic()
            threading.Thread(target=work, args=(slot, job_dir, free), daemon=True).start()
        time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    main()
