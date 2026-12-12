# CourseQuest backend

FastAPI + SQLAlchemy. MySQL in Docker, SQLite in the unit tests.

## Run

With Docker, from the repository root:

```sh
cp .env.template .env      # then change the values
docker compose up --build  # API on http://localhost:8000, docs at /docs
```

Without Docker (uses a local SQLite file, `coursequest.db`):

```sh
cd backend
python -m venv .venv
.venv/bin/pip install -r requirements.txt   # Windows: .venv\Scripts\pip
INSTRUCTOR_INVITE_CODE=dev .venv/bin/uvicorn app.main:app --reload
```

## Test and lint

```sh
cd backend
pip install pytest ruff
pytest -q
ruff check .
```

The tests use an in-memory SQLite database and need no credentials.

## API so far

| Method | Path | Who | What |
|---|---|---|---|
| GET | `/api/health` | anyone | Backend and database are up |
| POST | `/api/auth/signup` | anyone | Create an account and sign in. Instructors need the invite code. |
| POST | `/api/auth/login` | anyone | Sign in (sets an HttpOnly session cookie) |
| POST | `/api/auth/logout` | anyone | Sign out |
| GET | `/api/auth/me` | signed in | The current user |
| POST | `/api/courses` | instructor | Create a course; returns its join code |
| GET | `/api/courses` | signed in | Courses I teach, or courses I joined |
| GET | `/api/courses/{id}` | owner or enrolled student | One course (404 for anyone else) |
| POST | `/api/courses/join` | student | Join a course with its code |
| GET | `/api/missions` | signed in | M1–M3 with expected time and rubric |
| POST | `/api/courses/{id}/materials` | owner instructor | Upload a PDF, Markdown or text file; it is chunked and embedded |
| GET | `/api/courses/{id}/materials` | owner instructor | Uploaded files with chunk counts |
| POST | `/api/courses/{id}/skills/suggest` | owner instructor | The model suggests skills, each citing a chunk |
| GET | `/api/courses/{id}/skills` | owner, or enrolled student | Skills (students see confirmed ones only) |
| POST | `/api/courses/{id}/skills` | owner instructor | Add a skill by hand |
| PATCH | `/api/courses/{id}/skills/{skill_id}` | owner instructor | Confirm, reject, rename or map to a rubric skill |
| GET | `/api/courses/{id}/dashboard` | enrolled student | Missions (with `locked` until M2 passes for M3), confirmed skills, level and promotion progress; 404 otherwise |
| POST | `/api/courses/{id}/missions/{key}/attempts` | enrolled student | Start a mission (201), or get my attempt in progress (200). A new attempt keeps the files of my last one. M3 opens after M2 is passed (409 before) |
| GET | `/api/attempts/{id}` | its student, or the course's instructor | The attempt: brief, file list, test runs, reviews |
| GET | `/api/attempts/{id}/files?path=` | its student | One file of the mission codebase, my version if I saved one. M3 shows only its `readable_files` |
| PUT | `/api/attempts/{id}/files` | its student | Save an editable file (at most 100 KB). Other files: 403; a submitted attempt: 409 |
| POST | `/api/attempts/{id}/run-tests` | its student | Run the visible tests in the test runner and save the run. One at a time (409); runner missing, busy or silent: 503 |
| POST | `/api/attempts/{id}/submit` | its student | Save the PR text, run the hidden tests and the student's tests on the starting code, then the AI review. Not `in_progress` (and no review to retry): 409; runner or model down: 503 |
| POST | `/api/attempts/{id}/design-review` | its student (M3) | Add the proposal or an answer; Rosa asks at most three follow-ups |
| POST | `/api/attempts/{id}/design-review/finish` | its student (M3) | End the conversation and review what the student wrote |
| POST | `/api/reviews/{id}/flags` | the reviewed student | Flag a review to the instructor, with a reason. A second open flag: 409 |
| GET | `/api/courses/{id}/promotion` | enrolled student | Promotion status and the skill-evidence table |
| GET | `/api/courses/{id}/attempts` | owner instructor | Every attempt, newest first; `?status=`, `?needs_human_review=`, `?flagged=` |
| POST | `/api/attempts/{id}/instructor-review` | owner instructor | Score a `needs_human_review` attempt by hand; saved with `model` = `instructor` |
| POST | `/api/reviews/{id}/overrides` | owner instructor | Change one score with a reason; pass/fail re-runs |
| PATCH | `/api/flags/{id}` | owner instructor | Mark a flag open or resolved |

