import psycopg
import pytest
from conftest import act_as, one, seed_user

ENQUEUE = "select app.enqueue_ingest(%s)"


def test_owner_can_enqueue_an_ingest_job(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        act_as(conn, a["user_id"])

        job_id = one(conn, ENQUEUE, (a["project_id"],))
        conn.commit()

        row = conn.execute(
            "select kind, payload, status from app.jobs where id = %s", (job_id,)
        ).fetchone()

    assert isinstance(job_id, int)
    assert row == ("ingest", {"project_id": str(a["project_id"])}, "queued")


def test_other_user_cannot_enqueue_my_project(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        b = seed_user(conn)
        act_as(conn, b["user_id"])

        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(ENQUEUE, (a["project_id"],))


def test_enqueue_gives_no_access_to_jobs(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        act_as(conn, a["user_id"])
        one(conn, ENQUEUE, (a["project_id"],))

        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("select count(*) from app.jobs")


def test_anon_cannot_enqueue(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        conn.execute("set local role anon")

        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(ENQUEUE, (a["project_id"],))
