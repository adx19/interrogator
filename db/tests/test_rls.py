import psycopg
import pytest
from conftest import act_as, one, seed_user

USER_TABLES = [
    "projects",
    "chunks",
    "interview_sessions",
    "questions",
    "answers",
    "evaluations",
]

BUGFIX_VISIBLE_COLUMNS = (
    "id, project_id, owner_id, level, file_path, symptom, buggy_code, original_code"
)


@pytest.mark.parametrize("table", USER_TABLES)
def test_user_cannot_see_or_change_another_users_rows(db_url: str, table: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        b = seed_user(conn)
        act_as(conn, a["user_id"])
        count = f"select count(*) from {table} where owner_id = %s"

        assert one(conn, count, (a["user_id"],)) == 1
        assert one(conn, count, (b["user_id"],)) == 0
        changed = conn.execute(
            f"update {table} set owner_id = owner_id where owner_id = %s",
            (b["user_id"],),
        )
        assert changed.rowcount == 0
        deleted = conn.execute(
            f"delete from {table} where owner_id = %s", (b["user_id"],)
        )
        assert deleted.rowcount == 0


def test_user_cannot_insert_a_row_owned_by_another_user(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        b = seed_user(conn)
        act_as(conn, a["user_id"])

        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(
                "insert into projects (owner_id, name, source_type)"
                " values (%s, 'stolen', 'zip')",
                (b["user_id"],),
            )


def test_user_cannot_see_another_users_profile(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        b = seed_user(conn)
        act_as(conn, a["user_id"])
        count = "select count(*) from profiles where id = %s"

        assert one(conn, count, (a["user_id"],)) == 1
        assert one(conn, count, (b["user_id"],)) == 0


def test_expected_fix_is_never_readable_by_the_user(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        act_as(conn, a["user_id"])

        rows = conn.execute(
            f"select {BUGFIX_VISIBLE_COLUMNS} from bugfix_tasks"
        ).fetchall()
        assert [row[0] for row in rows] == [a["bugfix_task_id"]]

        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("select expected_fix from bugfix_tasks")


@pytest.mark.parametrize(
    ("table", "insert"),
    [
        ("jobs", "insert into jobs (kind, payload) values ('ingest', '{}')"),
        ("usage", "insert into usage (scope, day) values ('global', current_date)"),
        (
            "schema_migrations",
            "insert into schema_migrations (filename) values ('9999_fake.sql')",
        ),
    ],
)
def test_service_only_tables_are_closed_to_users(
    db_url: str, table: str, insert: str
) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        conn.execute("insert into jobs (kind, payload) values ('ingest', '{}')")
        conn.execute(
            "insert into usage (scope, day) values ('global', current_date)"
            " on conflict do nothing"
        )
        conn.commit()
        act_as(conn, a["user_id"])

        assert one(conn, f"select count(*) from {table}", ()) == 0
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(insert)
