"""Sharing a report by link: who may create, see and revoke a share, and exactly what the
public function returns."""

import hashlib
import json
import uuid
from typing import Any

import psycopg
import pytest
from conftest import act_as, one, seed_user

DIMS = ("correctness", "specificity", "trade_offs", "failure_modes")
# Every key the public function may return, at every level. Anything else is a leak.
TOP_KEYS = {"role", "level", "date", "verdict", "verdict_reason", "answers", "bugfix"}
ANSWER_KEYS = {
    "position",
    "kind",
    "topic",
    "question",
    "answer",
    "scores",
    "reasons",
    "flagged",
}
# Strings that must never appear anywhere in a public response.
SECRET_CODE = "SECRET_BUGFIX_CODE_9f3a"
SECRET_FIX = "SECRET_EXPECTED_FIX_2b7c"


def digest(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()


def finish(conn: psycopg.Connection[Any], seed: dict[str, Any]) -> None:
    """Makes the seeded session completed, with a verdict, real scores and a bug-fix
    question and answer holding code that must never be shared."""
    scores = json.dumps(dict.fromkeys(DIMS, 3))
    rationale = json.dumps(
        {d: {"reason": f"reason for {d}", "quote": "Because."} for d in DIMS}
    )
    conn.execute(
        "update app.evaluations set scores = %s, rationale = %s where id = %s",
        (scores, rationale, seed["evaluation_id"]),
    )
    bug_q = one(
        conn,
        "insert into app.questions (session_id, owner_id, position, kind, topic, text,"
        " bugfix_task_id) values (%s, %s, 2, 'bugfix', 'bugfix', 'wrong total', %s)"
        " returning id",
        (seed["session_id"], seed["user_id"], seed["bugfix_task_id"]),
    )
    bug_a = one(
        conn,
        "insert into app.answers (question_id, owner_id, text) values (%s, %s, %s)"
        " returning id",
        (bug_q, seed["user_id"], SECRET_CODE),
    )
    conn.execute(
        "insert into app.evaluations (answer_id, owner_id, scores, rationale, judge_model)"
        " values (%s, %s, %s, %s, 'test')",
        (
            bug_a,
            seed["user_id"],
            scores,
            json.dumps({d: {"reason": SECRET_FIX, "quote": SECRET_CODE} for d in DIMS}),
        ),
    )
    conn.execute(
        "update app.interview_sessions set status = 'completed', verdict = 'waitlist',"
        " verdict_reason = 'Close to a pass.', completed_at = now() where id = %s",
        (seed["session_id"],),
    )
    conn.execute(
        "update app.bugfix_tasks set expected_fix = %s where id = %s",
        (SECRET_FIX, seed["bugfix_task_id"]),
    )
    conn.commit()


def share_as(
    conn: psycopg.Connection[Any], user: uuid.UUID, session: uuid.UUID, token: str
) -> None:
    act_as(conn, user)
    conn.execute(
        "insert into app.report_shares (session_id, owner_id, token_hash)"
        " values (%s, %s, %s)",
        (session, user, digest(token)),
    )


def public_report(db_url: str, token: str) -> Any:
    """Calls the public function the way the API will: on its own login role, with no
    user claims and no role switch."""
    with psycopg.connect(db_url) as conn:
        return one(conn, "select app.shared_report(%s)", (digest(token),))


def test_owner_shares_a_finished_session(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        seed = seed_user(conn)
        finish(conn, seed)
        share_as(conn, seed["user_id"], seed["session_id"], "t-owner")
        conn.commit()
        assert one(conn, "select count(*) from app.report_shares", ()) == 1


def test_an_unfinished_session_cannot_be_shared(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        seed = seed_user(conn)  # still active, no verdict
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            share_as(conn, seed["user_id"], seed["session_id"], "t-active")


def test_a_session_without_a_verdict_cannot_be_shared(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        seed = seed_user(conn)
        conn.execute(
            "update app.interview_sessions set status = 'abandoned' where id = %s",
            (seed["session_id"],),
        )
        conn.commit()
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            share_as(conn, seed["user_id"], seed["session_id"], "t-abandoned")


def test_another_user_cannot_share_my_session(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        mine, other = seed_user(conn), seed_user(conn)
        finish(conn, mine)
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            # Even naming themselves as owner, the session is not theirs.
            share_as(conn, other["user_id"], mine["session_id"], "t-steal")


def test_cannot_create_a_share_owned_by_someone_else(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        mine, other = seed_user(conn), seed_user(conn)
        finish(conn, mine)
        act_as(conn, other["user_id"])
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(
                "insert into app.report_shares (session_id, owner_id, token_hash)"
                " values (%s, %s, %s)",
                (mine["session_id"], mine["user_id"], digest("t-forged")),
            )


def test_only_one_active_share_per_session_and_a_new_one_after_revoking(
    db_url: str,
) -> None:
    with psycopg.connect(db_url) as conn:
        seed = seed_user(conn)
        finish(conn, seed)
        share_as(conn, seed["user_id"], seed["session_id"], "t-first")
        conn.commit()
        with pytest.raises(psycopg.errors.UniqueViolation):
            share_as(conn, seed["user_id"], seed["session_id"], "t-second")
        conn.rollback()
        act_as(conn, seed["user_id"])
        conn.execute("update app.report_shares set revoked_at = now()")
        conn.commit()
        share_as(conn, seed["user_id"], seed["session_id"], "t-third")  # allowed now


def test_another_user_cannot_see_revoke_or_delete_my_share(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        mine, other = seed_user(conn), seed_user(conn)
        finish(conn, mine)
        share_as(conn, mine["user_id"], mine["session_id"], "t-mine")
        conn.commit()
        act_as(conn, other["user_id"])
        assert conn.execute("select * from app.report_shares").fetchall() == []
        updated = conn.execute("update app.report_shares set revoked_at = now()")
        assert updated.rowcount == 0
        conn.rollback()
    assert public_report(db_url, "t-mine") is not None  # still live


def test_owner_cannot_change_the_token_or_the_session_of_a_share(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        seed = seed_user(conn)
        finish(conn, seed)
        share_as(conn, seed["user_id"], seed["session_id"], "t-fixed")
        conn.commit()
        act_as(conn, seed["user_id"])
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(
                "update app.report_shares set token_hash = %s", (digest("t-new"),)
            )


def test_no_role_but_the_owner_may_delete_and_anon_has_no_table_rights(
    db_url: str,
) -> None:
    with psycopg.connect(db_url) as conn:
        rights = conn.execute(
            "select has_table_privilege('anon', 'app.report_shares', 'select'),"
            " has_table_privilege('anon', 'app.report_shares', 'insert'),"
            " has_table_privilege('authenticated', 'app.report_shares', 'delete'),"
            " has_table_privilege('authenticated', 'app.report_shares', 'truncate'),"
            " has_column_privilege('authenticated', 'app.report_shares',"
            "   'token_hash', 'update')"
        ).fetchone()
    assert rights == (False, False, False, False, False)


@pytest.mark.parametrize("role", ["anon", "authenticated"])
def test_only_the_api_login_role_can_call_the_public_function(
    db_url: str, role: str
) -> None:
    with psycopg.connect(db_url) as conn:
        conn.execute(f"set local role {role}")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("select app.shared_report(%s)", (digest("x"),))


def test_a_revoked_share_cannot_be_revived(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        seed = seed_user(conn)
        finish(conn, seed)
        share_as(conn, seed["user_id"], seed["session_id"], "t-dead")
        conn.execute("update app.report_shares set revoked_at = now()")
        conn.commit()
        act_as(conn, seed["user_id"])
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("update app.report_shares set revoked_at = null")
        conn.rollback()
    assert public_report(db_url, "t-dead") is None


def test_the_public_response_has_only_the_listed_fields(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        seed = seed_user(conn)
        finish(conn, seed)
        share_as(conn, seed["user_id"], seed["session_id"], "t-fields")
        conn.commit()

    body = public_report(db_url, "t-fields")

    assert set(body) == TOP_KEYS
    assert (body["role"], body["level"], body["verdict"]) == (
        "backend",
        "junior",
        "waitlist",
    )
    assert body["verdict_reason"] == "Close to a pass."
    assert len(body["answers"]) == 1  # the standard question only
    for item in body["answers"]:
        assert set(item) == ANSWER_KEYS
        assert set(item["scores"]) == set(DIMS) == set(item["reasons"])
    assert body["answers"][0]["answer"] == "Because."
    assert set(body["bugfix"]) == set(DIMS)  # the four scores, nothing else
    assert all(isinstance(v, int) for v in body["bugfix"].values())


def test_the_public_response_never_holds_private_data(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        seed = seed_user(conn)
        finish(conn, seed)
        share_as(conn, seed["user_id"], seed["session_id"], "t-private")
        conn.commit()

    text = json.dumps(public_report(db_url, "t-private"))

    for forbidden in (
        SECRET_CODE,  # bug-fix answer code
        SECRET_FIX,  # expected fix, and the bug-fix judge's reasons
        "a - b",  # buggy code
        "a + b",  # original code
        "def main(): pass",  # a code chunk
        "app.py",  # a file path
        "github.com",  # the repo URL
        "demo",  # the project name
        "Test user",  # the display name
        "@",  # no email address (the function never reads auth.users)
        str(seed["user_id"]),
        str(seed["project_id"]),
        str(seed["session_id"]),
        "quote",  # the judge's quotes are not shared
    ):
        assert forbidden not in text, forbidden


def test_unknown_and_revoked_tokens_give_the_same_nothing(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        seed = seed_user(conn)
        finish(conn, seed)
        share_as(conn, seed["user_id"], seed["session_id"], "t-revoke")
        conn.commit()
        assert public_report(db_url, "t-revoke") is not None
        act_as(conn, seed["user_id"])
        conn.execute("update app.report_shares set revoked_at = now()")
        conn.commit()

    assert public_report(db_url, "t-revoke") is None  # revoked: at once
    assert public_report(db_url, "t-never-existed") is None  # unknown: identical


def test_deleting_the_project_removes_the_share(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        seed = seed_user(conn)
        finish(conn, seed)
        share_as(conn, seed["user_id"], seed["session_id"], "t-project")
        conn.commit()
        conn.execute("delete from app.projects where id = %s", (seed["project_id"],))
        conn.commit()
        assert (
            one(
                conn,
                "select count(*) from app.report_shares where token_hash = %s",
                (digest("t-project"),),
            )
            == 0
        )
    assert public_report(db_url, "t-project") is None


def test_deleting_the_account_removes_the_share(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        seed = seed_user(conn)
        finish(conn, seed)
        share_as(conn, seed["user_id"], seed["session_id"], "t-account")
        conn.commit()
        conn.execute("delete from auth.users where id = %s", (seed["user_id"],))
        conn.commit()
        assert (
            one(
                conn,
                "select count(*) from app.report_shares where token_hash = %s",
                (digest("t-account"),),
            )
            == 0
        )
