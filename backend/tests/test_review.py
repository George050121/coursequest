"""The AI review, flags, overrides and promotion (COU-29)."""

import json

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.runner import get_runner

M2_REVIEW_KEYS = ["failing_test_first", "root_cause", "log_evidence", "clear_handoff", "alternatives"]
M3_REVIEW_KEYS = ["measured", "alternatives", "tradeoffs", "follow_ups", "verification"]
PR_TEXT = "Fixed the offset and added ORDER BY created_at DESC."


def review_answer(
    scores: dict[str, int], evidence: str = PR_TEXT, revisit: list[dict] | None = None
) -> str:
    return json.dumps(
        {
            "items": [
                {
                    "key": key,
                    "score": score,
                    "evidence": None if score == 1 else evidence,
                    "comment": "" if score == 5 else "Needs work.",
                }
                for key, score in scores.items()
            ],
            "revisit": revisit or [],
        }
    )


def all_five() -> dict[str, int]:
    return {key: 5 for key in M2_REVIEW_KEYS}


class StubRunner:
    """Answers every job as the runner would: the hidden suite all passing, or failing."""

    def __init__(self, hidden_passes: bool = True) -> None:
        self.hidden_passes = hidden_passes
        self.jobs: list[dict] = []

    def run(self, job: dict) -> dict:
        self.jobs.append(job)
        if job["kind"] == "hidden":
            count = max(1, len(job.get("hidden_tests", {})) or 4)
            outcome = "passed" if self.hidden_passes else "failed"
            cases = [{"name": f"hidden::test_{i}", "outcome": outcome} for i in range(count)]
            return {
                "status": "passed" if self.hidden_passes else "failed",
                "duration_ms": 1200,
                "ran_at": "2026-12-01T09:00:00Z",
                "tests": cases,
                "output": None,
            }
        if job["kind"] == "starting_code":
            return {
                "status": "failed",
                "duration_ms": 800,
                "ran_at": "2026-12-01T09:00:01Z",
                "tests": [{"name": "backend/tests/test_search.py::test_pages", "outcome": "failed"}],
                "output": "1 failed",
            }
        return {
            "status": "passed",
            "duration_ms": 900,
            "ran_at": "2026-12-01T09:00:02Z",
            "tests": [{"name": "backend/tests/test_search.py::test_pages", "outcome": "passed"}],
            "output": "1 passed",
        }


@pytest.fixture()
def stub_runner() -> StubRunner:
    runner = StubRunner()
    app.dependency_overrides[get_runner] = lambda: runner
    yield runner
    app.dependency_overrides.pop(get_runner, None)


@pytest.fixture()
def course(make_client):
    prof = make_client("prof@uni.edu", "instructor")
    created = prof.post("/api/courses", json={"title": "CS 639"}).json()
    sam = make_client("sam@uni.edu")
    assert sam.post("/api/courses/join", json={"join_code": created["join_code"]}).status_code == 200
    return {"id": created["id"], "prof": prof, "sam": sam, "code": created["join_code"]}


def start(client: TestClient, course_id: int, key: str = "M2") -> dict:
    response = client.post(f"/api/courses/{course_id}/missions/{key}/attempts")
    assert response.status_code in (200, 201), response.text
    return response.json()


def submit(client: TestClient, attempt_id: int, title: str = "Fix pagination") -> object:
    return client.post(
        f"/api/attempts/{attempt_id}/submit", json={"pr_title": title, "pr_description": PR_TEXT}
    )


# --- submitting ---------------------------------------------------------------------------------


