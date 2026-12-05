import logging

import psycopg
import pytest
from conftest import add_job
from core.queue import Job
from psycopg.rows import TupleRow

from worker.failed_deletions import failed_deletions, main
from worker.main import run_once


def boom(job: Job) -> None:
    raise RuntimeError("storage said no")


def test_a_deletion_that_fails_for_good_is_logged_loudly(
    conn: psycopg.Connection[TupleRow], caplog: pytest.LogCaptureFixture
) -> None:
    job_id = add_job(conn, kind="delete_account", attempts=2)  # claim makes it the 3rd

    with caplog.at_level(logging.WARNING):
        run_once(conn, "w", {"delete_account": boom})

    record = next(r for r in caplog.records if "FAILED FOR GOOD" in r.getMessage())
    assert record.levelno == logging.ERROR
    assert f"job={job_id}" in record.getMessage()
    assert "kind=delete_account" in record.getMessage()
    assert "storage said no" not in caplog.text  # never the error text itself


def test_an_early_failure_that_will_be_retried_is_not_logged_as_final(
    conn: psycopg.Connection[TupleRow], caplog: pytest.LogCaptureFixture
) -> None:
    add_job(conn, kind="delete_account", attempts=0)

    with caplog.at_level(logging.WARNING):
        run_once(conn, "w", {"delete_account": boom})

    assert "FAILED FOR GOOD" not in caplog.text


def test_other_kinds_do_not_use_the_deletion_alarm(
    conn: psycopg.Connection[TupleRow], caplog: pytest.LogCaptureFixture
) -> None:
    add_job(conn, kind="ingest", attempts=2)

    with caplog.at_level(logging.WARNING):
        run_once(conn, "w", {"ingest": boom})

    assert "FAILED FOR GOOD" not in caplog.text


def test_the_report_lists_failed_deletions_only(
    conn: psycopg.Connection[TupleRow],
) -> None:
    bad_account = add_job(conn, kind="delete_account", status="failed", attempts=3)
    bad_upload = add_job(conn, kind="delete_upload", status="failed", attempts=3)
    add_job(conn, kind="delete_account", status="done")
    add_job(conn, kind="delete_account", status="queued")
    add_job(conn, kind="ingest", status="failed", attempts=3)

    found = failed_deletions(conn)

    assert [(j.id, j.kind) for j in found] == [
        (bad_account, "delete_account"),
        (bad_upload, "delete_upload"),
    ]
    assert all(j.attempts == 3 for j in found)


def test_the_report_prints_ids_and_error_types_and_exits_1_when_there_are_some(
    conn: psycopg.Connection[TupleRow],
    capsys: pytest.CaptureFixture[str],
    monkeypatch: pytest.MonkeyPatch,
    database_url: str,
) -> None:
    monkeypatch.setenv("DATABASE_URL", database_url)
    job_id = add_job(conn, kind="delete_account", status="failed", attempts=3)
    conn.execute(
        "update app.jobs set last_error = 'IngestError: could not delete' where id = %s",
        (job_id,),
    )

    code = main()

    out = capsys.readouterr().out
    assert code == 1
    assert "delete_account" in out and str(job_id) in out
    assert "IngestError" in out
    assert "user_id" not in out  # the payload is never printed


def test_the_report_exits_0_when_every_deletion_went_through(
    conn: psycopg.Connection[TupleRow],
    capsys: pytest.CaptureFixture[str],
    monkeypatch: pytest.MonkeyPatch,
    database_url: str,
) -> None:
    monkeypatch.setenv("DATABASE_URL", database_url)
    add_job(conn, kind="delete_account", status="done")

    assert main() == 0
    assert "No failed deletions" in capsys.readouterr().out
