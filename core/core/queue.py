"""Job queue on app.jobs, used by the worker over a direct Postgres connection.

Each function is one statement, so on an autocommit connection each is one short
transaction: a claimed job is processed outside any lock.
"""

from dataclasses import dataclass
from typing import Any

import psycopg
from psycopg.rows import TupleRow

# Delay before the next attempt, by the number of attempts made so far.
BACKOFF_SECONDS = (30, 120, 480)


class PermanentError(Exception):
    """Raised by a handler when retrying can't help: the job fails at once."""


@dataclass(frozen=True)
class Job:
    id: int
    kind: str
    payload: dict[str, Any]
    attempts: int
    max_attempts: int


def claim(conn: psycopg.Connection[TupleRow], worker_id: str) -> Job | None:
    """Takes the job that has waited longest, skipping rows another worker holds."""
    row = conn.execute(
        "update app.jobs set status = 'running', locked_at = now(), locked_by = %s,"
        " attempts = attempts + 1"
        " where id = (select id from app.jobs"
        "   where status = 'queued' and run_after <= now()"
        "   order by run_after limit 1 for update skip locked)"
        " returning id, kind, payload, attempts, max_attempts",
        (worker_id,),
    ).fetchone()
    return Job(*row) if row else None


def complete(conn: psycopg.Connection[TupleRow], job: Job, worker_id: str) -> None:
    conn.execute(
        "update app.jobs set status = 'done', locked_at = null, locked_by = null"
        " where id = %s and status = 'running' and locked_by = %s",
        (job.id, worker_id),
    )


def fail(
    conn: psycopg.Connection[TupleRow],
    job: Job,
    worker_id: str,
    error: str,
    *,
    retry: bool = True,
) -> None:
    """Queues the job again after a backoff, or marks it failed after its last attempt."""
    delay = BACKOFF_SECONDS[min(job.attempts, len(BACKOFF_SECONDS)) - 1]
    conn.execute(
        "update app.jobs set"
        " status = case when %(retry)s and attempts < max_attempts"
        "   then 'queued' else 'failed' end,"
        " run_after = case when %(retry)s and attempts < max_attempts"
        "   then now() + make_interval(secs => %(delay)s) else run_after end,"
        " locked_at = null, locked_by = null, last_error = %(error)s"
        " where id = %(id)s and status = 'running' and locked_by = %(worker_id)s",
        {
            "retry": retry,
            "delay": delay,
            "error": error,
            "id": job.id,
            "worker_id": worker_id,
        },
    )


def reclaim(conn: psycopg.Connection[TupleRow]) -> int:
    """Requeues jobs left running by a crashed worker; returns how many it touched."""
    cur = conn.execute(
        "update app.jobs set"
        " status = case when attempts < max_attempts then 'queued' else 'failed' end,"
        " last_error = case when attempts < max_attempts then last_error"
        "   else 'worker stopped mid-job' end,"
        " locked_at = null, locked_by = null"
        " where status = 'running' and locked_at < now() - interval '15 minutes'"
    )
    return cur.rowcount


def describe(error: BaseException) -> str:
    """The error type and the first line of its message, never a stack trace."""
    lines = str(error).splitlines()
    message = lines[0][:200] if lines else ""
    return f"{type(error).__name__}: {message}" if message else type(error).__name__
