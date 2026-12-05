import uuid

import psycopg
from conftest import FakeLLM, add_ready_project, add_user, auth
from fastapi.testclient import TestClient
from test_sessions_api import start


def count(database_url: str, query: str, *params: object) -> int:
    with psycopg.connect(database_url) as conn:
        row = conn.execute(query, params).fetchone()
    assert row is not None
    return int(row[0])


def test_deleting_a_project_removes_its_chunks_and_interviews(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    project = add_ready_project(database_url, user)
    session = start(client, user, project).json()["session_id"]

    response = client.delete(f"/projects/{project}", headers=auth(user))

    assert response.status_code == 204
    for table, column in [
        ("projects", "id"),
        ("chunks", "project_id"),
        ("interview_sessions", "project_id"),
    ]:
        assert (
            count(
                database_url,
                f"select count(*) from app.{table} where {column} = %s",
                project,
            )
            == 0
        )
    assert (
        count(
            database_url,
            "select count(*) from app.questions where session_id = %s",
            uuid.UUID(session),
        )
        == 0
    )


def test_a_second_delete_is_404_and_does_nothing(
    client: TestClient, database_url: str
) -> None:
    user = add_user(database_url)
    project = add_ready_project(database_url, user)
    with psycopg.connect(database_url) as conn:
        path = f"{user}/{uuid.uuid4()}.zip"
        conn.execute(
            "update app.projects set storage_path = %s where id = %s", (path, project)
        )

    first = client.delete(f"/projects/{project}", headers=auth(user))
    second = client.delete(f"/projects/{project}", headers=auth(user))

    assert (first.status_code, second.status_code) == (204, 404)
    assert second.json()["code"] == "not_found"
    queued = count(
        database_url,
        "select count(*) from app.jobs where kind = 'delete_upload' and payload->>'storage_path' = %s",
        path,
    )
    assert queued == 1


def test_another_users_project_cannot_be_deleted(
    client: TestClient, database_url: str
) -> None:
    owner, other = add_user(database_url), add_user(database_url)
    project = add_ready_project(database_url, owner)

    response = client.delete(f"/projects/{project}", headers=auth(other))

    assert response.status_code == 404
    assert (
        count(database_url, "select count(*) from app.projects where id = %s", project)
        == 1
    )
    assert (
        count(
            database_url,
            "select count(*) from app.chunks where project_id = %s",
            project,
        )
        > 0
    )


def test_account_deletion_needs_auth(client: TestClient) -> None:
    assert client.post("/me/deletion-request").status_code == 401


def test_account_deletion_is_recorded_once(
    client: TestClient, database_url: str
) -> None:
    user, other = add_user(database_url), add_user(database_url)

    first = client.post("/me/deletion-request", headers=auth(user))
    second = client.post("/me/deletion-request", headers=auth(user))
    other_first = client.post("/me/deletion-request", headers=auth(other))

    assert (first.status_code, first.json()) == (202, {"requested": True})
    assert (second.status_code, second.json()) == (202, {"requested": False})
    assert other_first.json() == {"requested": True}
    mine = count(
        database_url,
        "select count(*) from app.jobs where kind = 'delete_account' and payload->>'user_id' = %s",
        str(user),
    )
    assert mine == 1


def test_account_deletion_never_exposes_job_details(
    client: TestClient, database_url: str
) -> None:
    user = add_user(database_url)

    body = client.post("/me/deletion-request", headers=auth(user)).json()

    assert set(body) == {"requested"}
