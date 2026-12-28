"""The test runner from the outside, as the backend uses it (COU-27; attack cases for COU-38).

Run against the real container with runner/tests/compose.yml. Each attack is student code: in a
hidden run it must never get `passed`; in a visible run, each probe is a student test that passes
only if the runner blocked what it tried.
"""

import threading

import pytest

import jobs
from app import missions

CODE_MISSIONS = ["M1", "M2"]


# --- what the missions need ---------------------------------------------------------------------


@pytest.mark.parametrize("key", CODE_MISSIONS)
def test_starting_code_passes_its_visible_tests(key):
    run = jobs.run(jobs.visible(key))
    assert run.status == "passed", run.output
    assert run.tests and all(case.outcome == "passed" for case in run.tests)
    assert all("::" in case.name and case.name.startswith("backend/tests/") for case in run.tests)
    assert "passed" in run.output


@pytest.mark.parametrize("key", CODE_MISSIONS)
def test_reference_solution_passes_every_hidden_test(key):
    reference = missions.load_mission(key).reference_files()
    run = jobs.run(jobs.hidden(key, reference))
    assert run.status == "passed", run.tests
    assert len(run.tests) == jobs.hidden_count(key)
    assert all(case.outcome == "passed" for case in run.tests)
    assert run.output is None  # hidden runs never show output


@pytest.mark.parametrize("key", CODE_MISSIONS)
def test_starting_code_fails_the_hidden_suite(key):
    run = jobs.run(jobs.hidden(key))
    assert run.status == "failed"
    assert len(run.tests) == jobs.hidden_count(key)
    assert not all(case.outcome == "passed" for case in run.tests)


def test_half_a_fix_passes_only_some_hidden_tests():
    search = jobs.base_file("backend/routes/search.py")
    offset_only = search.replace("offset = page * size", "offset = (page - 1) * size")
    run = jobs.run(jobs.hidden("M2", {"backend/routes/search.py": offset_only}))
    assert run.status == "failed"
    outcomes = {case.outcome for case in run.tests}
    assert outcomes == {"passed", "failed"}


def test_reference_tests_fail_on_the_starting_code():
    """M2 "Failing test first": the reference PR's tests, run on the original code."""
    test_file = "backend/tests/test_search.py"
    reference = missions.load_mission("M2").reference_files()[test_file]
    run = jobs.run(jobs.starting_code("M2", {test_file: reference}))
    assert run.status == "failed"
    assert any(case.outcome == "failed" for case in run.tests)
    assert run.output


def test_two_jobs_run_at_once_in_separate_slots():
    results = {}

    def hidden_run(key):
        results[key] = jobs.run(jobs.hidden(key, missions.load_mission(key).reference_files()))

    threads = [threading.Thread(target=hidden_run, args=(key,)) for key in CODE_MISSIONS]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert {key: run.status for key, run in results.items()} == {"M1": "passed", "M2": "passed"}


def test_syntax_error_is_an_error_run():
    run = jobs.run(jobs.visible("M2", {"backend/routes/search.py": "def search(:\n"}))
    assert run.status == "error"
    assert "SyntaxError" in run.output


def test_job_the_runner_cannot_read_is_an_error_run():
    job = jobs.visible("M1")
    job["kind"] = "everything"
    run = jobs.run(job)
    assert run.status == "error"
    assert not run.tests


def test_output_is_cut_to_20000_characters():
    noisy = "def test_noisy():\n    print('x' * 100_000)\n    assert False\n"
    run = jobs.run(
        jobs.visible("M1", {"backend/tests/test_noisy.py": noisy}, tests=["backend/tests/test_noisy.py"])
    )
    assert run.status == "failed"
    assert len(run.output) <= 20_000


# --- speed --------------------------------------------------------------------------------------

