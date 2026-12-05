"""Lists deletion jobs that failed all their retries, so a deletion request never stays
undone without anyone knowing. Run it with the worker's settings:

    docker compose exec worker python -m worker.failed_deletions

It prints the job id, kind, attempts and the error type (never the payload, which holds a
user id) and exits 1 if there are any, 0 if not.
"""

from dataclasses import dataclass
from datetime import datetime

import psycopg
from psycopg.rows import TupleRow

from worker.db import connect


@dataclass(frozen=True)
class FailedJob:
    id: int
    kind: str
    attempts: int
    last_error: str
    created_at: datetime


def failed_deletions(conn: psycopg.Connection[TupleRow]) -> list[FailedJob]:
    rows = conn.execute(
        "select id, kind, attempts, coalesce(last_error, ''), created_at"
        " from app.jobs where kind in ('delete_account', 'delete_upload')"
        " and status = 'failed' order by id"
    ).fetchall()
    return [FailedJob(*row) for row in rows]


def main() -> int:
    with connect() as conn:
        failed = failed_deletions(conn)
    if not failed:
        print("No failed deletions.")
        return 0
    print(f"{len(failed)} deletion job(s) failed all their retries:")
    for job in failed:
        error = job.last_error.split(":", 1)[0]
        print(
            f"  job {job.id}  {job.kind}  attempts={job.attempts}"
            f"  error={error}  created={job.created_at:%Y-%m-%d %H:%M}"
        )
    print("Fix the cause, then set the job back to 'queued' to retry it.")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
