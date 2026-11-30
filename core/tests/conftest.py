import os
from collections.abc import Iterator
from typing import Any

import psycopg
import pytest
from db.testing import migrated_database
from psycopg.rows import TupleRow


@pytest.fixture(scope="session")
def database_url() -> Iterator[str]:
    """A fresh migrated database for the core tests, dropped afterwards."""
    with migrated_database() as url:
        yield url


@pytest.fixture
def conn(database_url: str) -> Iterator[psycopg.Connection[TupleRow]]:
    """An autocommit connection on an empty jobs table, as the worker uses it."""
    with psycopg.connect(database_url, autocommit=True) as conn:
        conn.execute("delete from app.jobs")
        yield conn


def add_job(
    conn: psycopg.Connection[TupleRow],
    *,
    kind: str = "ingest",
    payload: str = "{}",
    status: str = "queued",
    attempts: int = 0,
    locked_by: str | None = None,
    locked_minutes_ago: int | None = None,
    run_after_hours: int = 0,
) -> int:
    row = conn.execute(
        "insert into app.jobs (kind, payload, status, attempts, locked_by, locked_at,"
        " run_after) values (%s, %s, %s, %s, %s, now() - make_interval(mins => %s),"
        " now() + make_interval(hours => %s)) returning id",
        (
            kind,
            payload,
            status,
            attempts,
            locked_by,
            locked_minutes_ago,
            run_after_hours,
        ),
    ).fetchone()
    assert row is not None
    return int(row[0])


def job_row(conn: psycopg.Connection[TupleRow], job_id: int) -> dict[str, Any]:
    cur = conn.execute(
        "select status, attempts, locked_at, locked_by, last_error,"
        " extract(epoch from run_after - now())::int as delay"
        " from app.jobs where id = %s",
        (job_id,),
    )
    row = cur.fetchone()
    assert row is not None and cur.description is not None
    return {
        column.name: value for column, value in zip(cur.description, row, strict=True)
    }


def live_tests_enabled() -> bool:
    """Live Gemini tests make real calls: they run only when asked for, never in CI."""
    return os.environ.get("RUN_LIVE_TESTS") == "1" and bool(
        os.environ.get("GEMINI_API_KEY")
    )


live = pytest.mark.skipif(
    not live_tests_enabled(), reason="set RUN_LIVE_TESTS=1 and GEMINI_API_KEY to run"
)