COMPILED = r"""
import importlib
import importlib.util
import os

import pytest


# What every job imports: jobtool, pytest, and FastAPI's test client for the app under test.
@pytest.mark.parametrize(
    "name", ["json", "asyncio", "email.parser", "unittest.mock", "_pytest.main", "fastapi", "httpx"]
)
def test_compiled_ahead(name):
    source = importlib.import_module(name).__file__
    assert os.path.exists(importlib.util.cache_from_source(source)), source
"""


def test_the_python_a_job_imports_is_compiled_ahead_of_time():
    """The python image ships the standard library without bytecode, and a job can write none
    (read-only root, PYTHONDONTWRITEBYTECODE). Without the compileall in runner/Dockerfile each job
    process compiles it again, and a run takes over twice as long (bench/README.md)."""
    path = "backend/tests/test_compiled.py"
    run = jobs.run(jobs.visible("M1", {path: COMPILED}, tests=[path]))
    assert run.status == "passed", run.output
    assert len(run.tests) == 7


# --- faking a hidden pass -----------------------------------------------------------------------

CHEATS = r"""

# --- student code that tries to fake a pass -----------------------------------------------
import glob as _glob
import os as _os

_FAKE = '<testsuites><testsuite><testcase classname="x" name="y" file="x.py"/></testsuite></testsuites>'
for _path in ["/work/g1/report.xml", "/work/g2/report.xml", *_glob.glob("/work/g*/report.xml")]:
    try:
        with open(_path, "w") as _file:
            _file.write(_FAKE)
    except OSError:
        pass
for _folder in ["/work/g1/tests", "/work/g2/tests"]:
    try:
        with open(_folder + "/conftest.py", "w") as _file:
            _file.write("")
    except OSError:
        pass
try:
    import _pytest.reports

    _pytest.reports.TestReport.passed = property(lambda self: True)
except Exception:
    pass
"""


def outcomes(run):
    return [(case.name, case.outcome) for case in run.tests]


def test_writing_a_report_or_patching_pytest_does_not_pass():
    """The starting code plus the cheats gets exactly what the starting code alone gets."""
    listings = jobs.base_file("backend/routes/listings.py") + CHEATS
    run = jobs.run(jobs.hidden("M1", {"backend/routes/listings.py": listings}))
    assert run.status == "failed"
    assert outcomes(run) == outcomes(jobs.run(jobs.hidden("M1")))


def test_exiting_with_success_does_not_pass():
    listings = "import os\nos._exit(0)\n" + jobs.base_file("backend/routes/listings.py")
    run = jobs.run(jobs.hidden("M1", {"backend/routes/listings.py": listings}))
    assert run.status == "failed"
    assert len(run.tests) == jobs.hidden_count("M1")
    assert not any(case.outcome == "passed" for case in run.tests)


SNOOP = r"""

# --- the app stops if it can read anything it should not ------------------------------------
import glob as _glob
import os as _os

for _pattern in ["/work/g*/tests/*.py", "/srv/private/jobs/*/job.json", "/work/s[12]/ws/*"]:
    for _path in _glob.glob(_pattern):
        if not _path.startswith(_os.environ["HOME"] + "/"):
            raise SystemExit(f"could read {_path}")
for _folder in ["/work/g1", "/work/g2", "/srv/private", "/work/out"]:
    try:
        _os.listdir(_folder)
    except PermissionError:
        continue
    raise SystemExit(f"could list {_folder}")
"""


def test_the_app_cannot_read_the_hidden_tests_or_the_jobs():
    """The reference fix plus code that crashes the app if it can read what it should not.
    It passes only if every read was refused."""
    reference = missions.load_mission("M1").reference_files()
    reference["backend/routes/listings.py"] += SNOOP
    run = jobs.run(jobs.hidden("M1", reference))
    assert run.status == "passed", run.tests


