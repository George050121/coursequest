# Runner benchmarks

How many Run tests the sandboxed runner can serve, how long students wait for a slot, and what
happens past its limit. The first measurements found that most of every run's time went into
compiling Python's standard library again. One line in `runner/Dockerfile` fixed that. Each run
now takes 0.32 s instead of 0.85 s, and the runner serves 2.2 to 2.8 times as many runs per second.

## What is measured

`runner_load.py` hands jobs over through the jobs volume exactly as the backend does
(`backend/app/runner.py`): write `job.json`, wait up to 30 s for the runner to claim it, then wait
for `result.json`. It runs in the `runner-tests` container against the real runner, with the
same limits as production: no network, read-only root, 1 CPU, 1 GB, 2 slots.

- **wait**: from `job.json` to the runner's `started` file. This is the time spent queued for a slot.
- **service**: from `started` to `result.json`. Unpacking the files, running pytest, reading the report.
- **total**: wait + service, which is what a student waits for.
- **busy**: no slot within 30 s. The backend would answer 503.

Times come from the files' modification times, so the script's own polling adds nothing. All
runs are M1, with the same job the backend builds:
- **visible**: the starting code's visible tests (pytest with FastAPI's test client);
- **hidden**: the reference fix against the hidden tests (the app under uvicorn, then pytest).

Two scenarios:

- **closed**: C students, each pressing Run tests again the moment the last result comes back,
  for 45 s after a 1 s warm-up. This gives the runner's throughput when it is never idle. Jobs that
  straddle the window's edges are not counted, so throughput is slightly understated.
- **burst**: N students press Run tests at the same instant, as when a lab section starts a mission.

Machine: Apple M4 Pro with Docker Desktop (Linux VM with 12 CPUs and 8 GB). The runner container
is capped at 1 CPU and 1 GB, as in `docker-compose.yml`, so the host's size matters little. Each
row is one run. Percentiles are nearest-rank. Raw output: `results-2026-12.jsonl`.

## The finding: every process compiled the standard library

With 1 student, a visible run took 0.85 s, though its tests take a fraction of that. A run starts
several Python processes:
- short `jobtool.py` steps that unpack the files, read the report and, after the result is
  written, empty the slot;
- pytest;
- for hidden runs, the app under uvicorn.

The official `python:3.12-slim` image deletes the standard library's `.pyc` files to save space.
In the runner the root file system is read-only and `PYTHONDONTWRITEBYTECODE` is set, so nothing
could cache the compiled code. Every one of those processes compiled `json`, `asyncio`, `email`,
`sqlite3` and the rest from source again, on every run. `site-packages` was already compiled,
which is why the cost hid in the standard library.

`startup.py` times a process importing what each step needs, inside the image, with the runner's limits:

| Process | As shipped | Standard library precompiled |
|---|---|---|
| a jobtool step | 58 ms | 14 ms |
| pytest + FastAPI test client | 372 ms | 142 ms |
| uvicorn + a FastAPI app | 333 ms | 116 ms |

The fix is `RUN python -m compileall -q -j 0 /usr/local/lib/python3.12` at build time. The cost
is 28 MB of image (233 MB to 261 MB), which the slim image had saved.
`test_the_python_a_job_imports_is_compiled_ahead_of_time` in `runner/tests` fails if a new
base image or Dockerfile change loses it. It fails on the old image and passes on the new one.

## Results

Closed loop, M1 visible runs:

| Students | Throughput before → after | Wait p50 before → after | Total p50 before → after |
|---|---|---|---|
| 1 | 1.07 → 2.40 runs/s | 0.04 → 0.08 s | 0.89 → 0.40 s |
| 2 | 0.98 → 2.56 runs/s | 0.41 → 0.11 s | 1.93 → 0.76 s |
| 4 | 0.93 → 2.51 runs/s | 2.37 → 0.88 s | 3.88 → 1.52 s |
| 8 | 0.84 → 2.40 runs/s | 6.18 → 2.44 s | 7.67 → 3.09 s |

With one student, the wait is only the runner's 0.1 s poll for new jobs.

Bursts:

| Burst | Before | After |
|---|---|---|
| 30 visible at once | all served; the last result at 28.6 s, wait p95 26.7 s | all served; the last at 12.2 s, wait p95 11.1 s |
| 30 hidden at once | 20 served; 10 busy after 30 s | all served; the last at 15.5 s |
| 70 visible at once | | all served; the last at 27.4 s |
| 60 hidden at once | | 58 served; 2 busy |
| 80 hidden at once | | 56 served; 24 busy |

No run in any scenario lost its result or got a wrong grade. Past capacity, the extra students got
"busy", never a false fail.

The local sandbox suite (`runner/tests`) also went from 67 s to 41 s.

## What the numbers say

- **The runner is CPU-bound, not slot-bound.** Throughput is flat from 2 to 8 students (about 2.5
  runs/s). With both slots busy, a visible run takes 0.65 s instead of 0.32 s: the two slots
  share one CPU. A third slot would make each run slower and add no throughput. More CPU would
  help; see "Next".
- **The 30 s claim timeout sets the burst capacity.** About throughput × 30 s students can press
  Run tests at once and all be served:
  - about 70 visible or about 57 hidden runs now;
  - about 30 visible or 19 hidden before.
  The measured bursts match: 58 of 60 hidden runs were served, and 20 of 30 before.
- **Past capacity, students wait 30 s and then get a 503.** The backend could see the queue and
  answer at once, with a `Retry-After`, instead of after half a minute.

## Next

- **More CPU, safely.**
  - Raising `cpus` on the one container would keep both slots in one cgroup, where a CPU-hungry job
    slows the other slot's grading (a noisy neighbour).
  - The plan is one slot per container, each with its own CPU, and with different job uids per
    container. `RLIMIT_NPROC` counts processes per uid across containers, so a fork bomb in one
    container could otherwise starve another.
- **Admission control in the backend:**
  - a bound on queued runs, derived from the measured throughput;
  - an immediate 503 with `Retry-After`;
  - the same bound for Submit.

## Reproduce

From the repository root, with Docker. The `bench` helper keeps everything in its own Compose
project, `coursequest-bench`, so the last line removes only the bench's runner and volume, never a
CourseQuest stack or database you run from the same folder:

```sh
bench() { docker compose -p coursequest-bench -f docker-compose.yml -f runner/tests/compose.yml "$@"; }
bench build runner runner-tests
bench up -d --wait runner

bench run --rm runner-tests python bench/runner_load.py closed --clients 4 --seconds 45
bench run --rm runner-tests python bench/runner_load.py burst --jobs 30 --kind hidden

docker run --rm --read-only --network none --cpus 1 \
    -v "$PWD/bench/startup.py:/startup.py:ro" coursequest-bench-runner python /startup.py

bench down --volumes
```

`runner_load.py --check` exits with 1 unless every job got a slot and passed. The Sandbox workflow
uses it for a 10-student burst on every pull request, so the script cannot rot. That run checks
only that nothing failed. Its timings mean little: a hosted runner ran each job about three times
slower than the machine above, and they vary from run to run. 10 jobs keep the last one well
inside the 30 s claim timeout there.
