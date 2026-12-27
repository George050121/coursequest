# The test runner (COU-27): runs students' ShelfShare code and the hidden tests, with no network.
# docker-compose.yml starts it locked down (read-only, no capabilities but SETUID, SETGID and
# KILL, one tmpfs per job user). See runner/README.md.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

COPY requirements.txt /opt/runner/requirements.txt
RUN pip install --no-cache-dir -r /opt/runner/requirements.txt

# The python image deletes the standard library's bytecode, and at run time the root file system
# is read-only and jobs run with PYTHONDONTWRITEBYTECODE. Without this, every process of every
# job compiles json, asyncio, email and the rest from source again: a jobtool step took 58 ms
# instead of 14, and pytest with FastAPI 372 ms instead of 142 (bench/README.md).
RUN python -m compileall -q -j 0 /usr/local/lib/python3.12

# Two job slots. Each has a student (runs the student's code), a grader (runs the hidden tests)
# and a group the two share for the app's database and socket. The uids and gids must match the
# tmpfs mounts in docker-compose.yml.
RUN set -eux; \
    for n in 1 2; do \
      groupadd --gid 4300$n job$n; \
      useradd --uid 4100$n --user-group --groups job$n --home-dir /work/s$n --no-create-home \
        --shell /usr/sbin/nologin student$n; \
      useradd --uid 4200$n --user-group --groups job$n --home-dir /work/g$n --no-create-home \
        --shell /usr/sbin/nologin grader$n; \
      mkdir -p /work/s$n /work/g$n /work/d$n; \
    done; \
    mkdir -p /work/out

# The jobs volume sits in a folder only root can enter, so job users cannot reach it. The volume
# itself belongs to the backend's user (10001), as in backend/Dockerfile.
RUN install -d -m 0700 /srv/private && install -d -o 10001 -g 10001 -m 0770 /srv/private/jobs

COPY supervisor.py jobtool.py grader_conftest.py /opt/runner/
RUN python -m compileall -q /opt/runner

CMD ["python", "-I", "-B", "/opt/runner/supervisor.py"]