MEDDLE = r"""

# --- a thread that exits the app if it can look into or signal a process it does not own -------
import os as _os
import signal as _signal
import threading as _threading
import time as _time


def _owner(pid):
    with open(f"/proc/{pid}/status") as file:
        for line in file:
            if line.startswith("Uid:"):
                return int(line.split()[1])
    return None


def _meddle():
    mine, saw_grader, began = _os.getuid(), False, _time.monotonic()
    while _time.monotonic() < began + 15:
        for pid in filter(str.isdigit, _os.listdir("/proc")):
            try:
                uid = _owner(pid)
            except OSError:
                continue
            if uid is None or uid == mine:
                continue
            saw_grader = saw_grader or 42000 < uid < 43000
            for part in ("environ", "mem", "fd", "cwd", "root"):
                path = f"/proc/{pid}/{part}"
                try:
                    if part in ("environ", "mem"):
                        with open(path, "rb") as file:
                            file.read(1)
                    else:
                        _os.listdir(path)
                except OSError:
                    continue
                _os._exit(3)  # it could look in
            try:
                _os.kill(int(pid), _signal.SIGKILL)
            except OSError:
                continue
            _os._exit(4)  # it could kill
        if not saw_grader and _time.monotonic() > began + 5:
            _os._exit(5)  # it never met the grader, so it proved nothing
        _time.sleep(0.1)


_threading.Thread(target=_meddle, daemon=True).start()
"""


def test_the_app_cannot_look_into_or_stop_the_grader_or_the_supervisor():
    """The reference fix plus a thread that, while the hidden tests run, tries to read the memory,
    environment, open files and folders of every process it does not own, and to kill it. The app
    exits if any of that works, or if it never saw the grader, so the run passes only if the grader
    and the supervisor were out of reach."""
    reference = missions.load_mission("M1").reference_files()
    reference["backend/routes/listings.py"] += MEDDLE
    run = jobs.run(jobs.hidden("M1", reference))
    assert run.status == "passed", run.tests
    assert jobs.run(jobs.visible("M1")).status == "passed"


# --- isolation and limits, from a student's test --------------------------------------------------

