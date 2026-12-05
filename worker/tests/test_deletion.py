import uuid
from collections.abc import Callable

import psycopg
import pytest
from conftest import FakeWeb, Route, add_job
from core.queue import Job
from psycopg.rows import TupleRow

from worker.deletion import delete_account, delete_upload
from worker.errors import IngestError
from worker.main import HANDLERS

SUPABASE_URL = "https://test-project.supabase.co"


def object_url(path: str) -> str:
    return f"{SUPABASE_URL}/storage/v1/object/uploads/{path}"


def user_url(user_id: uuid.UUID) -> str:
    return f"{SUPABASE_URL}/auth/v1/admin/users/{user_id}"


def add_user_with_projects(
    conn: psycopg.Connection[TupleRow], zips: int = 0
) -> tuple[uuid.UUID, list[uuid.UUID], list[str]]:
    user_id = uuid.uuid4()
    conn.execute("insert into auth.users (id) values (%s)", (user_id,))
    projects, paths = [], []
    for index in range(zips + 1):
        path = f"{user_id}/{uuid.uuid4()}.zip" if index < zips else None
        row = conn.execute(
            "insert into app.projects (owner_id, name, source_type, source_url, storage_path)"
            " values (%s, 'p', %s, %s, %s) returning id",
            (
                user_id,
                "zip" if path else "github",
                None if path else "https://github.com/a/b",
                path,
            ),
        ).fetchone()
        assert row is not None
        projects.append(row[0])
        if path:
            paths.append(path)
    return user_id, projects, paths


def job_of(user_id: uuid.UUID, job_id: int = 0) -> Job:
    return Job(job_id, "delete_account", {"user_id": str(user_id)}, 1, 3)


@pytest.mark.usefixtures("env")
def test_delete_upload_removes_the_object(
    web: Callable[[dict[str, Route]], FakeWeb],
) -> None:
    fake = web({f"DELETE {object_url('u/p.zip')}": b"{}"})

    delete_upload(Job(1, "delete_upload", {"storage_path": "u/p.zip"}, 1, 3))

    assert [(r.get_method(), r.full_url) for r in fake.requests] == [
        ("DELETE", object_url("u/p.zip"))
    ]
    assert fake.requests[0].get_header("Authorization", "").startswith("Bearer ")


@pytest.mark.usefixtures("env")
def test_an_object_that_is_already_gone_is_fine(
    web: Callable[[dict[str, Route]], FakeWeb],
) -> None:
    web({f"DELETE {object_url('u/p.zip')}": 404})

    delete_upload(Job(1, "delete_upload", {"storage_path": "u/p.zip"}, 1, 3))


@pytest.mark.usefixtures("env")
@pytest.mark.parametrize("path", ["../x.zip", "/abs.zip", "a//b.zip", "a/b c.zip", ""])
def test_a_bad_path_is_never_sent(
    web: Callable[[dict[str, Route]], FakeWeb], path: str
) -> None:
    fake = web({})

    with pytest.raises(IngestError):
        delete_upload(Job(1, "delete_upload", {"storage_path": path}, 1, 3))
    assert fake.requests == []


@pytest.mark.usefixtures("env")
def test_a_storage_error_fails_the_job_so_it_is_retried(
    web: Callable[[dict[str, Route]], FakeWeb],
) -> None:
    web({f"DELETE {object_url('u/p.zip')}": 500})

    with pytest.raises(IngestError):
        delete_upload(Job(1, "delete_upload", {"storage_path": "u/p.zip"}, 1, 3))


@pytest.mark.usefixtures("env")
def test_account_deletion_removes_uploads_jobs_and_the_sign_in_user(
    conn: psycopg.Connection[TupleRow], web: Callable[[dict[str, Route]], FakeWeb]
) -> None:
    user_id, projects, paths = add_user_with_projects(conn, zips=2)
    _, other_projects, _ = add_user_with_projects(conn)
    mine = add_job(
        conn, kind="ingest", payload=f'{{"project_id": "{projects[0]}"}}', status="done"
    )
    mine_queued = add_job(
        conn, kind="ingest", payload=f'{{"project_id": "{projects[1]}"}}'
    )
    theirs = add_job(
        conn, kind="ingest", payload=f'{{"project_id": "{other_projects[0]}"}}'
    )
    own = add_job(
        conn,
        kind="delete_account",
        payload=f'{{"user_id": "{user_id}"}}',
        status="running",
    )
    routes: dict[str, Route] = {f"DELETE {object_url(p)}": b"{}" for p in paths}
    routes[f"DELETE {user_url(user_id)}"] = b"{}"
    fake = web(routes)

    delete_account(job_of(user_id, own))

    sent = [(r.get_method(), r.full_url) for r in fake.requests]
    assert sent[-1] == ("DELETE", user_url(user_id))  # the sign-in user last
    assert {url for _, url in sent[:-1]} == {object_url(p) for p in paths}
    left = {r[0] for r in conn.execute("select id from app.jobs")}
    assert mine not in left and mine_queued not in left
    assert theirs in left and own in left
    payload = conn.execute(
        "select payload from app.jobs where id = %s", (own,)
    ).fetchone()
    assert payload is not None and payload[0] == {}  # the user id is not kept