The review (`app/grading.py`) asks the model for one score per `review` rubric item with a quote,
then checks it: every item exactly once, the quote word for word in the graded text (PR text,
the student's diff and the runs), `evidence` null only at score 1, and `revisit` citing only
retrieved chunks. The `hidden_tests` item is scored by code from the runner's result. One failed
check gets a retry with the problem named; after that the attempt is `needs_human_review`. Pass
or fail comes from `app/pass_rule.py`, and the promotion (dashboard, `promotion`, and after an
override) comes from `app/scoring.py`.
| POST | `/api/attempts/{id}/chat` | its student | Ask Maya (mentor) or Dev (teammate). Read-only tools, at most 5 calls; literal searches; 60 s deadline; 10 messages/minute (429); fix-marker and mission-code guardrails; 503 when the model is down |

The request and response shapes of the attempt routes are in docs/spec.md (*Attempt request and
response shapes*). A student never reads the reference fixes, the hidden tests or the fix
markers: the workspace is the ShelfShare base, earlier missions' fixes and the student's files
(`workspace_files` in `app/missions.py`).

The dashboard reads each mission's best attempt: the passed attempt with the highest review
average, or the highest-average attempt until one passes (ties go to the latest submitted).
Its item scores, after any instructor override, give the mission's `best_score`, the skill
levels (the rounded mean of the items tagged with that skill, half values up; `null` with no
score yet) and the promotion progress (the mean of the 16 items, at least 3.5, none below 2,
all three missions passed). Pass or fail is re-run on the overridden scores
(`app/pass_rule.py`).

### Existing database migration

New databases get `skills.rubric_skill` and `DATETIME(6)` timestamp columns from `create_all`.
Before upgrading an existing database, apply these once, in this order:

- `migrations/2026_11_25_add_rubric_skill.sql`. Existing `mission_id` values are intentionally
  preserved because there is no reliable automatic mapping from a mission to one of the six
  rubric skill tags; existing skills need to be retagged by an instructor.
- `migrations/2026_12_01_datetime_fsp6.sql`. Without it, MySQL keeps the timestamps at
  `DATETIME(0)`, which rounds them to the whole second.

The model is chosen by `MODEL_PROVIDER`: `vertex` (Gemini 3.5 Flash and `text-embedding-005` on
Vertex AI's global endpoint, credentials from the VM's service account) or `mock` (the default; word-hash
embeddings, no text generation). Tests replace it with a fake (`tests/conftest.py`).

A material upload passes one 90 s budget to the model (`app/routers/materials.py`): each
embedding request's timeout is cut to the time left (`app/ai.py`), so a 400-chunk file answers
503 within nginx's 120 s instead of a 504.

Tests run in the test runner (`runner/`), through the volume `runner_jobs` both containers mount:
`RUNNER_JOBS_DIR` is its path in the backend (`/runner-jobs` in `docker-compose.yml`).
`app/runner.py` describes the hand-over (`job.json`, `started`, `result.json`). Without
`RUNNER_JOBS_DIR`, for example when the backend runs on its own, Run tests answers 503 "The test
runner is not available"; tests use a fake runner in a temporary folder (`tests/test_attempts.py`).

## Layout

- `app/models.py`: all tables (users, courses, enrollments, materials, material_chunks, skills,
  missions, attempts, reviews, overrides, flags)
- `app/deps.py`: the signed-in user and role checks used by every protected route
- `app/security.py`: password hashing (scrypt), session tokens, join codes
- `app/routers/`: one file per group of routes
- `app/missions.py`: the mission packages in `missions/`, and the workspace built from them
- `app/runner.py`: hands test runs to the test runner and waits for the result
- `app/seed.py`: the three missions, inserted at start-up

Tables are created at start-up with `create_all`, which adds missing tables but does not change
existing ones. Until there is data to keep, reset with `docker compose down -v`.