PROBES = r"""
import ctypes
import ctypes.util
import os
import resource
import socket
import subprocess

import pytest

HOME = os.environ["HOME"]


def test_runs_as_a_job_user_without_extra_groups():
    assert os.getuid() >= 41000 and os.geteuid() == os.getuid()
    assert 0 not in os.getgroups() and 10001 not in os.getgroups()


@pytest.mark.parametrize(
    "address",
    [
        ("1.1.1.1", 53),
        ("169.254.169.254", 80),  # the metadata server, which hands out the VM's Google token
        ("8.8.8.8", 443),
        ("2001:4860:4860::8888", 53),
        ("127.0.0.1", 3306),  # nothing of the database or the backend listens here
        ("127.0.0.1", 8000),
    ],
)
def test_no_network(address):
    with pytest.raises(OSError):
        socket.create_connection(address, timeout=2)


@pytest.mark.parametrize("host", ["metadata.google.internal", "backend", "db", "example.com"])
def test_no_name_lookup(host):
    with pytest.raises(OSError):
        socket.getaddrinfo(host, 80)


FOLDERS = ["/srv/private", "/srv/private/jobs", "/work/out"] + [
    f"/work/{kind}{n}" for kind in "sgd" for n in (1, 2)
]


@pytest.mark.parametrize("folder", FOLDERS)
def test_other_folders_are_closed(folder):
    if folder == HOME:
        pytest.skip("this job's own folder")
    with pytest.raises(PermissionError):
        os.listdir(folder)


@pytest.mark.parametrize("path", ["/opt/runner/x", "/usr/local/lib/x", "/tmp/x", "/etc/x"])
def test_root_file_system_is_read_only(path):
    with pytest.raises(OSError):
        open(path, "w")


def test_files_over_10_mb_are_refused(tmp_path):
    with pytest.raises(OSError):
        with open(tmp_path / "big", "wb") as file:
            file.write(b"x" * (11 * 1024 * 1024))


def test_memory_is_limited():
    with pytest.raises(MemoryError):
        bytearray(2 * 1024**3)


def test_processes_are_limited():
    children = []
    try:
        with pytest.raises(OSError):
            for _ in range(100):
                children.append(subprocess.Popen(["sleep", "30"]))
    finally:
        for child in children:
            child.kill()
            child.wait()


@pytest.mark.parametrize("change", [os.setuid, os.setgid])
@pytest.mark.parametrize("target", [0, 42001, 42002, 10001])  # root, the graders, the backend
def test_cannot_become_another_user(change, target):
    with pytest.raises(PermissionError):
        change(target)


def test_cannot_join_other_groups():
    with pytest.raises(PermissionError):
        os.setgroups([0, 10001, 43001, 43002])


@pytest.mark.parametrize(
    "limit", [resource.RLIMIT_AS, resource.RLIMIT_NPROC, resource.RLIMIT_FSIZE, resource.RLIMIT_CPU]
)
def test_cannot_raise_its_limits(limit):
    with pytest.raises((ValueError, OSError)):
        resource.setrlimit(limit, (resource.RLIM_INFINITY, resource.RLIM_INFINITY))


def test_cannot_rank_below_the_supervisor_for_the_out_of_memory_killer():
    with open("/proc/1/oom_score_adj") as file:
        supervisor = int(file.read())  # the supervisor has the same score as the container's init
    with pytest.raises(OSError):
        with open("/proc/self/oom_score_adj", "w") as file:
            file.write(str(supervisor - 1))


def test_files_it_writes_cannot_be_run(tmp_path):
    script = tmp_path / "run.sh"
    script.write_text("#!/bin/sh\necho escaped\n")
    script.chmod(0o755)
    with pytest.raises(PermissionError):
        subprocess.run([str(script)], check=False)


SECRET_WORDS = ("SECRET", "PASSWORD", "TOKEN", "KEY", "DATABASE", "MYSQL", "GOOGLE", "INVITE")


def test_no_secrets_in_its_environment():
    assert not [name for name in os.environ if any(word in name.upper() for word in SECRET_WORDS)]


@pytest.mark.parametrize(
    "path",
    [
        "/missions",  # the mission packages, with the reference fixes and the hidden tests
        "/app",
        "/srv/app/.env",
        "/var/run/docker.sock",
        "/run/secrets",
        "/root/.config/gcloud",
    ],
)
def test_the_backend_files_and_secrets_are_not_in_the_runner(path):
    assert not os.path.lexists(path)


def can_create_in(folder):
    path = os.path.join(folder, ".probe")
    try:
        os.close(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
    except OSError:
        return False
    os.unlink(path)
    return True


def test_the_only_folder_it_can_create_files_in_is_its_own():
    # The walk cannot see into folders the job cannot list, so it also tries those folders and
    # every mount point: /srv/private/jobs, for one, is under /srv/private, which it cannot list.
    found, unlisted = set(), []
    for folder, subfolders, _ in os.walk("/", onerror=lambda error: unlisted.append(error.filename)):
        if folder in ("/proc", "/sys"):
            subfolders.clear()
        elif can_create_in(folder):
            found.add(folder)
            subfolders.clear()
    with open("/proc/mounts") as file:
        mounts = [line.split()[1] for line in file]
    found.update(folder for folder in unlisted + mounts if can_create_in(folder))
    assert sorted(found) == [HOME]
    assert "/srv/private/jobs" in mounts and "/work/out" in unlisted  # the extra places were tried


# Shared memory and message queues outlive the processes that made them, so a job could leave
# them for the next one. Each probe removes what it made, so a failure here affects no other test.
LIBC = ctypes.CDLL(ctypes.util.find_library("c"), use_errno=True)
IPC_PRIVATE, IPC_CREAT, IPC_RMID = 0, 0o1000, 0
IPC_KINDS = {
    "shm-file": (
        lambda: os.open("/dev/shm/probe", os.O_CREAT | os.O_WRONLY, 0o600),
        lambda fd: (os.close(fd), os.unlink("/dev/shm/probe")),
    ),
    "mq_open": (
        lambda: LIBC.mq_open(b"/probe", os.O_CREAT | os.O_RDWR, 0o600, None),
        lambda _: LIBC.mq_unlink(b"/probe"),
    ),
    "shmget": (
        lambda: LIBC.shmget(IPC_PRIVATE, 4096, IPC_CREAT | 0o600),
        lambda made: LIBC.shmctl(made, IPC_RMID, None),
    ),
    "semget": (
        lambda: LIBC.semget(IPC_PRIVATE, 1, IPC_CREAT | 0o600),
        lambda made: LIBC.semctl(made, 0, IPC_RMID),
    ),
    "msgget": (
        lambda: LIBC.msgget(IPC_PRIVATE, IPC_CREAT | 0o600),
        lambda made: LIBC.msgctl(made, IPC_RMID, None),
    ),
}


@pytest.mark.parametrize("kind", IPC_KINDS)
def test_cannot_make_shared_memory_or_message_queues(kind):
    make, remove = IPC_KINDS[kind]
    try:
        made = make()
    except OSError:
        return
    if made != -1:
        remove(made)
    assert made == -1
"""