@pytest.mark.usefixtures("env")
def test_a_user_already_gone_from_auth_is_fine(
    conn: psycopg.Connection[TupleRow], web: Callable[[dict[str, Route]], FakeWeb]
) -> None:
    user_id, _, _ = add_user_with_projects(conn)
    web({f"DELETE {user_url(user_id)}": 404})

    delete_account(
        job_of(user_id, add_job(conn, kind="delete_account", status="running"))
    )


@pytest.mark.usefixtures("env")
def test_an_auth_error_fails_the_job_and_keeps_the_user_id_for_the_retry(
    conn: psycopg.Connection[TupleRow], web: Callable[[dict[str, Route]], FakeWeb]
) -> None:
    user_id, _, _ = add_user_with_projects(conn)
    own = add_job(
        conn,
        kind="delete_account",
        payload=f'{{"user_id": "{user_id}"}}',
        status="running",
    )
    web({f"DELETE {user_url(user_id)}": 500})

    with pytest.raises(IngestError):
        delete_account(job_of(user_id, own))

    row = conn.execute("select payload from app.jobs where id = %s", (own,)).fetchone()
    assert row is not None and row[0] == {"user_id": str(user_id)}


@pytest.mark.usefixtures("env")
def test_a_payload_that_is_not_a_user_id_is_refused(
    web: Callable[[dict[str, Route]], FakeWeb],
) -> None:
    fake = web({})

    with pytest.raises(IngestError):
        delete_account(Job(1, "delete_account", {"user_id": "../../admin"}, 1, 3))
    assert fake.requests == []


def test_the_worker_knows_both_jobs() -> None:
    assert HANDLERS["delete_upload"] is delete_upload
    assert HANDLERS["delete_account"] is delete_account


# Supabase Storage answers "no such object" with HTTP 400 and this body, not with 404.
MISSING = (
    400,
    b'{"statusCode":"404","error":"not_found","message":"Object not found"}',
)


@pytest.mark.usefixtures("env")
def test_storage_saying_the_object_does_not_exist_counts_as_done(
    web: Callable[[dict[str, Route]], FakeWeb],
) -> None:
    web({f"DELETE {object_url('u/p.zip')}": MISSING})

    delete_upload(Job(1, "delete_upload", {"storage_path": "u/p.zip"}, 1, 3))


@pytest.mark.usefixtures("env")
@pytest.mark.parametrize(
    "answer",
    [
        (400, b'{"statusCode":"400","error":"Bad Request","message":"Invalid key"}'),
        (400, b"not json"),
        (400, b""),
        (403, b'{"statusCode":"404","error":"not_found"}'),
    ],
)
def test_other_storage_errors_still_fail_the_job(
    web: Callable[[dict[str, Route]], FakeWeb], answer: tuple[int, bytes]
) -> None:
    web({f"DELETE {object_url('u/p.zip')}": answer})

    with pytest.raises(IngestError):
        delete_upload(Job(1, "delete_upload", {"storage_path": "u/p.zip"}, 1, 3))


@pytest.mark.usefixtures("env")
def test_an_account_whose_zip_is_already_gone_is_still_deleted(
    conn: psycopg.Connection[TupleRow], web: Callable[[dict[str, Route]], FakeWeb]
) -> None:
    user_id, _, paths = add_user_with_projects(conn, zips=1)
    own = add_job(
        conn,
        kind="delete_account",
        payload=f'{{"user_id": "{user_id}"}}',
        status="running",
    )
    fake = web(
        {
            f"DELETE {object_url(paths[0])}": MISSING,
            f"DELETE {user_url(user_id)}": b"{}",
        }
    )

    delete_account(job_of(user_id, own))

    assert fake.requests[-1].full_url == user_url(user_id)  # it went on to the user


@pytest.mark.usefixtures("env")
def test_a_failed_delete_logs_the_http_status(
    web: Callable[[dict[str, Route]], FakeWeb], caplog: pytest.LogCaptureFixture
) -> None:
    web({f"DELETE {object_url('u/p.zip')}": 503})

    with caplog.at_level("WARNING"), pytest.raises(IngestError):
        delete_upload(Job(1, "delete_upload", {"storage_path": "u/p.zip"}, 1, 3))

    assert "HTTP 503" in caplog.text
    assert "u/p.zip" not in caplog.text
