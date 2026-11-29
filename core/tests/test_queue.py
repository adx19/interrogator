import psycopg
from conftest import add_job, job_row
from psycopg.rows import TupleRow

from core.queue import claim, complete, reclaim


def test_claim_marks_the_job_running(conn: psycopg.Connection[TupleRow]) -> None:
    job_id = add_job(conn, payload='{"project_id": "p1"}')

    job = claim(conn, "worker-1")

    assert job is not None
    assert (job.id, job.kind, job.payload, job.attempts) == (
        job_id,
        "ingest",
        {"project_id": "p1"},
        1,
    )
    row = job_row(conn, job_id)
    assert (row["status"], row["locked_by"], row["attempts"]) == (
        "running",
        "worker-1",
        1,
    )
    assert row["locked_at"] is not None


def test_concurrent_claims_get_different_jobs(
    conn: psycopg.Connection[TupleRow], database_url: str
) -> None:
    first_id = add_job(conn)
    second_id = add_job(conn)

    # The first worker's claim is still uncommitted, so its row stays locked.
    with psycopg.connect(database_url) as holding:
        first = claim(holding, "worker-1")
        second = claim(conn, "worker-2")
        holding.commit()

    assert first is not None and second is not None
    assert {first.id, second.id} == {first_id, second_id}
    assert claim(conn, "worker-3") is None


def test_job_scheduled_for_later_is_not_claimed(
    conn: psycopg.Connection[TupleRow],
) -> None:
    add_job(conn, run_after_hours=1)

    assert claim(conn, "worker-1") is None


def test_complete_marks_done_and_clears_the_lock(
    conn: psycopg.Connection[TupleRow],
) -> None:
    add_job(conn)
    job = claim(conn, "worker-1")
    assert job is not None

    complete(conn, job, "worker-1")

    row = job_row(conn, job.id)
    assert (row["status"], row["locked_at"], row["locked_by"]) == ("done", None, None)


def test_stale_running_job_is_reclaimed(conn: psycopg.Connection[TupleRow]) -> None:
    stale_id = add_job(
        conn,
        status="running",
        attempts=1,
        locked_by="crashed",
        locked_minutes_ago=16,
    )
    fresh_id = add_job(
        conn,
        status="running",
        attempts=1,
        locked_by="alive",
        locked_minutes_ago=5,
    )

    assert reclaim(conn) == 1

    stale = job_row(conn, stale_id)
    assert (stale["status"], stale["attempts"], stale["locked_by"]) == (
        "queued",
        1,
        None,
    )
    assert job_row(conn, fresh_id)["status"] == "running"


def test_stale_job_on_its_last_attempt_is_marked_failed(
    conn: psycopg.Connection[TupleRow],
) -> None:
    job_id = add_job(
        conn,
        status="running",
        attempts=3,
        locked_by="crashed",
        locked_minutes_ago=16,
    )

    assert reclaim(conn) == 1

    row = job_row(conn, job_id)
    assert (row["status"], row["last_error"], row["locked_at"]) == (
        "failed",
        "worker stopped mid-job",
        None,
    )
