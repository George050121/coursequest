# Test runner

The container that runs students' code: the visible tests (Run tests), and on submit the hidden
tests and the student's tests on the starting code. The backend never runs student code. The
rules are in `docs/spec.md`, *Test runner*; this file says how the code meets them.

## How a job runs

The runner has no network. The backend hands it jobs through the volume `runner_jobs`
(`backend/app/runner.py`):

1. The backend writes `<job id>/job.json`.
2. When one of the two slots is free, `supervisor.py` writes `<job id>/started` and runs the job.
3. It writes `<job id>/result.json`, a test run in the spec's shape. The backend reads it and
   deletes the folder.

Each kind of job:

| Kind | What runs | As | Output back |
|---|---|---|---|
| `visible` | pytest on the mission's visible tests, in the student's workspace | `studentN` | yes, cut to 20,000 characters |
| `starting_code` | pytest on the student's test files, on the starting code | `studentN` | yes |
| `hidden` | the student's app under Uvicorn, on a Unix socket | `studentN` | no |
| | the hidden tests with `grader_conftest.py`, calling the app over the socket | `graderN` | |

In a hidden run the result comes from the grader's JUnit report. Student code cannot write that
report, read the hidden tests, or reach the grader's process, so `os._exit(0)`, patching pytest
or writing a fake report changes nothing.

## Users and folders

Slot N (1 or 2) has its own users, and each folder is its own tmpfs (`docker-compose.yml`):

| Folder | Owner | Holds |
|---|---|---|
| `/work/sN` | `studentN` (41001, 41002) | the workspace (`ws/`), the visible run's report, `tmp/` |
| `/work/gN` | `graderN` (42001, 42002) | the hidden tests, the grader's conftest and its report |
| `/work/dN` | root, group `jobN` (43001, 43002) | the app's SQLite file and socket, shared by `studentN` and `graderN` |
| `/work/out` | root | what each job printed |
| `/srv/private/jobs` | the backend's user (10001) | the jobs volume, inside a folder only root can enter |

The supervisor runs as root but keeps only `SETUID`, `SETGID` and `KILL`. It cannot read or write
the job users' files, so it runs `jobtool.py` as the right user to unpack files, read a report
or empty a folder. It joins the backend's group (10001) for the jobs volume, and never passes
that group on to a job.

## Limits

- **Container:** no network, read-only root file system, 1 CPU, 1 GB of memory, 256 processes.
  No shared memory and no message queues: `ipc: none` leaves out `/dev/shm`, and sysctls set
  POSIX message queues and System V shared memory, semaphores and message queues to zero. They
  would outlive a job and be open to the next one, and nothing a job needs uses them. A job can
  create files only in its own folder.
- **Each job process** (set by `jobtool.py exec`): 512 MB of address space, 64 processes per
  user, 10 MB per written file, CPU time a little over the job's time limit. Its OOM score is
  raised to 1000, so the kernel kills job processes before the supervisor. A job can set its own
  score back to 0, the supervisor's, but not below (`docs/threat-model.md`, R5).
- **Each job:** 30 s of wall-clock time (60 s for a hidden run). At the limit its process group
  and its main process are killed, and the run is `timeout`. Killing the pid as well matters: a
  job can move its main process into another process group, and every wait is bounded.
- **After each job:** every process of the slot's users is killed (`kill(-1)` as that user, so
  processes that left the group go too), what the job printed is deleted from `/work/out`, and
  the users' folders are emptied. Emptying gives back the rights a job took away (even
  `chmod 0` on its home) and walks one folder at a time with `chdir`, so a tree deeper than
  `PATH_MAX` is emptied too.
- **Fail closed:** if a slot still cannot be cleaned, the supervisor takes no more jobs, lets the
  running ones finish, and exits. Docker restarts the container (`restart: unless-stopped`) with
  every tmpfs empty, so no job ever starts in a dirty slot and no slot is silently lost.
- **Health:** the supervisor touches `/work/out/alive` every second while its loop runs and no
  slot is stuck in a job; the container's healthcheck reads it.

## Tests

`tests/` checks the real container from the outside, handing jobs over as the backend does. From
the repository root:

```sh
docker compose -f docker-compose.yml -f runner/tests/compose.yml run --rm --build runner-tests
```

It starts only the runner and the test container, and takes about a minute. The R numbers are
the threats in `docs/threat-model.md`.

- **The missions:** the reference solutions pass every hidden test, and the starting code fails
  them.
- **Faking a pass (R2):**
  - In a hidden run, these change nothing: a fake report, overwriting the grader's conftest,
    patching pytest, and `os._exit(0)`.
  - In a visible run the student can rewrite the report after pytest. What the runner takes from
    it is bounded: an entity bomb is refused, and a flood of cases is cut to 1,000 names of at
    most 500 characters.
- **Reading or touching what it should not (R1, R3, R4):**
  - The app cannot read the hidden tests, the jobs, another slot or `/work/out`.
  - Walking the whole file system, the only folder where it can create a file is its own. It
    cannot make shared memory or a message queue of any kind.
  - While the hidden tests run, it cannot look into the grader or the supervisor (their memory,
    environment, open files or folders), or kill them.
  - There is no network: no IPv4 or IPv6 route, no metadata server, no DNS, nothing on local
    ports.
  - There is no secret in the environment, and no mission package, `.env` or Docker socket in
    the container.
- **Rights and limits (R1, R5):**
  - A job cannot become root, a grader or the backend's user, and cannot join other groups.
  - It cannot raise its limits, rank below the supervisor for the OOM killer, or run a file it
    wrote.
  - Memory, processes and file size are limited.
  - An endless loop and a fork bomb are stopped and leave nothing behind.
  - A full workspace is emptied for the next job.
- **No job can take a slot away or change other students' grades (R4, R5).** Each attack runs
  twice, once per slot, and the runner must still run the next jobs:
  - a main process that leaves its process group and sleeps still times out on time;
  - a home folder locked with `chmod 0`, and a tree 5,000 folders deep, are still emptied;
  - 10 MB of output left in `/work/out` does not turn the next hidden run into an error;
  - shared memory, semaphores and message queues left with mode 0666 are not there for the
    next job.

## Debugging

The supervisor logs one line per job (`docker compose logs runner`). What a running job prints,
including the app and grader output of a hidden run, is in `/work/out` until the job ends:

```sh
docker compose exec runner ls /work/out
```

## Files

- `supervisor.py`: takes jobs, runs them in the two slots, writes the results
- `jobtool.py`: the steps the supervisor runs as a job user, and the limits for job processes
- `grader_conftest.py`: the `client` and `add_listing` fixtures for the hidden tests, over HTTP
- `Dockerfile`, `requirements.txt`: Python 3.12 with what ShelfShare needs; the job users
- `tests/`: the checks above, with their own image and compose file
