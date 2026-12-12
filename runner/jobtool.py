"""Small steps the supervisor runs as one of a job's users (a student or a grader), never as root.

The supervisor keeps no capability to read or write other users' files (no CAP_DAC_OVERRIDE, no
CAP_CHOWN), so it cannot unpack, read or clean a job user's folder itself. It starts this script
as that user instead, with `python -I -B`, so nothing from the job's folders is imported:

    jobtool.py unpack DEST            write the files given on stdin as JSON {path: content}
    jobtool.py schema DATABASE SQL    create a SQLite database from a schema file
    jobtool.py read PATH LIMIT        print the first LIMIT bytes of a file (nothing if missing)
    jobtool.py wipe FOLDER            delete everything inside FOLDER; exit 1 if anything is left
    jobtool.py killall                SIGKILL every other process of this user
    jobtool.py exec [limits] -- CMD   set the job's limits, then replace this process with CMD
"""

import argparse
import json
import os
import resource
import signal
import sqlite3
import sys
from pathlib import Path, PurePosixPath


def safe_path(root: Path, path: str) -> Path:
    """root/path, or ValueError for an absolute path, '..', a drive letter or a NUL byte."""
    rel = PurePosixPath(path.replace("\\", "/"))
    if not path or "\0" in path or rel.is_absolute() or ".." in rel.parts or ":" in rel.parts[0]:
        raise ValueError(f"invalid path: {path!r}")
    return root.joinpath(*rel.parts)


def unpack(dest: str) -> None:
    root = Path(dest)
    files = json.load(sys.stdin)
    for path, content in files.items():
        target = safe_path(root, path)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")


def schema(database: str, sql_file: str) -> None:
    connection = sqlite3.connect(database)
    try:
        connection.executescript(Path(sql_file).read_text(encoding="utf-8"))
    finally:
        connection.close()
    # SQLite creates files as 0644 whatever the umask allows; the grader must write rows too.
    os.chmod(database, 0o660)


def read(path: str, limit: str) -> None:
    try:
        with open(path, "rb") as file:
            sys.stdout.buffer.write(file.read(int(limit)))
    except FileNotFoundError:
        pass


def wipe(folder: str) -> None:
    # First make every folder writable (a job may have taken its own rights away), then delete
    # bottom-up. os.walk does not follow symbolic links, so this stays inside the folder.
    for parent, folders, _ in os.walk(folder):
        for name in folders:
            path = os.path.join(parent, name)
            if not os.path.islink(path):
                os.chmod(path, 0o700)
    for parent, folders, files in os.walk(folder, topdown=False):
        for name in files:
            os.unlink(os.path.join(parent, name))
        for name in folders:
            path = os.path.join(parent, name)
            if os.path.islink(path):
                os.unlink(path)
            else:
                os.rmdir(path)
    if os.listdir(folder):
        sys.exit(1)


def killall() -> None:
    # On Linux, kill(-1) reaches every process this user may signal, except the caller. That
    # includes processes that left their process group with setsid().
    try:
        os.kill(-1, signal.SIGKILL)
    except ProcessLookupError:
        pass


def run(argv: list[str]) -> None:
    parser = argparse.ArgumentParser(prog="jobtool.py exec")
    parser.add_argument("--cwd", required=True)
    parser.add_argument("--memory", type=int, required=True, help="bytes of address space")
    parser.add_argument("--processes", type=int, required=True)
    parser.add_argument("--file-size", type=int, required=True, help="bytes per written file")
    parser.add_argument("--cpu-seconds", type=int, required=True)
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args(argv)
    command = args.command[1:] if args.command[:1] == ["--"] else args.command
    if not command:
        parser.error("no command")

    for limit, value in (
        (resource.RLIMIT_AS, args.memory),
        (resource.RLIMIT_NPROC, args.processes),
        (resource.RLIMIT_FSIZE, args.file_size),
        (resource.RLIMIT_CPU, args.cpu_seconds),
        (resource.RLIMIT_NOFILE, 256),
        (resource.RLIMIT_CORE, 0),
    ):
        resource.setrlimit(limit, (value, value))
    # If the container runs out of memory, the kernel kills job processes before the supervisor.
    # Raising one's own score needs no rights. A job can lower it again only as far as where it
    # started, the supervisor's 0: going below needs CAP_SYS_RESOURCE, which nothing here has.
    with open("/proc/self/oom_score_adj", "w") as file:
        file.write("1000")
    os.makedirs(os.environ["TMPDIR"], exist_ok=True)
    os.chdir(args.cwd)
    os.execv(command[0], command)  # noqa: S606  (the job's own command, as an argument list)


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    step, args = sys.argv[1], sys.argv[2:]
    if step == "exec":
        run(args)
        return
    steps = {"unpack": unpack, "schema": schema, "read": read, "wipe": wipe, "killall": killall}
    if step not in steps:
        sys.exit(f"unknown step {step!r}")
    steps[step](*args)


if __name__ == "__main__":
    main()