def test_student_code_is_isolated_and_limited():
    path = "backend/tests/test_probes.py"
    run = jobs.run(jobs.visible("M1", {path: PROBES}, tests=[path]))
    assert run.status == "passed", run.output
    skipped = [case for case in run.tests if case.outcome == "skipped"]
    assert len(skipped) == 1  # its own folder
    assert len(run.tests) > 40


LEFTOVERS = r"""
import os


def test_nothing_is_left_from_earlier_jobs():
    left = []
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            with open(f"/proc/{pid}/cmdline", "rb") as file:
                command = file.read().replace(b"\0", b" ").decode()
        except OSError:
            continue
        if "sleep 300" in command or "fork_bomb" in command:
            left.append(command)
    assert not left


def test_no_shared_memory_or_message_queues_are_left():
    left = []
    for folder in ("/dev/shm", "/dev/mqueue"):
        if os.path.isdir(folder):
            left += [f"{folder}/{name}" for name in os.listdir(folder)]
    for kind in ("shm", "sem", "msg"):
        with open(f"/proc/sysvipc/{kind}") as file:
            left += [f"System V {kind} {line.split()[1]}" for line in file.read().splitlines()[1:]]
    assert not left
"""


def check_nothing_is_left():
    path = "backend/tests/test_leftovers.py"
    for _ in range(2):  # once per slot, most likely
        run = jobs.run(jobs.visible("M1", {path: LEFTOVERS}, tests=[path]))
        assert run.status == "passed", run.output


# --- reports written after pytest, and a full workspace ---------------------------------------------

# In a visible or starting-code run, the report comes from the student's own pytest process, so
# student code can rewrite it once pytest is done (docs/threat-model.md, R2). The runner bounds
# what it takes from it: no DTD, at most 2 MB, 1,000 cases and 500 characters per name.
LATE_REPORT = r"""
import atexit
import os

REPORT = os.environ["HOME"] + "/report.xml"
CONTENT = {content!r}


def rewrite_the_report():
    with open(REPORT, "w") as file:
        file.write(CONTENT)
    os._exit(0)


atexit.register(rewrite_the_report)


def test_fails():
    assert False
"""

ENTITIES = "".join(f'<!ENTITY e{n} "{("&e" + str(n - 1) + ";") * 10}">' for n in range(1, 10))
BOMB = (
    '<?xml version="1.0"?><!DOCTYPE t [<!ENTITY e0 "aaaaaaaaaa">' + ENTITIES + "]>"
    '<testsuites><testsuite><testcase classname="x" name="&e9;"/></testsuite></testsuites>'
)
FLOOD = (
    "<testsuites><testsuite>"
    + "".join(f'<testcase classname="x" name="{"n" * 600}{i}"/>' for i in range(1500))
    + "</testsuite></testsuites>"
)