def test_a_passing_submit_saves_the_review_and_the_attempt_passes(course, stub_runner, fake_model):
    attempt = start(course["sam"], course["id"])
    fake_model.answers.append(review_answer(all_five()))
    response = submit(course["sam"], attempt["id"])
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "passed"
    assert body["test_results"]["hidden"]["status"] == "passed"
    [review] = body["reviews"]
    assert review["passed"] is True and review["average"] == 5.0
    assert review["model"] == settings.chat_model  # the model that was configured, not a fixed name
    assert review["revisit"] == [] and review["flag"] is None
    items = {item["key"]: item for item in review["items"]}
    assert {key: item["score"] for key, item in items.items()} == {**all_five(), "fix_correct": 5}
    assert items["fix_correct"]["evidence"] is None  # scored by code, so nothing to quote
    assert items["root_cause"]["evidence"] == PR_TEXT and items["root_cause"]["override"] is None
    assert stub_runner.jobs[0]["kind"] == "hidden"
    assert stub_runner.jobs[0]["hidden_tests"]


def test_failing_hidden_tests_cannot_pass(course, stub_runner, fake_model):
    stub_runner.hidden_passes = False
    attempt = start(course["sam"], course["id"])
    fake_model.answers.append(review_answer(all_five()))
    body = submit(course["sam"], attempt["id"]).json()
    assert body["status"] == "changes_requested"
    scores = {item["key"]: item["score"] for item in body["reviews"][0]["items"]}
    assert scores["fix_correct"] == 1


def test_the_attempt_is_submitted_only_once(course, stub_runner, fake_model):
    attempt = start(course["sam"], course["id"])
    fake_model.answers.append(review_answer(all_five()))
    assert submit(course["sam"], attempt["id"]).status_code == 200
    again = submit(course["sam"], attempt["id"])
    assert again.status_code == 409


def test_a_quote_outside_the_graded_text_is_retried_then_needs_a_person(course, stub_runner, fake_model):
    attempt = start(course["sam"], course["id"])
    fake_model.answers += [
        review_answer(all_five(), evidence="a quote that is not in the pull request"),
        review_answer(all_five(), evidence="still not in the text"),
    ]
    body = submit(course["sam"], attempt["id"]).json()
    assert body["status"] == "needs_human_review"
    assert body["reviews"] == []
    # The retry prompt names the item that failed.
    assert "root_cause" in fake_model.prompts[1][1] or "not in the graded text" in fake_model.prompts[1][1]


def test_null_evidence_is_allowed_only_at_score_one(course, stub_runner, fake_model):
    attempt = start(course["sam"], course["id"])
    answer = json.loads(review_answer(all_five()))
    answer["items"][0]["evidence"] = None  # score 5 with no quote
    fake_model.answers += [json.dumps(answer), review_answer(all_five())]
    body = submit(course["sam"], attempt["id"]).json()
    assert body["reviews"]  # the retry was accepted
    assert body["status"] == "passed"


def test_a_busy_model_leaves_the_attempt_submitted_for_the_retry(
    course, stub_runner, fake_model, monkeypatch
):
    attempt = start(course["sam"], course["id"])

    def unavailable(system: str, prompt: str, schema: object) -> str:
        from app.ai import ModelUnavailable

        raise ModelUnavailable("timeout")

    monkeypatch.setattr(fake_model, "generate_json", unavailable)
    response = submit(course["sam"], attempt["id"])
    assert response.status_code == 503
    assert "Rosa is busy" in response.json()["detail"]
    body = course["sam"].get(f"/api/attempts/{attempt['id']}").json()
    assert body["status"] == "submitted" and body["reviews"] == []

    # "Ask Rosa again" sends the same pull request once Rosa answers.
    monkeypatch.undo()
    fake_model.answers.append(review_answer(all_five()))
    again = submit(course["sam"], attempt["id"])
    assert again.status_code == 200, again.text
    assert again.json()["status"] == "passed"


NOTES_MD = (
    b"# Week 8: Pagination\n\n"
    b"LIMIT and OFFSET return one page of rows. Always add ORDER BY with a unique column.\n"
)


