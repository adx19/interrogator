import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import psycopg
from conftest import FakeLLM, add_ready_project, add_user, auth
from core.llm import BUSY_MESSAGE, LLMBusyError
from core.quota import QuotaExceededError
from fastapi.testclient import TestClient

MARKER = "EXPECTED_FIX_MARKER_7c1d"


def start(client: TestClient, user: uuid.UUID, project: uuid.UUID, **extra: str) -> Any:
    body = {"project_id": str(project), "role": "backend", "level": "junior", **extra}
    return client.post("/sessions", json=body, headers=auth(user))


def test_session_happy_path(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    project = add_ready_project(database_url, user, expected_fix=MARKER)
    bodies: list[str] = []

    started = start(client, user, project)
    bodies.append(started.text)
    assert started.status_code == 201
    sid = started.json()["session_id"]
    question = started.json()["question"]
    assert question["position"] == 1 and question["kind"] == "standard"

    state = client.get(f"/sessions/{sid}", headers=auth(user))
    bodies.append(state.text)
    assert state.status_code == 200
    assert state.json()["status"] == "active"
    assert state.json()["question"]["id"] == question["id"]

    answered = client.post(
        f"/sessions/{sid}/answers",
        json={"question_id": question["id"], "text": "It checks the limit first."},
        headers=auth(user),
    )
    bodies.append(answered.text)
    assert answered.status_code == 200
    assert answered.json()["acknowledgement"] == "Answer recorded."
    assert answered.json()["question"]["position"] == 2
    assert answered.json()["complete"] is False

    resumed = client.post(f"/sessions/{sid}/continue", headers=auth(user))
    bodies.append(resumed.text)
    assert resumed.status_code == 200
    assert resumed.json()["question"]["position"] == 2

    reported = client.get(f"/sessions/{sid}/report", headers=auth(user))
    bodies.append(reported.text)
    assert reported.status_code == 200
    assert reported.json()["answers"][0]["scores"]["correctness"]["score"] == 3
    assert reported.json()["verdict"] is None

    abandoned = client.post(f"/sessions/{sid}/abandon", headers=auth(user))
    assert abandoned.status_code == 204
    assert (
        client.get(f"/sessions/{sid}", headers=auth(user)).json()["status"]
        == "abandoned"
    )

    for path in ("/projects", f"/projects/{project}", "/usage"):
        bodies.append(client.get(path, headers=auth(user)).text)
    for body in bodies:
        assert MARKER not in body
        assert "expected_fix" not in body


def test_every_session_route_is_404_for_another_user(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    owner, other = add_user(database_url), add_user(database_url)
    project = add_ready_project(database_url, owner)
    started = start(client, owner, project).json()
    sid, qid = started["session_id"], started["question"]["id"]

    calls = [
        ("get", f"/sessions/{sid}", None),
        ("post", f"/sessions/{sid}/answers", {"question_id": qid, "text": "x"}),
        ("post", f"/sessions/{sid}/continue", None),
        ("post", f"/sessions/{sid}/abandon", None),
        ("get", f"/sessions/{sid}/report", None),
    ]
    for method, path, body in calls:
        response = client.request(method, path, json=body, headers=auth(other))
        assert response.status_code == 404, path
        assert response.json() == {
            "code": "not_found",
            "message": "Interview not found.",
        }
    assert (
        client.get(f"/sessions/{sid}", headers=auth(owner)).json()["status"] == "active"
    )


def test_linking_another_users_project_is_refused(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    owner, other = add_user(database_url), add_user(database_url)
    project = add_ready_project(database_url, owner)

    response = start(client, other, project)

    assert response.status_code == 404
    assert response.json() == {"code": "not_found", "message": "Project not found."}
    with psycopg.connect(database_url) as conn:
        assert conn.execute(
            "select count(*) from app.interview_sessions where project_id = %s",
            (project,),
        ).fetchone() == (0,)


def test_answering_another_sessions_question_is_refused(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    first = start(client, user, add_ready_project(database_url, user)).json()
    second = start(client, user, add_ready_project(database_url, user)).json()

    response = client.post(
        f"/sessions/{first['session_id']}/answers",
        json={"question_id": second["question"]["id"], "text": "x"},
        headers=auth(user),
    )

    assert response.status_code == 409
    assert response.json()["code"] == "not_current"


def add_answers(
    database_url: str, user: uuid.UUID, project: uuid.UUID, count: int
) -> None:
    """count answers by the user in the last minute, in a session of their own."""
    with psycopg.connect(database_url) as conn:
        row = conn.execute(
            "insert into app.interview_sessions (owner_id, project_id, role, level,"
            " created_at) values (%s, %s, 'backend', 'junior', now() - interval '2 days')"
            " returning id",
            (user, project),
        ).fetchone()
        assert row is not None
        for position in range(1, count + 1):
            q = conn.execute(
                "insert into app.questions (session_id, owner_id, position, kind, topic,"
                " text) values (%s, %s, %s, 'standard', 'caching', 'Why?') returning id",
                (row[0], user, position),
            ).fetchone()
            assert q is not None
            conn.execute(
                "insert into app.answers (question_id, owner_id, text) values (%s, %s, 'a')",
                (q[0], user),
            )


def test_ten_answers_a_minute(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    project = add_ready_project(database_url, user)
    started = start(client, user, project).json()
    add_answers(database_url, user, project, 10)

    response = client.post(
        f"/sessions/{started['session_id']}/answers",
        json={"question_id": started["question"]["id"], "text": "x"},
        headers=auth(user),
    )

    assert response.status_code == 429
    assert response.json()["code"] == "answer_rate_limit"


def test_nine_answers_a_minute_is_fine(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    project = add_ready_project(database_url, user)
    started = start(client, user, project).json()
    add_answers(database_url, user, project, 9)

    response = client.post(
        f"/sessions/{started['session_id']}/answers",
        json={"question_id": started["question"]["id"], "text": "x"},
        headers=auth(user),
    )

    assert response.status_code == 200


def test_third_session_today_is_429_with_reset_time(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    project = add_ready_project(database_url, user)
    start(client, user, project)
    start(client, user, project)

    response = start(client, user, project)

    assert response.status_code == 429
    body = response.json()
    assert body["code"] == "session_limit"
    assert datetime.fromisoformat(body["reset_at"]) > datetime.now(UTC)


def test_gemini_busy_is_503_with_the_busy_message(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    llm.error = LLMBusyError()

    response = start(client, user, add_ready_project(database_url, user))

    assert response.status_code == 503
    assert response.json() == {"code": "busy", "message": BUSY_MESSAGE}


def test_global_quota_is_429_with_reset_time(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    reset = datetime(2026, 12, 1, 8, tzinfo=UTC)
    llm.error = QuotaExceededError(reset)

    response = start(client, user, add_ready_project(database_url, user))

    assert response.status_code == 429
    body = response.json()
    assert body["code"] == "llm_quota"
    assert datetime.fromisoformat(body["reset_at"]) == reset


def test_bad_role_or_level_is_422(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    project = add_ready_project(database_url, user)

    assert start(client, user, project, role="qa").status_code == 422
    assert start(client, user, project, level="principal").status_code == 422


def test_usage_shows_sessions_calls_and_reset(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    start(client, user, add_ready_project(database_url, user))
    with psycopg.connect(database_url) as conn:
        conn.execute("delete from app.usage")
        conn.execute(
            "insert into app.usage (scope, day, calls) values"
            " ('global', (now() at time zone 'America/Los_Angeles')::date, 12)"
        )

    response = client.get("/usage", headers=auth(user))

    assert response.status_code == 200
    body = response.json()
    assert (body["sessions_today"], body["sessions_limit"]) == (1, 2)
    assert (body["llm_calls_today"], body["llm_calls_limit"]) == (12, 400)
    reset = datetime.fromisoformat(body["reset_at"])
    assert timedelta(0) < reset - datetime.now(UTC) <= timedelta(hours=25)


def test_bugfix_question_shows_the_buggy_code_but_never_the_fix(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    project = add_ready_project(database_url, user, expected_fix=MARKER)
    bodies: list[str] = []
    started = start(client, user, project).json()
    sid, question = started["session_id"], started["question"]

    while question["kind"] != "bugfix":
        step = client.post(
            f"/sessions/{sid}/answers",
            json={"question_id": question["id"], "text": "x"},
            headers=auth(user),
        )
        bodies.append(step.text)
        question = step.json()["question"]

    assert question["text"] == "wrong total Fix the bug in the code below."
    state = client.get(f"/sessions/{sid}", headers=auth(user))
    bodies.append(state.text)
    current = state.json()["question"]
    assert current["kind"] == "bugfix"
    assert (current["file_path"], current["buggy_code"], current["symptom"]) == (
        "app/x.py",
        "a - b",
        "wrong total",
    )

    done = client.post(
        f"/sessions/{sid}/answers",
        json={"question_id": question["id"], "text": "x" * 20000},
        headers=auth(user),
    )
    bodies.append(done.text)
    assert done.status_code == 200 and done.json()["complete"] is True
    reported = client.get(f"/sessions/{sid}/report", headers=auth(user))
    bodies.append(reported.text)
    assert reported.json()["bugfix"] is not None

    for body in bodies:
        assert (
            MARKER not in body
        )  # expected_fix, and original_code is ORIGINAL_<marker>
        assert "expected_fix" not in body and "original_code" not in body


def test_normal_answers_still_stop_at_4000_characters(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    started = start(client, user, add_ready_project(database_url, user)).json()

    response = client.post(
        f"/sessions/{started['session_id']}/answers",
        json={"question_id": started["question"]["id"], "text": "x" * 4001},
        headers=auth(user),
    )

    assert response.status_code == 422
    assert response.json()["code"] == "too_long"