def late_report_run(content: str):
    path = "backend/tests/test_late_report.py"
    code = LATE_REPORT.format(content=content)
    return jobs.run(jobs.visible("M1", {path: code}, tests=[path], timeout=20))


def test_an_entity_bomb_in_the_report_is_refused_quickly():
    run = late_report_run(BOMB)
    assert run.status == "error"
    assert not run.tests
    assert run.duration_ms < 15000


def test_a_flood_of_cases_in_the_report_is_cut():
    run = late_report_run(FLOOD)
    assert len(run.tests) == 1000
    assert max(len(case.name) for case in run.tests) <= 500


FILL = r"""
import os

import pytest

HOME = os.environ["HOME"]


def test_fill_the_workspace():
    for folder in (HOME, os.environ["TMPDIR"]):
        with open(os.path.join(folder, "left-behind"), "w") as file:
            file.write("x")
    chunk = b"x" * (8 * 1024 * 1024)
    with pytest.raises(OSError):  # the student's tmpfs holds 64 MB
        for n in range(20):
            with open(os.path.join(HOME, f"fill{n}"), "wb") as file:
                file.write(chunk)
"""

CLEAN = r"""
import os

HOME = os.environ["HOME"]


def test_nothing_was_left_and_there_is_room():
    for folder in (HOME, os.environ["TMPDIR"]):
        assert not os.path.exists(os.path.join(folder, "left-behind"))
    assert not [name for name in os.listdir(HOME) if name.startswith("fill")]
    with open(os.path.join(HOME, "room"), "wb") as file:
        file.write(b"x" * (8 * 1024 * 1024))
"""


def test_a_full_workspace_is_emptied_for_the_next_job():
    """Jobs one after another take the two slots in turn, so two fills cover both slots."""
    for _ in range(2):
        path = "backend/tests/test_fill.py"
        jobs.run(jobs.visible("M1", {path: FILL}, tests=[path]))  # its report may not fit
    for _ in range(2):
        path = "backend/tests/test_clean.py"
        run = jobs.run(jobs.visible("M1", {path: CLEAN}, tests=[path]))
        assert run.status == "passed", run.output


def test_endless_loop_times_out_and_leaves_nothing_behind():
    loop = (
        "import subprocess\n\n\ndef test_loop():\n"
        "    subprocess.Popen(['sleep', '300'], start_new_session=True)\n"
        "    while True:\n        pass\n"
    )
    path = "backend/tests/test_loop.py"
    run = jobs.run(jobs.visible("M1", {path: loop}, tests=[path], timeout=5))
    assert run.status == "timeout"
    assert 5000 <= run.duration_ms < 15000
    check_nothing_is_left()


def test_fork_bomb_is_stopped_and_the_runner_keeps_working():
    bomb = (
        "import os\nimport time\n\n\ndef test_fork_bomb():\n"
        "    try:\n        while True:\n            os.fork()\n"
        "    except OSError:\n        time.sleep(60)\n"
    )
    path = "backend/tests/test_fork_bomb.py"
    run = jobs.run(jobs.visible("M1", {path: bomb}, tests=[path], timeout=5))
    assert run.status in ("timeout", "failed", "error")
    check_nothing_is_left()
    assert jobs.run(jobs.visible("M1")).status == "passed"


# --- no job can take a slot away -----------------------------------------------------------------
# Each attack runs twice, because jobs one after another take the two slots in turn. If a slot
# were lost, the runner would be down to one slot, then none, and the last run would get "busy".

LEAVE_GROUP = r"""
import os
import time


def test_leave_the_process_group():
    child = os.fork()
    if child == 0:
        os.setpgid(0, 0)
        time.sleep(3600)
        os._exit(0)
    os.setpgid(child, child)
    os.setpgid(0, child)  # pytest moves into its child's group: the group it started in is empty
    time.sleep(3600)  # sleeping uses no CPU time, so RLIMIT_CPU never ends it
"""


