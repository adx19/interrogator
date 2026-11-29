import psycopg
import pytest
from conftest import act_as, one, seed_user, vector

USER_TABLES = [
    "projects",
    "chunks",
    "interview_sessions",
    "questions",
    "answers",
    "evaluations",
]

WRITABLE_TABLES = [
    "projects",
    "interview_sessions",
    "questions",
    "answers",
    "evaluations",
]

BUGFIX_VISIBLE_COLUMNS = (
    "id, project_id, owner_id, level, file_path, symptom, buggy_code, original_code"
)


@pytest.mark.parametrize("table", USER_TABLES)
def test_user_cannot_see_another_users_rows(db_url: str, table: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        b = seed_user(conn)
        act_as(conn, a["user_id"])
        count = f"select count(*) from app.{table} where owner_id = %s"

        assert one(conn, count, (a["user_id"],)) == 1
        assert one(conn, count, (b["user_id"],)) == 0


@pytest.mark.parametrize("table", WRITABLE_TABLES)
def test_user_cannot_change_another_users_rows(db_url: str, table: str) -> None:
    with psycopg.connect(db_url) as conn:
        seed_user(conn)
        b = seed_user(conn)
        a = seed_user(conn)
        act_as(conn, a["user_id"])

        changed = conn.execute(
            f"update app.{table} set owner_id = owner_id where owner_id = %s",
            (b["user_id"],),
        )
        assert changed.rowcount == 0
        deleted = conn.execute(
            f"delete from app.{table} where owner_id = %s", (b["user_id"],)
        )
        assert deleted.rowcount == 0


def test_user_cannot_insert_a_row_owned_by_another_user(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        b = seed_user(conn)
        act_as(conn, a["user_id"])

        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(
                "insert into app.projects (owner_id, name, source_type)"
                " values (%s, 'stolen', 'zip')",
                (b["user_id"],),
            )


def test_user_cannot_see_another_users_profile(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        b = seed_user(conn)
        act_as(conn, a["user_id"])
        count = "select count(*) from app.profiles where id = %s"

        assert one(conn, count, (a["user_id"],)) == 1
        assert one(conn, count, (b["user_id"],)) == 0


def test_expected_fix_is_never_readable_by_the_user(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        act_as(conn, a["user_id"])

        rows = conn.execute(
            f"select {BUGFIX_VISIBLE_COLUMNS} from app.bugfix_tasks"
        ).fetchall()
        assert [row[0] for row in rows] == [a["bugfix_task_id"]]

        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("select expected_fix from app.bugfix_tasks")


@pytest.mark.parametrize(
    "statement",
    [
        (
            "insert into app.chunks (project_id, owner_id, file_path, kind, start_line,"
            " end_line, language, content, embedding)"
            " values (%(project_id)s, %(user_id)s, 'b.py', 'function', 1, 2, 'python',"
            " 'pass', %(embedding)s)"
        ),
        "update app.chunks set content = 'changed' where id = %(chunk_id)s",
        "delete from app.chunks where id = %(chunk_id)s",
        (
            "insert into app.bugfix_tasks (project_id, owner_id, level, file_path, symptom,"
            " buggy_code, original_code, expected_fix)"
            " values (%(project_id)s, %(user_id)s, 'senior', 'b.py', 's', 'b', 'o', 'f')"
        ),
        "update app.bugfix_tasks set symptom = 'changed' where id = %(bugfix_task_id)s",
        "delete from app.bugfix_tasks where id = %(bugfix_task_id)s",
    ],
)
def test_worker_tables_are_read_only_for_users(db_url: str, statement: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        act_as(conn, a["user_id"])

        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(statement, {**a, "embedding": vector(0.3)})


@pytest.mark.parametrize(
    ("table", "insert"),
    [
        ("jobs", "insert into app.jobs (kind, payload) values ('ingest', '{}')"),
        ("usage", "insert into app.usage (scope, day) values ('global', current_date)"),
        (
            "schema_migrations",
            "insert into app.schema_migrations (filename) values ('9999_fake.sql')",
        ),
    ],
)
def test_service_only_tables_are_closed_to_users(
    db_url: str, table: str, insert: str
) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        act_as(conn, a["user_id"])

        with pytest.raises(psycopg.errors.InsufficientPrivilege), conn.transaction():
            conn.execute(f"select count(*) from app.{table}")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(insert)


@pytest.mark.parametrize("table", ["projects", "chunks", "bugfix_tasks", "jobs"])
def test_anon_role_has_no_access(db_url: str, table: str) -> None:
    with psycopg.connect(db_url) as conn:
        conn.execute("set local role anon")

        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(f"select count(*) from app.{table}")


def test_topic_matches_are_owner_read_only(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        b = seed_user(conn)
        conn.execute(
            "insert into app.topic_matches"
            " (project_id, owner_id, topic_id, chunk_id, rank, score)"
            " values (%s, %s, 'caching', %s, 1, 0.9)",
            (a["project_id"], a["user_id"], a["chunk_id"]),
        )
        conn.commit()
        count = "select count(*) from app.topic_matches where project_id = %s"

        act_as(conn, b["user_id"])
        assert one(conn, count, (a["project_id"],)) == 0
        conn.rollback()

        act_as(conn, a["user_id"])
        assert one(conn, count, (a["project_id"],)) == 1
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(
                "insert into app.topic_matches"
                " (project_id, owner_id, topic_id, chunk_id, rank, score)"
                " values (%s, %s, 'caching', %s, 2, 0.5)",
                (a["project_id"], a["user_id"], a["chunk_id"]),
            )
