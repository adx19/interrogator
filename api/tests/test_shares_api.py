"""Sharing a report by link: the owner routes, the public route and what it may show."""

import json
import re
import uuid
from collections.abc import Iterator
from typing import Any

import psycopg
import pytest
from conftest import FakeLLM, add_ready_project, add_user, auth
from fastapi.testclient import TestClient
from test_sessions_api import start

from api import shares

FIX = "SECRET_EXPECTED_FIX_55aa"
CODE = "SECRET_SUBMITTED_CODE_77bb"
TOKEN = re.compile(r"^[A-Za-z0-9_-]{43}$")
NOT_FOUND = {
    "code": "not_found",
    "message": "This link does not exist or was turned off.",
}

TOP_KEYS = {
    "role",
    "level",
    "date",
    "verdict",
    "verdict_reason",
    "to_pass",
    "overall",
    "topics",
    "dimensions",
    "bugfix",
    "answers",
}
ANSWER_KEYS = {"position", "kind", "topic", "question", "answer", "scores", "flagged"}
SCORE_KEYS = {"score", "reason"}
DIMS = {"correctness", "specificity", "trade_offs", "failure_modes"}


@pytest.fixture(autouse=True)
def fresh_limiter() -> Iterator[None]:
    shares.LIMITER.clear()
    yield
    shares.LIMITER.clear()


def finished(client: TestClient, database_url: str, user: uuid.UUID) -> str:
    """A completed session with a bug-fix question, distinctive answers and a verdict."""
    project = add_ready_project(database_url, user, expected_fix=FIX)
    started = start(client, user, project).json()
    sid, question, n = started["session_id"], started["question"], 0
    while question is not None:
        n += 1
        text = CODE if question["kind"] == "bugfix" else f"my answer number {n}"
        question = client.post(
            f"/sessions/{sid}/answers",
            json={"question_id": question["id"], "text": text},
            headers=auth(user),
        ).json()["question"]
    return str(sid)


def shared(client: TestClient, token: str, **headers: str) -> Any:
    """The public read: the token goes in a header, never in the URL."""
    return client.get("/shared", headers={"X-Share-Token": token, **headers})


def make_share(client: TestClient, user: uuid.UUID, sid: str) -> str:
    response = client.post(f"/sessions/{sid}/share", headers=auth(user))
    assert response.status_code == 201
    return str(response.json()["token"])