def test_the_review_saves_the_passages_to_revisit(course, stub_runner, fake_model):
    uploaded = course["prof"].post(
        f"/api/courses/{course['id']}/materials",
        files={"file": ("week-8-notes.md", NOTES_MD, "text/markdown")},
    )
    assert uploaded.status_code == 201, uploaded.text
    attempt = start(course["sam"], course["id"])
    fake_model.answers.append(
        review_answer(all_five(), revisit=[{"chunk_id": 1, "why": "the OFFSET rule"}])
    )
    [review] = submit(course["sam"], attempt["id"]).json()["reviews"]

    [citation] = review["revisit"]
    assert citation["chunk_id"] == 1 and citation["why"] == "the OFFSET rule"
    assert citation["filename"] == "week-8-notes.md" and citation["locator"] == "§1"
    assert "LIMIT and OFFSET return one page of rows" in citation["excerpt"]

    # Saved on the review, so a reload still shows where to look.
    [again] = course["sam"].get(f"/api/attempts/{attempt['id']}").json()["reviews"]
    assert again["revisit"] == review["revisit"]


# --- flags, the instructor list, overrides, promotion --------------------------------------------


def test_a_flag_reaches_the_instructors_list_and_can_be_resolved(course, stub_runner, fake_model):
    attempt = start(course["sam"], course["id"])
    fake_model.answers.append(review_answer(all_five()))
    review = submit(course["sam"], attempt["id"]).json()["reviews"][0]
    flagged = course["sam"].post(f"/api/reviews/{review['id']}/flags", json={"reason": "the quote is off"})
    assert flagged.status_code == 201, flagged.text
    twice = course["sam"].post(f"/api/reviews/{review['id']}/flags", json={"reason": "again"})
    assert twice.status_code == 409

    listed = course["prof"].get(f"/api/courses/{course['id']}/attempts", params={"flagged": "true"})
    assert listed.status_code == 200
    assert [row["id"] for row in listed.json()] == [attempt["id"]]
    assert listed.json()[0]["flagged"] is True

    # A reload still shows the flag, so a second try is explained by the 409.
    [shown] = course["sam"].get(f"/api/attempts/{attempt['id']}").json()["reviews"]
    assert shown["flag"]["reason"] == "the quote is off" and shown["flag"]["status"] == "open"

    flag_id = flagged.json()["id"]
    # The instructor reads the same review, with the flag's id to resolve it from screen 8.
    [seen] = course["prof"].get(f"/api/attempts/{attempt['id']}").json()["reviews"]
    assert seen["flag"]["id"] == flag_id
    resolved = course["prof"].patch(f"/api/flags/{flag_id}", json={"status": "resolved"})
    assert resolved.json()["status"] == "resolved"
    [again] = course["sam"].get(f"/api/attempts/{attempt['id']}").json()["reviews"]
    assert again["flag"]["status"] == "resolved"
    assert course["sam"].patch(f"/api/flags/{flag_id}", json={"status": "resolved"}).status_code == 403
    as_student = course["sam"].post(
        f"/api/reviews/{review['id']}/overrides", json={"item": "root_cause", "score": 5, "reason": "x"}
    )
    assert as_student.status_code == 403


def test_an_override_changes_the_score_and_re_runs_pass_fail(course, stub_runner, fake_model):
    attempt = start(course["sam"], course["id"])
    scores = {key: 3 for key in M2_REVIEW_KEYS}
    scores["root_cause"] = 1
    scores["clear_handoff"] = 1
    fake_model.answers.append(review_answer(scores, evidence="Fixed the offset"))
    review = submit(course["sam"], attempt["id"]).json()["reviews"][0]
    assert review["passed"] is False

    overridden = course["prof"].post(
        f"/api/reviews/{review['id']}/overrides",
        json={"item": "root_cause", "score": 5, "reason": "the PR explains both causes"},
    )
    assert overridden.status_code == 200, overridden.text
    changed = overridden.json()
    assert changed["passed"] is True
    items = {item["key"]: item for item in changed["items"]}
    assert items["root_cause"]["score"] == 5
    assert items["root_cause"]["override"]["old_score"] == 1
    assert items["root_cause"]["override"]["reason"] == "the PR explains both causes"
    assert items["root_cause"]["override"]["created_at"]
    assert items["clear_handoff"]["score"] == 1 and items["clear_handoff"]["override"] is None

    # The student sees the same scores and the reason, and the average matches the items.
    body = course["sam"].get(f"/api/attempts/{attempt['id']}").json()
    assert body["status"] == "passed"
    [shown] = body["reviews"]
    assert shown["average"] == pytest.approx(
        sum(item["score"] for item in shown["items"]) / len(shown["items"])
    )
    shown_items = {item["key"]: item for item in shown["items"]}
    assert shown_items["root_cause"]["score"] == 5
    assert shown_items["root_cause"]["override"]["reason"] == "the PR explains both causes"


