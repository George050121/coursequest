# Mission world

Synthetic content for the CourseQuest missions. Everything here is fictional and written by our
team: ShelfShare is a made-up textbook-exchange app by the made-up company Lumen Labs.

| Folder | What it is | Shown to students? |
|---|---|---|
| `shelfshare/` | The codebase every mission starts from, with its README, architecture notes, logs and a latency dashboard. Contains the M2 bug. | Yes (read-only, except each mission's editable files) |
| `m1/`, `m2/`, `m3/` | One package per mission | Only the brief (`ticket.md` / `brief.md`) |

## A mission package

- `mission.json`: title, expected time, `editable_files`, visible and hidden tests,
  `starts_from` (earlier missions whose reference fix is already applied), `fix_markers` (strings
  from the reference fix, for the mentor-hint guardrail) and the rubric with level descriptions.
- `ticket.md` or `brief.md`: what the student sees.
- `reference/`: the reference solution, as full copies of the files it changes. **Never shown to
  students or sent to the mentor.**
- `hidden_tests/`: on submit, the backend sends them to the test runner, which runs them as a
  separate user against the student's app (`docs/spec.md`, *Test runner*). Only
  `test_mission_content.py` copies them into a workspace, after the other files. **Never shown
  to students.**
- `reviewer_guide.md` (M3): facts and follow-up questions; Rosa picks her follow-up questions
  from it. The M3 review does not read it. **Never shown to students.**

## Checking the content

`backend/tests/test_mission_content.py` builds each mission and checks that the starting code
passes its visible tests, the hidden tests fail on it, and the reference passes everything. It
runs with the other backend tests:

```sh
cd backend && pytest tests/test_mission_content.py
```

To try a mission by hand, run ShelfShare's own tests:

```sh
cd missions/shelfshare && python -m pytest
```
