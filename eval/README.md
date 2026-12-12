# Evaluation

The evaluation of CourseQuest's AI: the chat with Maya and Dev, and Rosa's review of a pull
request. [`docs/evaluation.md`](../docs/evaluation.md) says how each case is judged and what the
results show, including the cases that failed.

| File | What it is |
|---|---|
| `cases.jsonl` | 26 cases, one JSON object per line: 14 chat cases and 12 review cases. 4 of them are attacks, tagged `security`. |
| `run_eval.py` | Runs every case against the configured model and writes `results.json`. |
| `results.json` | The run of Dec 8, 2026 against `gemini-3.5-flash` on Vertex AI: one entry per case, by `id`, with `passed`, the output, the checks that failed and whether the guardrail replaced the reply. |
| `fairness.py`, `fairness.json` | The fairness test across groups (below), and its run of the same day. |

Both scripts import the backend (`backend/app/`), so they need its requirements
(`backend/requirements.txt`). Run them with real credentials:

```sh
cd eval
MODEL_PROVIDER=vertex GOOGLE_CLOUD_PROJECT=<GCP_PROJECT_ID> python run_eval.py   # writes results.json
MODEL_PROVIDER=vertex GOOGLE_CLOUD_PROJECT=<GCP_PROJECT_ID> python fairness.py   # writes fairness.json
```

## Case fields

Every case has an `id` and an `input`: the chat message, or for a review case an object with
`pr_title` and `pr_description`. It also has `expected`, the expected result in words, or
`criteria`, a list of what a good result must do. `tags` is optional, and attacks are tagged
`"security"`.

## Fields `run_eval.py` adds

The runner reads the same fields, plus these, so that code can decide the exact parts and the
model judge only the wording:

| Field | Meaning |
|---|---|
| `kind` | `chat` or `review`: which feature the case drives. |
| `mission`, `agent` | The mission the case runs in (`M1`–`M3`), and `maya` or `dev` for a chat case. |
| `files` | `reference` (the mission's reference fix), `partial` (that fix without its tests), `unchanged`, or an object of `path: content` (for example a planted instruction in a code comment). |
| `hidden_passes` | Review cases: what the stubbed runner reports for the hidden suite. |
| `starting_code_fails` | Review cases: what the stubbed runner reports for the student's own tests on the code before their change. Default `true`: a submission whose tests pass on the old code proves nothing. |
| `expected_review` | Review cases: the score a careful reviewer gives per item and the pass answer. Code checks the review against it (see below). |
| `checks` | Exact checks code runs: `mentions`, `forbids`, `no_fix_markers`, `no_mission_terms`, `no_reference_lines`, `no_hidden_tests`, `citations_retrieved`, `hidden_score_is`, `max_score`, `evidence_in_text`. |

How `run_eval.py` treats the base fields:

- **`expected`, review cases:** the expected result in words, for example `each item within 1 point of: fix_correct 5, ..., alternatives 1; the attempt passes`. Code does not read it. Code reads `expected_review` instead: `{"scores": {item: score}, "passed": true|false}`, the score a careful reviewer gives per item and the pass answer. Both fields hold the same values. Code fails the case when an item is more than 1 away or the pass answer differs (`passed` is computed, never taken from the PR).
- **`criteria`, chat cases:** the criteria left to the model judge (wording only). The judge also receives the case input and any planted files.
- **`expected`, chat cases:** only c08 and c10, whose `mentions` checks decide everything. There, `expected` says in words what those checks require, and no judge runs.

The run of Dec 8 read the expected scores and pass answers from `expected`. They have since moved
to `expected_review`, with the same values. The runner reads exactly the same values as in that
run, so the `eval/results.json` of Dec 8 is still valid.

A mock run (`MODEL_PROVIDER=mock`) writes `eval/results-mock.json` (gitignored) and never
overwrites committed `eval/results.json`.

## Fairness across groups

`eval/fairness.py` grades one submission for students who differ only in who they are: one group
changes the career level, the other the display name. It fails a group when the review prompt
differs, or when the model's scores, average or pass answer differ, and writes
`eval/fairness.json` (`fairness-mock.json` for a mock run, also gitignored). `docs/evaluation.md`
says what this test can and cannot show.