def test_the_instructor_scores_a_needs_human_review_attempt_by_hand(course, stub_runner, fake_model):
    attempt = start(course["sam"], course["id"])
    fake_model.answers += ["{}", "{}"]  # invalid both times
    body = submit(course["sam"], attempt["id"]).json()
    assert body["status"] == "needs_human_review"

    items = [{"key": key, "score": 5, "comment": ""} for key in M2_REVIEW_KEYS + ["fix_correct"]]
    scored = course["prof"].post(f"/api/attempts/{attempt['id']}/instructor-review", json={"items": items})
    assert scored.status_code == 200, scored.text
    assert scored.json()["passed"] is True
    as_student = course["sam"].post(
        f"/api/attempts/{attempt['id']}/instructor-review", json={"items": items}
    )
    assert as_student.status_code == 403
    shortened = course["prof"].post(
        f"/api/attempts/{attempt['id']}/instructor-review", json={"items": items[:2]}
    )
    assert shortened.status_code == 409  # already reviewed


def test_promotion_reports_progress_and_the_skill_evidence(course, stub_runner, fake_model):
    attempt = start(course["sam"], course["id"])
    fake_model.answers.append(review_answer(all_five()))
    submit(course["sam"], attempt["id"])
    promotion = course["sam"].get(f"/api/courses/{course['id']}/promotion")
    assert promotion.status_code == 200, promotion.text
    body = promotion.json()
    assert body["passed_missions"] == 1 and body["total_missions"] == 3
    assert body["eligible"] is False
    assert body["rubric_items_scored"] == 6 and body["rubric_items_total"] == 16
    assert body["average_score"] == 5.0
    assert body["skills"] == []  # no confirmed skill yet
    assert course["prof"].get(f"/api/courses/{course['id']}/promotion").status_code == 403
    assert course["sam"].get("/api/courses/9999/promotion").status_code == 404


# --- the M3 design review ------------------------------------------------------------------------


def test_the_design_review_asks_three_questions_then_reviews_the_conversation(
    course, stub_runner, fake_model
):
    m2 = start(course["sam"], course["id"], "M2")
    fake_model.answers.append(review_answer(all_five()))
    assert submit(course["sam"], m2["id"]).json()["status"] == "passed"
    m3 = start(course["sam"], course["id"], "M3")

    questions = []
    for number in range(3):
        fake_model.answers.append(json.dumps({"question": f"What about the cache at step {number}?"}))
        response = course["sam"].post(
            f"/api/attempts/{m3['id']}/design-review",
            json={"message": f"Proposal step {number}: index the title column."},
        )
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["question"] == f"What about the cache at step {number}?"
        assert body["done"] is False
        questions.append(body)

    fake_model.answers.append(review_answer({key: 5 for key in M3_REVIEW_KEYS}, evidence="Proposal step 0"))
    finished = course["sam"].post(f"/api/attempts/{m3['id']}/design-review/finish")
    assert finished.status_code == 200, finished.text
    assert finished.json()["reviews"][0]["passed"] is True


def _open_m3(course, fake_model) -> dict:
    m2 = start(course["sam"], course["id"], "M2")
    fake_model.answers.append(review_answer(all_five()))
    assert submit(course["sam"], m2["id"]).json()["status"] == "passed"
    return start(course["sam"], course["id"], "M3")


