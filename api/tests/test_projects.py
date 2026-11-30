import uuid
from datetime import datetime, timedelta
from typing import Any

import psycopg
import pytest
from conftest import add_ready_project, add_user, auth
from fastapi.testclient import TestClient


def create(client: TestClient, user: uuid.UUID, **body: Any) -> Any:
    return client.post("/projects", json={"name": "demo", **body}, headers=auth(user))


def github(client: TestClient, user: uuid.UUID, repo: str = "octo/hello") -> Any:
    return create(client, user, source_url=f"https://github.com/{repo}")


def jobs_for(database_url: str, project_id: str) -> list[tuple[Any, ...]]:
    with psycopg.connect(database_url) as conn:
        return conn.execute(
            "select kind, status from app.jobs where payload ->> 'project_id' = %s",
            (project_id,),
        ).fetchall()


def test_github_project_is_created_and_queued(
    client: TestClient, database_url: str
) -> None:
    user = add_user(database_url)

    response = github(client, user, "octo/hello.git")

    assert response.status_code == 202
    body = response.json()
    assert body["name"] == "demo" and body["status"] == "queued"
    assert body["source_type"] == "github"
    assert body["source_url"] == "https://github.com/octo/hello"  # normalised
    assert jobs_for(database_url, body["id"]) == [("ingest", "queued")]


def test_zip_project_records_the_callers_upload_path(
    client: TestClient, database_url: str
) -> None:
    user = add_user(database_url)
    path = f"{user}/{uuid.uuid4()}.zip"

    response = create(client, user, storage_path=path)

    assert response.status_code == 202
    assert response.json()["source_type"] == "zip"
    with psycopg.connect(database_url) as conn:
        row = conn.execute(
            "select storage_path from app.projects where id = %s",
            (response.json()["id"],),
        ).fetchone()
    assert row == (path,)


@pytest.mark.parametrize(
    "path",
    [
        "{other}/{file}.zip",  # another user's folder
        "{user}/{file}.tar.gz",
        "{user}/../{other}/{file}.zip",
        "{user}/{file}.zip/../x.zip",
        "{user}/sub/{file}.zip",
        "{user}/{file}.ZIP",
        "/{user}/{file}.zip",
    ],
)
def test_upload_path_must_be_the_callers_own_zip(
    client: TestClient, database_url: str, path: str
) -> None:
    user = add_user(database_url)
    path = path.format(user=user, other=uuid.uuid4(), file=uuid.uuid4())

    response = create(client, user, storage_path=path)

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_storage_path"


@pytest.mark.parametrize(
    "body",
    [
        {"source_url": "https://gitlab.com/a/b"},
        {"source_url": "https://github.com/a"},
        {"source_url": "https://github.com/a/b", "storage_path": "x.zip"},
        {},
        {"source_url": "https://github.com/a/b", "name": " "},
        {"source_url": "https://github.com/a/b", "name": "x" * 101},
    ],
)
def test_invalid_project_bodies_are_422(
    client: TestClient, database_url: str, body: dict[str, Any]
) -> None:
    user = add_user(database_url)

    response = client.post(
        "/projects", json={"name": "demo", **body}, headers=auth(user)
    )

    assert response.status_code == 422
    assert set(response.json()) == {"code", "message"}


def test_list_get_and_delete(client: TestClient, database_url: str) -> None:
    user = add_user(database_url)
    first = github(client, user).json()
    second = github(client, user, "octo/world").json()

    listed = client.get("/projects", headers=auth(user))
    one = client.get(f"/projects/{first['id']}", headers=auth(user))
    deleted = client.delete(f"/projects/{first['id']}", headers=auth(user))
    after = client.get("/projects", headers=auth(user))

    assert listed.status_code == 200
    assert {p["id"] for p in listed.json()} == {first["id"], second["id"]}
    assert one.status_code == 200
    assert {
        "status",
        "error",
        "files_kept",
        "files_skipped",
        "secret_files_skipped",
        "secrets_redacted",
    } <= set(one.json())
    assert deleted.status_code == 204
    assert [p["id"] for p in after.json()] == [second["id"]]
    assert client.get(f"/projects/{first['id']}", headers=auth(user)).status_code == 404


def test_another_users_project_is_404(client: TestClient, database_url: str) -> None:
    owner, other = add_user(database_url), add_user(database_url)
    project = add_ready_project(database_url, owner)

    for method in ("get", "delete"):
        response = getattr(client, method)(f"/projects/{project}", headers=auth(other))
        assert response.status_code == 404
        assert response.json() == {"code": "not_found", "message": "Project not found."}
    assert client.get("/projects", headers=auth(other)).json() == []
    assert client.get(f"/projects/{project}", headers=auth(owner)).status_code == 200


def test_five_projects_in_total(client: TestClient, database_url: str) -> None:
    user = add_user(database_url)
    for i in range(5):
        add_ready_project(database_url, user)

    response = github(client, user)

    assert response.status_code == 409
    assert response.json()["code"] == "project_limit"


def test_five_new_projects_per_pacific_day(
    client: TestClient, database_url: str
) -> None:
    user = add_user(database_url)
    created = [github(client, user, f"octo/r{i}").json() for i in range(5)]
    client.delete(f"/projects/{created[0]['id']}", headers=auth(user))

    response = github(client, user, "octo/r6")

    assert response.status_code == 429
    body = response.json()
    assert body["code"] == "project_daily_limit"
    assert datetime.fromisoformat(body["reset_at"]).utcoffset() == timedelta(0)


def test_older_projects_count_toward_the_total_but_not_today(
    client: TestClient, database_url: str
) -> None:
    user = add_user(database_url)
    with psycopg.connect(database_url) as conn:
        for _ in range(4):
            conn.execute(
                "insert into app.projects (owner_id, name, source_type, created_at)"
                " values (%s, 'old', 'zip', now() - interval '3 days')",
                (user,),
            )

    assert github(client, user).status_code == 202  # 5th in total, 1st today
    assert github(client, user, "octo/more").status_code == 409  # 6th in total


def test_projects_include_their_chunk_count(
    client: TestClient, database_url: str
) -> None:
    user = add_user(database_url)
    project = add_ready_project(database_url, user)  # one chunk per backend topic: 5
    fresh = github(client, user).json()

    one = client.get(f"/projects/{project}", headers=auth(user)).json()
    listed = {
        p["id"]: p["chunks"] for p in client.get("/projects", headers=auth(user)).json()
    }

    assert one["chunks"] == 5
    assert listed == {str(project): 5, fresh["id"]: 0}
    assert fresh["chunks"] == 0
