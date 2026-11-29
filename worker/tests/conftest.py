import os
import uuid
from collections.abc import Iterator
from typing import Any

import psycopg
import pytest
from db.migrate import apply_local_shim, apply_migrations
from psycopg import sql
from psycopg.conninfo import make_conninfo
from psycopg.rows import TupleRow


@pytest.fixture(scope="session")
def database_url() -> Iterator[str]:
    """A fresh migrated database for the worker tests, dropped afterwards."""
    admin_url = os.environ["DATABASE_URL"]
    name = f"test_{uuid.uuid4().hex}"
    with psycopg.connect(admin_url, autocommit=True) as conn:
        conn.execute(sql.SQL("create database {}").format(sql.Identifier(name)))
    url = make_conninfo(admin_url, dbname=name)
    try:
        apply_local_shim(url)
        apply_migrations(url)
        yield url
    finally:
        with psycopg.connect(admin_url, autocommit=True) as conn:
            conn.execute(
                sql.SQL("drop database {} with (force)").format(sql.Identifier(name))
            )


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
