import uuid
from typing import Any

import psycopg
from conftest import FakeLLM, add_ready_project, add_user, auth, make_token
from fastapi.testclient import TestClient
from test_sessions_api import answer, start


def finish_session(
    client: TestClient, database_url: str, user: uuid.UUID, project: uuid.UUID
) -> str:
    """A completed session in which every answer scored 3 (75%)."""
    started = start(client, user, project).json()
    question = started["question"]
    while question is not None:
        question = answer(client, user, started["session_id"], question)["question"]
    return str(started["session_id"])


def test_me_needs_auth(client: TestClient) -> None:
    assert client.get("/me").status_code == 401
    assert client.get("/me/stats").status_code == 401
    assert client.patch("/me/preferences", json={"theme": "dark"}).status_code == 401


def test_me_for_a_user_without_a_profile_row(
    client: TestClient, database_url: str
) -> None:
    user = add_user(database_url)
    token = make_token(
        user, email="dev@example.com", app_metadata={"provider": "github"}
    )

    body = client.get("/me", headers={"Authorization": f"Bearer {token}"}).json()

    assert body == {
        "user_id": str(user),
        "display_name": None,
        "email": "dev@example.com",
        "provider": "github",
        "preferences": {"theme": "system", "default_role": None, "default_level": None},
        "usage": {"sessions_today": 0, "sessions_limit": 2},
    }


def test_me_shows_the_saved_profile_and_todays_sessions(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url, "Abhijit P")
    client.patch(
        "/me/preferences",
        json={"theme": "dark", "default_role": "devops"},
        headers=auth(user),
    )
    start(client, user, add_ready_project(database_url, user))

    body = client.get("/me", headers=auth(user)).json()

    assert body["display_name"] == "Abhijit P"
    assert body["preferences"] == {
        "theme": "dark",
        "default_role": "devops",
        "default_level": None,
    }
    assert body["usage"] == {"sessions_today": 1, "sessions_limit": 2}


def test_preferences_create_the_profile_and_change_only_what_is_sent(
    client: TestClient, database_url: str
) -> None:
    user = add_user(database_url)  # no profile row yet

    first = client.patch("/me/preferences", json={"theme": "light"}, headers=auth(user))
    second = client.patch(
        "/me/preferences",
        json={"default_role": "backend", "default_level": "junior"},
        headers=auth(user),
    )

    assert first.status_code == 200
    assert second.json() == {
        "theme": "light",
        "default_role": "backend",
        "default_level": "junior",
    }


def test_a_null_clears_a_default(client: TestClient, database_url: str) -> None:
    user = add_user(database_url, "A")
    client.patch(
        "/me/preferences", json={"default_role": "backend"}, headers=auth(user)
    )

    cleared = client.patch(
        "/me/preferences", json={"default_role": None}, headers=auth(user)
    )

    assert cleared.json()["default_role"] is None


def test_bad_preferences_are_422_and_change_nothing(
    client: TestClient, database_url: str
) -> None:
    user = add_user(database_url, "A")
    bad: list[dict[str, Any]] = [
        {"theme": "purple"},
        {"theme": None},
        {"default_role": "manager"},
        {"default_level": "god"},
        {"unknown": 1},
        {},
    ]

    for body in bad:
        response = client.patch("/me/preferences", json=body, headers=auth(user))
        assert response.status_code == 422, body
        assert response.json()["code"] == "invalid_request"
    assert (
        client.get("/me", headers=auth(user)).json()["preferences"]["theme"] == "system"
    )


def test_preferences_are_private_to_each_user(
    client: TestClient, database_url: str
) -> None:
    a, b = add_user(database_url, "A"), add_user(database_url, "B")

    client.patch("/me/preferences", json={"theme": "dark"}, headers=auth(a))

    assert client.get("/me", headers=auth(b)).json()["preferences"]["theme"] == "system"


def test_stats_for_a_user_with_no_interviews(
    client: TestClient, database_url: str
) -> None:
    user = add_user(database_url)

    assert client.get("/me/stats", headers=auth(user)).json() == {
        "interviews_done": 0,
        "average_score": None,
        "latest_verdict": None,
        "weakest_topic": None,
    }


def test_stats_count_only_completed_sessions(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user, other = add_user(database_url), add_user(database_url)
    project = add_ready_project(database_url, user)
    finish_session(client, database_url, user, project)
    finish_session(client, database_url, other, add_ready_project(database_url, other))
    # An unfinished session and an abandoned one do not count.
    abandoned = start(client, user, project).json()["session_id"]
    client.post(f"/sessions/{abandoned}/abandon", headers=auth(user))
    start(client, user, project)

    stats = client.get("/me/stats", headers=auth(user)).json()

    assert stats["interviews_done"] == 1
    assert stats["average_score"] == 75.0
    assert stats["latest_verdict"] == "pass"
    assert isinstance(stats["weakest_topic"], str)


def test_stats_average_and_weakest_topic_over_several_sessions(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    project = add_ready_project(database_url, user)
    ids = [finish_session(client, database_url, user, project) for _ in range(2)]
    with psycopg.connect(database_url) as conn:  # the second one came out as a waitlist
        conn.execute(
            "update app.interview_sessions set verdict = 'waitlist',"
            " completed_at = now() + interval '1 hour' where id = %s",
            (ids[1],),
        )

    stats = client.get("/me/stats", headers=auth(user)).json()

    assert stats["interviews_done"] == 2
    assert stats["latest_verdict"] == "waitlist"
    assert stats["average_score"] == 75.0