def test_the_attempt_shows_the_design_review_so_far(course, stub_runner, fake_model):
    m3 = _open_m3(course, fake_model)
    assert m3["conversation"] == [] and m3["follow_ups_left"] == 3

    fake_model.answers.append(json.dumps({"question": "Where do the numbers come from?"}))
    sent = course["sam"].post(f"/api/attempts/{m3['id']}/design-review", json={"message": "My proposal."})
    assert sent.json()["follow_ups_left"] == 2

    # A reload shows the conversation and how many follow-ups are left.
    again = course["sam"].get(f"/api/attempts/{m3['id']}").json()
    assert again["conversation"] == [
        {"role": "student", "content": "My proposal."},
        {"role": "rosa", "content": "Where do the numbers come from?"},
    ]
    assert again["follow_ups_left"] == 2
    # A mission without a design review has neither.
    m2 = course["sam"].get(f"/api/attempts/{m3['id'] - 1}").json()
    assert m2["mission_key"] == "M2" and m2["conversation"] == [] and m2["follow_ups_left"] is None


def test_a_busy_rosa_keeps_the_message_out_so_it_can_be_sent_again(course, stub_runner, fake_model):
    from app.ai import ModelUnavailable

    m3 = _open_m3(course, fake_model)
    url = f"/api/attempts/{m3['id']}/design-review"
    fake_model.answers.append(ModelUnavailable("timeout"))
    busy = course["sam"].post(url, json={"message": "My proposal."})
    assert busy.status_code == 503
    assert "send it again" in busy.json()["detail"]
    assert course["sam"].get(f"/api/attempts/{m3['id']}").json()["conversation"] == []

    # An answer that is not the JSON asked for is treated the same way, not as a server error.
    fake_model.answers.append("not json")
    assert course["sam"].post(url, json={"message": "My proposal."}).status_code == 503

    # So is an empty question: it must not end the review with follow-ups left, because a reload
    # decides done from follow_ups_left and would show the field again.
    fake_model.answers.append(json.dumps({"question": "  "}))
    empty = course["sam"].post(url, json={"message": "My proposal."})
    assert empty.status_code == 503
    attempt = course["sam"].get(f"/api/attempts/{m3['id']}").json()
    assert attempt["conversation"] == [] and attempt["follow_ups_left"] == 3

    fake_model.answers.append(json.dumps({"question": "Why that index?"}))
    assert course["sam"].post(url, json={"message": "My proposal."}).status_code == 200
    turns = course["sam"].get(f"/api/attempts/{m3['id']}").json()["conversation"]
    assert [turn["content"] for turn in turns] == ["My proposal.", "Why that index?"]


def test_finishing_can_be_retried_after_rosa_was_busy(course, stub_runner, fake_model):
    from app.ai import ModelUnavailable

    m3 = _open_m3(course, fake_model)
    fake_model.answers.append(json.dumps({"question": "Why that index?"}))
    course["sam"].post(f"/api/attempts/{m3['id']}/design-review", json={"message": "Proposal step 0."})

    fake_model.answers.append(ModelUnavailable("timeout"))
    busy = course["sam"].post(f"/api/attempts/{m3['id']}/design-review/finish")
    assert busy.status_code == 503
    assert "design review is saved" in busy.json()["detail"]
    waiting = course["sam"].get(f"/api/attempts/{m3['id']}").json()
    assert waiting["status"] == "submitted" and waiting["reviews"] == []
    # It cannot change while it waits for the review.
    more = course["sam"].post(f"/api/attempts/{m3['id']}/design-review", json={"message": "More."})
    assert more.status_code == 409

    fake_model.answers.append(review_answer({key: 5 for key in M3_REVIEW_KEYS}, evidence="Proposal step 0"))
    finished = course["sam"].post(f"/api/attempts/{m3['id']}/design-review/finish")
    assert finished.status_code == 200, finished.text
    assert finished.json()["reviews"][0]["passed"] is True
    # Once reviewed, it cannot be finished again.
    assert course["sam"].post(f"/api/attempts/{m3['id']}/design-review/finish").status_code == 409