def test_owner_shares_and_the_token_is_shown_once_and_stored_hashed(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    sid = finished(client, database_url, user)

    first = client.post(f"/sessions/{sid}/share", headers=auth(user))
    again = client.post(f"/sessions/{sid}/share", headers=auth(user))

    assert first.status_code == 201
    token = first.json()["token"]
    assert TOKEN.match(token)
    assert again.status_code == 200
    assert again.json() == {"exists": True}  # no second token, nothing to read back
    assert token not in again.text
    with psycopg.connect(database_url) as conn:
        rows = conn.execute(
            "select * from app.report_shares where session_id = %s", (sid,)
        ).fetchall()
    assert len(rows) == 1
    assert token not in json.dumps(rows, default=repr)  # only the hash is stored
    status = client.get(f"/sessions/{sid}/share", headers=auth(user)).json()
    assert status == {"active": True}


def test_the_share_routes_need_a_signed_in_user(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    sid = str(uuid.uuid4())

    assert client.post(f"/sessions/{sid}/share").status_code == 401
    assert client.get(f"/sessions/{sid}/share").status_code == 401
    assert client.delete(f"/sessions/{sid}/share").status_code == 401


def test_an_unfinished_session_cannot_be_shared(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    started = start(client, user, add_ready_project(database_url, user)).json()

    response = client.post(
        f"/sessions/{started['session_id']}/share", headers=auth(user)
    )

    assert response.status_code == 409
    assert response.json()["code"] == "not_finished"


def test_another_user_cannot_create_see_or_revoke_my_share(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    owner, other = add_user(database_url), add_user(database_url)
    sid = finished(client, database_url, owner)

    created = client.post(f"/sessions/{sid}/share", headers=auth(other))
    assert created.status_code == 404
    with psycopg.connect(database_url) as conn:
        assert conn.execute(
            "select count(*) from app.report_shares where session_id = %s", (sid,)
        ).fetchone() == (0,)

    token = make_share(client, owner, sid)
    seen = client.get(f"/sessions/{sid}/share", headers=auth(other))
    revoked = client.delete(f"/sessions/{sid}/share", headers=auth(other))
    assert seen.status_code == 404
    assert revoked.status_code == 404
    assert shared(client, token).status_code == 200  # still live


def test_revoking_stops_the_link_at_once_and_a_new_link_is_new(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    sid = finished(client, database_url, user)
    old = make_share(client, user, sid)
    assert shared(client, old).status_code == 200

    revoked = client.delete(f"/sessions/{sid}/share", headers=auth(user))
    assert revoked.status_code == 204
    assert shared(client, old).status_code == 404
    assert (
        client.delete(f"/sessions/{sid}/share", headers=auth(user)).status_code == 404
    )
    assert client.get(f"/sessions/{sid}/share", headers=auth(user)).json() == {
        "active": False
    }

    new = make_share(client, user, sid)
    assert new != old
    assert shared(client, new).status_code == 200
    assert shared(client, old).status_code == 404


def test_unknown_malformed_and_revoked_links_all_answer_the_same(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    sid = finished(client, database_url, user)
    revoked = make_share(client, user, sid)
    client.delete(f"/sessions/{sid}/share", headers=auth(user))

    answers = [
        shared(client, token)
        for token in (revoked, "A" * 43, "short", "x" * 500, "has space%20here")
    ]

    for response in answers:
        assert response.status_code == 404
        assert response.json() == NOT_FOUND


def test_a_token_in_the_url_is_never_accepted(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    sid = finished(client, database_url, user)
    token = make_share(client, user, sid)

    by_path = client.get(f"/shared/{token}")
    by_path_with_header = client.get(
        f"/shared/{token}", headers={"X-Share-Token": token}
    )
    by_query = client.get("/shared", params={"token": token})

    for response in (by_path, by_path_with_header, by_query):
        assert response.status_code == 404
        assert "role" not in response.json()  # no report in any of them
    assert shared(client, token).status_code == 200  # only the header works


def test_a_missing_token_header_answers_like_an_unknown_token(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    missing = client.get("/shared")

    assert missing.status_code == 404
    assert missing.json() == NOT_FOUND


def test_cors_lets_the_page_send_the_share_token_header(client: TestClient) -> None:
    response = client.options(
        "/shared",
        headers={
            "Origin": "https://interrogator.example",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "x-share-token",
        },
    )

    assert response.status_code == 200
    assert "x-share-token" in response.headers["access-control-allow-headers"].lower()


def test_the_public_report_needs_no_sign_in_and_has_only_the_listed_fields(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    sid = finished(client, database_url, user)
    token = make_share(client, user, sid)

    response = shared(client, token)  # no Authorization header

    assert response.status_code == 200
    assert response.headers["x-robots-tag"] == "noindex"
    body = response.json()
    assert set(body) == TOP_KEYS
    assert body["answers"], "the standard answers are shown"
    for item in body["answers"]:
        assert set(item) == ANSWER_KEYS
        assert item["kind"] != "bugfix"
        assert set(item["scores"]) == DIMS
        for score in item["scores"].values():
            assert set(score) == SCORE_KEYS
    assert set(body["topics"]) and set(body["dimensions"]) == DIMS
    assert isinstance(body["bugfix"], float)  # a percent only


def test_the_public_report_holds_nothing_private(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url, "Private Person")
    sid = finished(client, database_url, user)
    token = make_share(client, user, sid)
    with psycopg.connect(database_url) as conn:
        project = conn.execute(
            "select project_id from app.interview_sessions where id = %s", (sid,)
        ).fetchone()
        assert project is not None

    text = shared(client, token).text

    for forbidden in (
        FIX,  # the expected fix
        CODE,  # the bug-fix code the user submitted
        "def main(): pass",  # a code chunk
        "a - b",  # buggy code
        "ORIGINAL_",  # original code
        "demo",  # the project name
        "Private Person",  # the display name
        "github.com",
        "file_path",
        "chunk",
        "quote",
        "owner",
        "email",
        sid,
        str(user),
        str(project[0]),
    ):
        assert forbidden not in text, forbidden


def test_the_public_numbers_match_the_owners_report(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    sid = finished(client, database_url, user)
    with psycopg.connect(database_url) as conn:  # make the verdict not a pass
        conn.execute(
            "update app.evaluations set scores = jsonb_build_object('correctness', 2,"
            " 'specificity', 2, 'trade_offs', 2, 'failure_modes', 2)"
        )
        conn.execute("update app.interview_sessions set verdict = 'fail'")
    token = make_share(client, user, sid)

    mine = client.get(f"/sessions/{sid}/report", headers=auth(user)).json()
    public = shared(client, token).json()

    for key in ("overall", "topics", "dimensions", "bugfix", "verdict", "to_pass"):
        assert public[key] == mine[key], key
    assert public["verdict_reason"] == mine["verdict_reason"]
    assert public["to_pass"] is not None
    standard = [a for a in mine["answers"] if a["kind"] != "bugfix"]
    assert [a["answer"] for a in public["answers"]] == [a["answer"] for a in standard]
    assert [a["scores"]["correctness"]["reason"] for a in public["answers"]] == [
        a["scores"]["correctness"]["reason"] for a in standard
    ]


def test_deleting_the_project_ends_the_link(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    user = add_user(database_url)
    sid = finished(client, database_url, user)
    token = make_share(client, user, sid)
    with psycopg.connect(database_url) as conn:
        project = conn.execute(
            "select project_id from app.interview_sessions where id = %s", (sid,)
        ).fetchone()
    assert project is not None

    deleted = client.delete(f"/projects/{project[0]}", headers=auth(user))

    assert deleted.status_code == 204
    assert shared(client, token).status_code == 404


def test_the_public_route_is_rate_limited_per_address(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    def hit(ip: str) -> int:
        return int(shared(client, "A" * 43, **{"X-Forwarded-For": ip}).status_code)

    codes = [hit("203.0.113.7") for _ in range(shares.PER_MINUTE + 1)]

    assert codes[: shares.PER_MINUTE] == [404] * shares.PER_MINUTE
    assert codes[-1] == 429
    assert hit("203.0.113.8") == 404  # another address is not affected
    limited = shared(client, "A" * 43, **{"X-Forwarded-For": "203.0.113.7"})
    assert limited.json()["code"] == "rate_limited"
    assert "Traceback" not in limited.text


def test_a_forged_forwarded_address_cannot_dodge_the_limit(
    client: TestClient, database_url: str, llm: FakeLLM
) -> None:
    # The proxy adds the real address last; whatever the client puts first is ignored.
    for n in range(shares.PER_MINUTE):
        shared(client, "A" * 43, **{"X-Forwarded-For": f"10.0.0.{n}, 203.0.113.9"})

    last = shared(client, "A" * 43, **{"X-Forwarded-For": "10.9.9.9, 203.0.113.9"})

    assert last.status_code == 429
