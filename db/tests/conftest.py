import json
import os
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import psycopg
import pytest
from psycopg import sql
from psycopg.conninfo import make_conninfo
from psycopg.rows import TupleRow

from db.migrate import apply_local_shim, apply_migrations


@contextmanager
def fresh_database() -> Iterator[str]:
    """Creates an empty database for one test run and drops it afterwards."""
    admin_url = os.environ["DATABASE_URL"]
    name = f"test_{uuid.uuid4().hex}"
    with psycopg.connect(admin_url, autocommit=True) as conn:
        conn.execute(sql.SQL("create database {}").format(sql.Identifier(name)))
    try:
        yield make_conninfo(admin_url, dbname=name)
    finally:
        with psycopg.connect(admin_url, autocommit=True) as conn:
            conn.execute(
                sql.SQL("drop database {} with (force)").format(sql.Identifier(name))
            )


@pytest.fixture(scope="session")
def db_url() -> Iterator[str]:
    """One migrated database shared by the tests that need the schema."""
    with fresh_database() as url:
        apply_local_shim(url)
        apply_migrations(url)
        yield url


def vector(value: float) -> str:
    return "[" + ",".join([str(value)] * 384) + "]"


def seed_user(conn: psycopg.Connection[TupleRow]) -> dict[str, Any]:
    """Inserts one user with a row in every user table, as the migration role (no RLS)."""
    user_id = uuid.uuid4()
    conn.execute("insert into auth.users (id) values (%s)", (user_id,))
    conn.execute(
        "insert into app.profiles (id, display_name) values (%s, %s)",
        (user_id, "Test user"),
    )
    project_id = one(
        conn,
        "insert into app.projects (owner_id, name, source_type, source_url, status)"
        " values (%s, 'demo', 'github', 'https://github.com/a/b', 'ready') returning id",
        (user_id,),
    )
    chunk_id = one(
        conn,
        "insert into app.chunks (project_id, owner_id, file_path, symbol, kind, start_line,"
        " end_line, language, content, embedding)"
        " values (%s, %s, 'app.py', 'main', 'function', 1, 3, 'python',"
        " 'def main(): pass', %s) returning id",
        (project_id, user_id, vector(0.1)),
    )
    bugfix_task_id = one(
        conn,
        "insert into app.bugfix_tasks (project_id, owner_id, level, file_path, symptom,"
        " buggy_code, original_code, expected_fix)"
        " values (%s, %s, 'junior', 'app.py', 'wrong total', 'a - b', 'a + b', '+')"
        " returning id",
        (project_id, user_id),
    )
    session_id = one(
        conn,
        "insert into app.interview_sessions (owner_id, project_id, role, level, status,"
        " bugfix_task_id) values (%s, %s, 'backend', 'junior', 'active', %s) returning id",
        (user_id, project_id, bugfix_task_id),
    )
    question_id = one(
        conn,
        "insert into app.questions (session_id, owner_id, position, kind, topic, text,"
        " cited_chunk_ids) values (%s, %s, 1, 'standard', 'design', 'Why?', %s)"
        " returning id",
        (session_id, user_id, [chunk_id]),
    )
    answer_id = one(
        conn,
        "insert into app.answers (question_id, owner_id, text) values (%s, %s, 'Because.')"
        " returning id",
        (question_id, user_id),
    )
    evaluation_id = one(
        conn,
        "insert into app.evaluations (answer_id, owner_id, scores, rationale, judge_model)"
        " values (%s, %s, '{}', '{}', 'test') returning id",
        (answer_id, user_id),
    )
    conn.commit()
    return {
        "user_id": user_id,
        "project_id": project_id,
        "chunk_id": chunk_id,
        "bugfix_task_id": bugfix_task_id,
        "session_id": session_id,
        "question_id": question_id,
        "answer_id": answer_id,
        "evaluation_id": evaluation_id,
    }


def one(conn: psycopg.Connection[TupleRow], query: str, params: tuple[Any, ...]) -> Any:
    row = conn.execute(query, params).fetchone()
    assert row is not None
    return row[0]


def act_as(conn: psycopg.Connection[TupleRow], user_id: uuid.UUID) -> None:
    """Switches the current transaction to the authenticated role with the user's JWT claims."""
    conn.execute("set local role authenticated")
    conn.execute(
        "select set_config('request.jwt.claims', %s, true)",
        (json.dumps({"sub": str(user_id), "role": "authenticated"}),),
    )
