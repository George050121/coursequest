"""End-to-end smoke test: one request path through the whole stack, nginx to the sandbox and back.

    docker compose up -d --build --wait
    INSTRUCTOR_INVITE_CODE=... python e2e/smoke.py http://127.0.0.1:8080

An instructor signs up and creates a course. A student joins it, starts M1 and presses Run tests:
nginx forwards the request to the backend, the backend hands the job to the runner through the
jobs volume, and the runner runs the visible tests in the sandbox. The starting code must pass.
The student then saves a file with a syntax error, and the next run must come back as an error.

Standard library only, so it runs on any Python 3.12 without installing anything.
"""

import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.request
from http.cookiejar import CookieJar

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8080").rstrip("/")
INVITE = os.environ.get("INSTRUCTOR_INVITE_CODE", "")
LISTINGS = "backend/routes/listings.py"


class Client:
    """A browser stand-in: keeps its session cookie between requests."""

    def __init__(self) -> None:
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()))

    def call(self, method: str, path: str, body: dict | None = None, timeout: float = 30) -> dict:
        data = json.dumps(body).encode() if body is not None else None
        request = urllib.request.Request(BASE + path, data=data, method=method)
        request.add_header("Content-Type", "application/json")
        try:
            with self.opener.open(request, timeout=timeout) as response:
                return json.loads(response.read() or b"null")
        except urllib.error.HTTPError as error:
            raise SystemExit(f"{method} {path} -> {error.code}: {error.read().decode()[:500]}") from None


def wait_for_health(deadline_seconds: float = 120) -> None:
    deadline = time.monotonic() + deadline_seconds
    while True:
        try:
            with urllib.request.urlopen(BASE + "/api/health", timeout=5) as response:
                if json.loads(response.read()).get("ok"):
                    return
        except (OSError, ValueError):
            pass
        if time.monotonic() > deadline:
            raise SystemExit(f"{BASE}/api/health did not answer ok in {deadline_seconds:.0f} s")
        time.sleep(2)


def signup(client: Client, role: str) -> None:
    body = {
        "email": f"smoke-{role}-{secrets.token_hex(4)}@example.com",
        "display_name": f"Smoke {role}",
        "password": secrets.token_urlsafe(16),
        "role": role,
    }
    if role == "instructor":
        body["invite_code"] = INVITE
    client.call("POST", "/api/auth/signup", body)


def run_tests(student: Client, attempt_id: int) -> dict:
    started = time.monotonic()
    run = student.call("POST", f"/api/attempts/{attempt_id}/run-tests", timeout=120)
    took = time.monotonic() - started
    print(f"  run: {run['status']}, {len(run['tests'])} tests, {run['duration_ms']} ms in the runner, "
          f"{took:.1f} s end to end")
    return run


def main() -> int:
    if not INVITE:
        raise SystemExit("Set INSTRUCTOR_INVITE_CODE to the value the backend was started with.")
    wait_for_health()
    print(f"{BASE}: healthy")

    instructor = Client()
    signup(instructor, "instructor")
    course = instructor.call("POST", "/api/courses", {"title": "Smoke test"})
    print(f"course {course['id']} created")

    student = Client()
    signup(student, "student")
    student.call("POST", "/api/courses/join", {"join_code": course["join_code"]})
    attempt = student.call("POST", f"/api/courses/{course['id']}/missions/M1/attempts")
    print(f"student joined and started M1 (attempt {attempt['id']})")

    print("Run tests on the starting code:")
    run = run_tests(student, attempt["id"])
    if run["status"] != "passed" or not run["tests"]:
        raise SystemExit(f"expected the starting code to pass its visible tests:\n{run.get('output')}")

    print("Run tests after saving a syntax error:")
    student.call("PUT", f"/api/attempts/{attempt['id']}/files", {"path": LISTINGS, "content": "def (:\n"})
    run = run_tests(student, attempt["id"])
    if run["status"] != "error" or "SyntaxError" not in (run.get("output") or ""):
        raise SystemExit(f"expected an error run with a SyntaxError, got {run['status']}")

    print("smoke test passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
