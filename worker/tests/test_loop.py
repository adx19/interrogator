import threading

import psycopg
from conftest import add_job, job_row
from core.queue import Job, PermanentError
from psycopg.rows import TupleRow

from worker.main import run, run_once


def test_one_pass_runs_the_handler_and_marks_the_job_done(
    conn: psycopg.Connection[TupleRow],
) -> None:
    job_id = add_job(conn)
    seen: list[int] = []

    assert run_once(conn, "worker-1", {"ingest": lambda job: seen.append(job.id)})

    assert seen == [job_id]
    assert job_row(conn, job_id)["status"] == "done"


def test_pass_with_nothing_to_do_returns_false(
    conn: psycopg.Connection[TupleRow],
) -> None:
    assert not run_once(conn, "worker-1", {})


def test_unknown_kind_fails_with_no_handler(conn: psycopg.Connection[TupleRow]) -> None:
    job_id = add_job(conn, kind="mystery")

    run_once(conn, "worker-1", {})

    row = job_row(conn, job_id)
    assert (row["status"], row["last_error"], row["attempts"]) == (
        "failed",
        "no handler",
        1,
    )


def test_failing_handler_is_retried_with_backoff_then_failed(
    conn: psycopg.Connection[TupleRow],
) -> None:
    job_id = add_job(conn)

    def broken(job: Job) -> None:
        raise RuntimeError("boom\n  extra detail line")

    for expected_delay in (30, 120):
        run_once(conn, "worker-1", {"ingest": broken})
        row = job_row(conn, job_id)
        assert row["status"] == "queued"
        assert expected_delay - 2 <= row["delay"] <= expected_delay
        assert row["last_error"] == "RuntimeError: boom"
        conn.execute("update app.jobs set run_after = now() where id = %s", (job_id,))

    run_once(conn, "worker-1", {"ingest": broken})

    row = job_row(conn, job_id)
    assert (row["status"], row["attempts"], row["last_error"]) == (
        "failed",
        3,
        "RuntimeError: boom",
    )
    assert "Traceback" not in row["last_error"]


def test_pass_reclaims_a_stale_job_before_claiming(
    conn: psycopg.Connection[TupleRow],
) -> None:
    job_id = add_job(
        conn, status="running", attempts=1, locked_by="crashed", locked_minutes_ago=16
    )

    run_once(conn, "worker-1", {"ingest": lambda job: None})

    row = job_row(conn, job_id)
    assert (row["status"], row["attempts"]) == ("done", 2)


def test_stop_finishes_the_current_job_then_exits(
    conn: psycopg.Connection[TupleRow],
) -> None:
    first_id = add_job(conn)
    second_id = add_job(conn)
    stop = threading.Event()

    def handler(job: Job) -> None:
        stop.set()

    run(conn, "worker-1", {"ingest": handler}, stop)

    assert job_row(conn, first_id)["status"] == "done"
    assert job_row(conn, second_id)["status"] == "queued"


def test_permanent_error_fails_the_job_at_once(
    conn: psycopg.Connection[TupleRow],
) -> None:
    job_id = add_job(conn)

    def hopeless(job: Job) -> None:
        raise PermanentError("cannot succeed")

    run_once(conn, "worker-1", {"ingest": hopeless})

    row = job_row(conn, job_id)
    assert (row["status"], row["attempts"], row["last_error"]) == (
        "failed",
        1,
        "PermanentError: cannot succeed",
    )
