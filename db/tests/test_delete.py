import uuid
from typing import Any

import psycopg
import pytest
from conftest import act_as, one, seed_user

OWNED = [
    "projects",
    "chunks",
    "bugfix_tasks",
    "interview_sessions",
    "questions",
    "answers",
    "evaluations",
]


def counts(conn: psycopg.Connection[Any], user_id: uuid.UUID) -> dict[str, int]:
    return {
        table: one(
            conn, f"select count(*) from app.{table} where owner_id = %s", (user_id,)
        )
        for table in OWNED
    }


def add_job(
    conn: psycopg.Connection[Any], kind: str, payload: str, status: str = "done"
) -> None:
    conn.execute(
        "insert into app.jobs (kind, payload, status) values (%s, %s, %s)",
        (kind, payload, status),
    )


def jobs(conn: psycopg.Connection[Any], kind: str) -> list[tuple[str, dict[str, Any]]]:
    return conn.execute(
        "select status, payload from app.jobs where kind = %s order by id", (kind,)
    ).fetchall()


def test_delete_project_removes_everything_made_from_it(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        user = seed_user(conn)
        other = seed_user(conn)
        before_other = counts(conn, other["user_id"])
        act_as(conn, user["user_id"])

        deleted = one(conn, "select app.delete_project(%s)", (user["project_id"],))

        assert deleted is True
        conn.execute("reset role")
        assert set(counts(conn, user["user_id"]).values()) == {0}
        assert counts(conn, other["user_id"]) == before_other


def test_delete_project_removes_its_finished_and_queued_jobs_but_not_a_running_one(
    db_url: str,
) -> None:
    with psycopg.connect(db_url) as conn:
        user = seed_user(conn)
        other = seed_user(conn)
        mine = f'{{"project_id": "{user["project_id"]}"}}'
        theirs = f'{{"project_id": "{other["project_id"]}"}}'
        for status in ("queued", "done", "failed", "running"):
            add_job(conn, "ingest", mine, status)
        add_job(conn, "ingest", theirs, "queued")
        conn.commit()
        act_as(conn, user["user_id"])

        conn.execute("select app.delete_project(%s)", (user["project_id"],))

        conn.execute("reset role")
        left = [
            (status, payload["project_id"])
            for status, payload in jobs(conn, "ingest")
            if payload.get("project_id")
            in (str(user["project_id"]), str(other["project_id"]))
        ]
        assert ("running", str(user["project_id"])) in left  # the worker still holds it
        assert ("queued", str(other["project_id"])) in left
        assert [s for s, p in left if p == str(user["project_id"])] == ["running"]


def test_a_zip_project_queues_its_upload_for_deletion(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        user = seed_user(conn)
        path = f"{user['user_id']}/{uuid.uuid4()}.zip"
        conn.execute(
            "update app.projects set source_type = 'zip', source_url = null,"
            " storage_path = %s where id = %s",
            (path, user["project_id"]),
        )
        conn.commit()
        act_as(conn, user["user_id"])

        conn.execute("select app.delete_project(%s)", (user["project_id"],))

        conn.execute("reset role")
        queued = [
            p for s, p in jobs(conn, "delete_upload") if p["storage_path"] == path
        ]
        assert len(queued) == 1


def test_a_github_project_queues_no_upload_deletion(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        user = seed_user(conn)
        before = len(jobs(conn, "delete_upload"))
        act_as(conn, user["user_id"])

        conn.execute("select app.delete_project(%s)", (user["project_id"],))

        conn.execute("reset role")
        assert len(jobs(conn, "delete_upload")) == before


def test_another_users_project_is_not_deleted(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        b = seed_user(conn)
        before = counts(conn, b["user_id"])
        act_as(conn, a["user_id"])

        deleted = one(conn, "select app.delete_project(%s)", (b["project_id"],))

        assert deleted is False
        conn.execute("reset role")
        assert counts(conn, b["user_id"]) == before


def test_deleting_twice_does_nothing_the_second_time(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        user = seed_user(conn)
        path = f"{user['user_id']}/{uuid.uuid4()}.zip"
        conn.execute(
            "update app.projects set storage_path = %s where id = %s",
            (path, user["project_id"]),
        )
        conn.commit()
        act_as(conn, user["user_id"])

        first = one(conn, "select app.delete_project(%s)", (user["project_id"],))
        second = one(conn, "select app.delete_project(%s)", (user["project_id"],))

        assert (first, second) == (True, False)
        conn.execute("reset role")
        assert (
            len(
                [p for s, p in jobs(conn, "delete_upload") if p["storage_path"] == path]
            )
            == 1
        )


def test_delete_project_is_not_open_to_anonymous_callers(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        user = seed_user(conn)
        conn.execute("set local role anon")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("select app.delete_project(%s)", (user["project_id"],))


def test_an_account_deletion_request_is_queued_once_while_pending(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        b = seed_user(conn)
        act_as(conn, a["user_id"])

        first = one(conn, "select app.request_account_deletion()", ())
        second = one(conn, "select app.request_account_deletion()", ())

        assert (first, second) == (True, False)
        conn.execute("reset role")
        mine = [
            p
            for s, p in jobs(conn, "delete_account")
            if p["user_id"] == str(a["user_id"])
        ]
        assert len(mine) == 1
        act_as(conn, b["user_id"])
        assert one(conn, "select app.request_account_deletion()", ()) is True


def test_a_failed_account_deletion_can_be_requested_again(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        user = seed_user(conn)
        act_as(conn, user["user_id"])
        one(conn, "select app.request_account_deletion()", ())
        conn.execute("reset role")
        conn.execute(
            "update app.jobs set status = 'failed' where kind = 'delete_account'"
            " and payload->>'user_id' = %s",
            (str(user["user_id"]),),
        )
        act_as(conn, user["user_id"])

        assert one(conn, "select app.request_account_deletion()", ()) is True


def test_the_request_needs_a_signed_in_user(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        conn.execute("set local role anon")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("select app.request_account_deletion()")


def test_deleting_the_sign_in_user_leaves_no_row_behind(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        user = seed_user(conn)
        other = seed_user(conn)
        before_other = counts(conn, other["user_id"])

        conn.execute("delete from auth.users where id = %s", (user["user_id"],))

        assert set(counts(conn, user["user_id"]).values()) == {0}
        assert (
            one(
                conn,
                "select count(*) from app.profiles where id = %s",
                (user["user_id"],),
            )
            == 0
        )
        assert counts(conn, other["user_id"]) == before_other
