import psycopg
import pytest
from conftest import seed_user, vector

OWNED_TABLES = [
    "projects",
    "chunks",
    "bugfix_tasks",
    "interview_sessions",
    "questions",
    "answers",
    "evaluations",
]


def test_vector_query_uses_hnsw_index(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        seed_user(conn)
        conn.execute("set enable_seqscan = off")
        plan = "\n".join(
            row[0]
            for row in conn.execute(
                "explain select id from app.chunks order by embedding <=> %s::vector limit 5",
                (vector(0.2),),
            )
        )

    assert "chunks_embedding_idx" in plan


def test_deleting_a_user_deletes_all_their_rows(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        doomed = seed_user(conn)
        kept = seed_user(conn)

        conn.execute("delete from auth.users where id = %s", (doomed["user_id"],))
        conn.commit()

        for user, expected in ((doomed, 0), (kept, 1)):
            for table in OWNED_TABLES:
                row = conn.execute(
                    f"select count(*) from app.{table} where owner_id = %s",
                    (user["user_id"],),
                ).fetchone()
                assert row == (expected,), table
            row = conn.execute(
                "select count(*) from app.profiles where id = %s", (user["user_id"],)
            ).fetchone()
            assert row == (expected,), "profiles"


@pytest.mark.parametrize(
    ("table", "column", "value"),
    [
        ("projects", "source_type", "svn"),
        ("projects", "status", "done"),
        ("chunks", "kind", "module"),
        ("bugfix_tasks", "level", "staff"),
        ("interview_sessions", "role", "qa"),
        ("interview_sessions", "level", "principal"),
        ("interview_sessions", "status", "paused"),
        ("interview_sessions", "verdict", "maybe"),
        ("questions", "kind", "trivia"),
        ("jobs", "status", "stuck"),
    ],
)
def test_invalid_values_are_rejected(
    db_url: str, table: str, column: str, value: str
) -> None:
    with psycopg.connect(db_url) as conn:
        seed_user(conn)
        conn.execute("insert into app.jobs (kind, payload) values ('ingest', '{}')")
        conn.commit()

        with pytest.raises(psycopg.errors.CheckViolation):
            conn.execute(f"update app.{table} set {column} = %s", (value,))


def test_answer_length_limit(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        user = seed_user(conn)
        update = "update app.answers set text = %s where id = %s"

        conn.execute(update, ("x" * 20000, user["answer_id"]))
        conn.commit()

        with pytest.raises(psycopg.errors.CheckViolation):
            conn.execute(update, ("x" * 20001, user["answer_id"]))


def test_public_schema_has_no_tables(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        rows = conn.execute(
            "select tablename from pg_tables where schemaname = 'public'"
        ).fetchall()

    assert rows == []


def test_project_file_counts_default_to_zero(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        user = seed_user(conn)
        row = conn.execute(
            "select files_kept, files_skipped, secret_files_skipped, secrets_redacted"
            " from app.projects where id = %s",
            (user["project_id"],),
        ).fetchone()

    assert row == (0, 0, 0, 0)


def test_config_chunks_are_allowed(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        user = seed_user(conn)
        conn.execute(
            "update app.chunks set kind = 'config' where id = %s", (user["chunk_id"],)
        )
