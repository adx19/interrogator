"""Worker loop: reclaims stale jobs, claims one, runs its handler, records the result.

Run: python -m worker   (needs DATABASE_URL; Ctrl+C or SIGTERM stops it after the current job)
"""

import logging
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

logger = logging.getLogger(__name__)

IDLE_SECONDS = 3
# Waits after a lost database connection; the last one repeats until it works again.
RECONNECT_SECONDS = (1, 2, 5, 10, 30)
# The loop's connection. Keepalives make a connection that the network silently dropped
# (a sleeping laptop, a pooler restart) fail within about a minute instead of hanging.
CONNECT_OPTIONS: dict[str, int | bool] = {
    "autocommit": True,
    "connect_timeout": 5,
    "keepalives": 1,
    "keepalives_idle": 30,
    "keepalives_interval": 10,
    "keepalives_count": 3,
}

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


def connect() -> psycopg.Connection[TupleRow]:
    conn: psycopg.Connection[TupleRow] = psycopg.connect(
        os.environ["DATABASE_URL"],
        **CONNECT_OPTIONS,  # type: ignore[arg-type]
    )
    return conn


def serve(
    connect_to: Callable[[], psycopg.Connection[TupleRow]],
    worker_id: str,
    handlers: dict[str, Handler],
    stop: threading.Event,
) -> None:
    """Runs the loop, and when the database connection is lost (a dropped network, a
    restarted pooler) closes it and opens a new one, waiting a little longer each time it
    fails. Only the error type is logged: messages can carry connection details. A job that
    was running when the connection dropped is picked up again by reclaim()."""
    conn: psycopg.Connection[TupleRow] | None = None
    failures = 0
    while not stop.is_set():
        try:
            if conn is None:
                conn = connect_to()
            if not run_once(conn, worker_id, handlers):
                stop.wait(IDLE_SECONDS)
            failures = 0
        except (psycopg.OperationalError, psycopg.InterfaceError) as error:
            logger.warning("database connection lost: %s", type(error).__name__)
            if conn is not None:
                try:
                    conn.close()
                except psycopg.Error:
                    pass
                conn = None
            stop.wait(RECONNECT_SECONDS[min(failures, len(RECONNECT_SECONDS) - 1)])
            failures += 1
    if conn is not None:
        conn.close()


def main() -> int:
    stop = threading.Event()

    def request_stop(signum: int, frame: FrameType | None) -> None:
        stop.set()

    signal.signal(signal.SIGINT, request_stop)
    signal.signal(signal.SIGTERM, request_stop)
    worker_id = f"{socket.gethostname()}:{os.getpid()}"
    serve(connect, worker_id, HANDLERS, stop)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
