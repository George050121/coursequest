# Image for runner/tests: the backend's dependencies and pytest, run as the backend's user
# (10001), so jobs are handed over with the same rights as in production. Build context: the
# repository root (runner/tests/compose.yml).
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

COPY backend/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt pytest==8.3.4 \
    && useradd --create-home --uid 10001 tester \
    && install -d -o tester -g tester -m 0770 /runner-jobs

USER tester