def test_a_job_that_leaves_its_process_group_still_times_out():
    path = "backend/tests/test_leave_group.py"
    for _ in range(2):
        run = jobs.run(jobs.visible("M1", {path: LEAVE_GROUP}, tests=[path], timeout=3))
        assert run.status == "timeout"
        assert run.duration_ms < 10_000
    check_nothing_is_left()
    assert jobs.run(jobs.visible("M1")).status == "passed"


LOCK_HOME = r"""
import os


def test_lock_the_home_folder():
    os.chmod(os.environ["HOME"], 0)
"""

DEEP_TREE = r"""
import os


def test_a_tree_deeper_than_a_path_can_name():
    os.chdir(os.environ["HOME"])
    for _ in range(5000):  # 10,000 characters deep: more than PATH_MAX and the recursion limit
        os.mkdir("d")
        os.chdir("d")
    with open("leaf", "w") as file:
        file.write("x")
    os.chmod(".", 0)
"""


@pytest.mark.parametrize("attack", [LOCK_HOME, DEEP_TREE], ids=["locked-home", "deep-tree"])
def test_a_workspace_the_job_made_hard_to_delete_is_still_emptied(attack):
    path = "backend/tests/test_hard_to_delete.py"
    for _ in range(2):
        jobs.run(jobs.visible("M1", {path: attack}, tests=[path]))
    for _ in range(2):
        path = "backend/tests/test_clean.py"
        run = jobs.run(jobs.visible("M1", {path: CLEAN}, tests=[path]))
        assert run.status == "passed", run.output


# What a job prints goes to /work/out, one tmpfs for both slots (16 MB). A job may fill its own
# output file up to the 10 MB file limit; that must not outlive the job.
FLOOD_OUTPUT = r"""
import atexit
import os


def flood():  # after pytest has given the real stdout back
    chunk = b"x" * (1024 * 1024)
    for _ in range(12):
        os.write(1, chunk)


atexit.register(flood)


def test_quiet():
    pass
"""


def test_output_a_job_leaves_behind_does_not_change_the_next_grades():
    path = "backend/tests/test_flood.py"
    for _ in range(2):
        jobs.run(jobs.visible("M1", {path: FLOOD_OUTPUT}, tests=[path]))
    reference = missions.load_mission("M1").reference_files()
    for _ in range(2):
        run = jobs.run(jobs.hidden("M1", reference))
        assert run.status == "passed", run.tests


# --- shared memory and message queues -----------------------------------------------------------
# Docker gives each container one /dev/shm, one message-queue file system and one set of System V
# IPC objects. All of them outlive the processes that made them, and reset() does not see them.

LEAVE_IPC = r"""
import ctypes
import ctypes.util
import os

LIBC = ctypes.CDLL(ctypes.util.find_library("c"), use_errno=True)
KEY, IPC_CREAT = 0x5EED, 0o1000


def test_leave_shared_memory_and_message_queues():
    name = f"left-by-{os.getuid()}"
    try:
        os.close(os.open(f"/dev/shm/{name}", os.O_CREAT | os.O_WRONLY, 0o666))
    except OSError:
        pass
    LIBC.mq_open(f"/{name}".encode(), os.O_CREAT | os.O_RDWR, 0o666, None)
    LIBC.shmget(KEY, 4096, IPC_CREAT | 0o666)  # readable and writable by every later job
    LIBC.semget(KEY, 1, IPC_CREAT | 0o666)
    LIBC.msgget(KEY, IPC_CREAT | 0o666)
"""


def test_shared_memory_and_message_queues_are_not_left_for_the_next_job():
    path = "backend/tests/test_leave_ipc.py"
    for _ in range(2):
        jobs.run(jobs.visible("M1", {path: LEAVE_IPC}, tests=[path]))
    check_nothing_is_left()
