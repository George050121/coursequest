"""How long a Python process takes to start and import what a job step needs, inside the runner
image. Each job starts several of these (bench/README.md), so this is time every run pays.

Run it in the runner image with the runner's limits, so nothing can write bytecode. With the image
built as in bench/README.md ("Reproduce"):

    docker run --rm --read-only --network none --cpus 1 \
        -v "$PWD/bench/startup.py:/startup.py:ro" coursequest-bench-runner python /startup.py
"""

import statistics
import subprocess
import sys
import time

CASES = {
    "a jobtool step (its imports)": "import argparse, json, os, resource, signal, sqlite3, sys, pathlib",
    "pytest + FastAPI test client": "import pytest, fastapi, fastapi.testclient",
    "uvicorn + a FastAPI app": "import uvicorn, fastapi, sqlite3, email.parser",
}
RUNS = 21


def main() -> None:
    for name, imports in CASES.items():
        times = []
        for _ in range(RUNS):
            start = time.perf_counter()
            subprocess.run([sys.executable, "-I", "-c", imports], check=True)  # noqa: S603
            times.append((time.perf_counter() - start) * 1000)
        print(f"{name:30} median {statistics.median(times):4.0f} ms over {RUNS} runs")


if __name__ == "__main__":
    main()
