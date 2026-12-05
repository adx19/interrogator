"""Worker loop: reclaims stale jobs, claims one, runs its handler, records the result.

Run: python -m worker   (needs DATABASE_URL; Ctrl+C or SIGTERM stops it after the current job)
"""

import os
import signal
import socket
import threading
from collections.abc import Callable
from types import FrameType

import psycopg
from core.queue import Job, PermanentError, claim, complete, describe, fail, reclaim
from psycopg.rows import TupleRow

from worker.deletion import delete_account, delete_upload
from worker.ingest import ingest

IDLE_SECONDS = 3

Handler = Callable[[Job], None]

# Kind of job -> function that does it.
HANDLERS: dict[str, Handler] = {
    "ingest": ingest,
    "delete_upload": delete_upload,
    "delete_account": delete_account,
}


def run_once(
    conn: psycopg.Connection[TupleRow], worker_id: str, handlers: dict[str, Handler]
) -> bool:
    """One pass; returns False when there was no job to run."""
    reclaim(conn)
    job = claim(conn, worker_id)
    if job is None:
        return False
    handler = handlers.get(job.kind)
    if handler is None:
        # Retrying can't help, so the job fails at once.
        fail(conn, job, worker_id, "no handler", retry=False)
        return True
    try:
        handler(job)
    except Exception as error:  # noqa: BLE001 - any handler error is a failed attempt
        permanent = isinstance(error, PermanentError)
        fail(conn, job, worker_id, describe(error), retry=not permanent)
    else:
        complete(conn, job, worker_id)
    return True


def run(
    conn: psycopg.Connection[TupleRow],
    worker_id: str,
    handlers: dict[str, Handler],
    stop: threading.Event,
) -> None:
    while not stop.is_set():
        if not run_once(conn, worker_id, handlers):
            stop.wait(IDLE_SECONDS)


def main() -> int:
    stop = threading.Event()

    def request_stop(signum: int, frame: FrameType | None) -> None:
        stop.set()

    signal.signal(signal.SIGINT, request_stop)
    signal.signal(signal.SIGTERM, request_stop)
    worker_id = f"{socket.gethostname()}:{os.getpid()}"
    with psycopg.connect(
        os.environ["DATABASE_URL"], autocommit=True, connect_timeout=5
    ) as conn:
        run(conn, worker_id, HANDLERS, stop)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
