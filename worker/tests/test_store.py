import logging
import uuid
from collections.abc import Callable

import psycopg
import pytest
from conftest import (
    TEST_SUPABASE_URL,
    FakeEmbedder,
    FakeWeb,
    Route,
    add_job,
    fake_vector,
    job_row,
)
from core import embed
from psycopg.rows import TupleRow
from test_ingest import add_project, github_routes, project, tarball, zipped

from worker.chunks import Chunk
from worker.main import HANDLERS, run_once
from worker.store import embedding_text

APP = b"def add(a, b):\n    return a + b\n\n\ndef sub(a, b):\n    return a - b\n"
ZIP_URL = f"{TEST_SUPABASE_URL}/storage/v1/object/uploads/u/p.zip"


def owner_of(conn: psycopg.Connection[TupleRow], project_id: uuid.UUID) -> uuid.UUID:
    row = conn.execute(
        "select owner_id from app.projects where id = %s", (project_id,)
    ).fetchone()
    assert row is not None
    return uuid.UUID(str(row[0]))


def chunk_count(conn: psycopg.Connection[TupleRow], project_id: uuid.UUID) -> int:
    row = conn.execute(
        "select count(*) from app.chunks where project_id = %s", (project_id,)
    ).fetchone()
    assert row is not None
    return int(row[0])


def run_ingest(conn: psycopg.Connection[TupleRow], project_id: uuid.UUID) -> int:
    job_id = add_job(conn, payload=f'{{"project_id": "{project_id}"}}')
    run_once(conn, "worker-1", HANDLERS)
    return job_id


def test_embedding_text_puts_path_symbol_and_kind_first() -> None:
    method = Chunk(
        "src/a.py", "Ledger.record", "method", 3, 5, "python", "def record(self):"
    )
    readme = Chunk("README.md", None, "readme", 1, 1, "markdown", "# Hi")

    assert (
        embedding_text(method) == "src/a.py | Ledger.record | method\ndef record(self):"
    )
    assert embedding_text(readme) == "README.md | readme\n# Hi"


@pytest.mark.usefixtures("env")
def test_ingest_stores_every_chunk_with_its_vector(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
    embedder: FakeEmbedder,
) -> None:
    project_id = add_project(conn)
    owner = owner_of(conn, project_id)
    web(
        github_routes(
            tarball({"repo/app.py": APP, "repo/README.md": b"# Demo\nHello\n"})
        )
    )

    job_id = run_ingest(conn, project_id)

    assert job_row(conn, job_id)["status"] == "done"
    assert project(conn, project_id)[:2] == ("ready", None)
    rows = conn.execute(
        "select owner_id, file_path, symbol, kind, start_line, end_line, language,"
        " vector_dims(embedding) from app.chunks where project_id = %s"
        ' order by file_path collate "C", kind, start_line',
        (project_id,),
    ).fetchall()
    assert rows == [
        (owner, "README.md", None, "readme", 1, 2, "markdown", 384),
        (owner, "app.py", None, "file_summary", 1, 6, "python", 384),
        (owner, "app.py", "add", "function", 1, 2, "python", 384),
        (owner, "app.py", "sub", "function", 5, 6, "python", 384),
    ]
    text = "app.py | add | function\ndef add(a, b):\n    return a + b"
    assert text in embedder.texts
    stored = conn.execute(
        "select content, embedding::text from app.chunks"
        " where project_id = %s and symbol = 'add'",
        (project_id,),
    ).fetchone()
    assert stored is not None
    assert stored[0] == "def add(a, b):\n    return a + b"
    vector = [float(x) for x in stored[1].strip("[]").split(",")]
    assert vector == pytest.approx(fake_vector(text), abs=1e-6)


@pytest.mark.usefixtures("env")
def test_rerun_replaces_the_chunks(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
) -> None:
    project_id = add_project(conn)
    web(github_routes(tarball({"repo/app.py": APP})))

    run_ingest(conn, project_id)
    first = chunk_count(conn, project_id)
    run_ingest(conn, project_id)

    assert first == 3
    assert chunk_count(conn, project_id) == 3
    assert project(conn, project_id)[0] == "ready"


@pytest.mark.usefixtures("env")
def test_failure_halfway_leaves_no_chunks_then_the_retry_succeeds(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    code = "".join(f"def f{i}(): pass\n" for i in range(150)).encode()
    project_id = add_project(conn)
    web(github_routes(tarball({"repo/many.py": code})))
    # Chunk 100 gets a wrong-sized vector: the second batch of 64 fails to insert.
    monkeypatch.setattr(embed, "get_embedder", lambda: FakeEmbedder(bad_at=100))

    job_id = run_ingest(conn, project_id)

    row = job_row(conn, job_id)
    assert (row["status"], row["attempts"]) == ("queued", 1)
    assert project(conn, project_id)[:2] == ("embedding", None)
    assert chunk_count(conn, project_id) == 0

    monkeypatch.setattr(embed, "get_embedder", lambda: FakeEmbedder())
    conn.execute("update app.jobs set run_after = now() where id = %s", (job_id,))
    run_once(conn, "worker-1", HANDLERS)

    assert job_row(conn, job_id)["status"] == "done"
    assert project(conn, project_id)[0] == "ready"
    assert chunk_count(conn, project_id) == 151


@pytest.mark.usefixtures("env")
def test_zip_upload_is_deleted_after_success(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
) -> None:
    project_id = add_project(
        conn, source_type="zip", source_url="", storage_path="u/p.zip"
    )
    fake = web({ZIP_URL: zipped({"a.py": APP})})

    run_ingest(conn, project_id)

    assert project(conn, project_id)[0] == "ready"
    assert [(r.get_method(), r.full_url) for r in fake.requests] == [
        ("GET", ZIP_URL),
        ("DELETE", ZIP_URL),
    ]
    delete = fake.requests[1]
    assert delete.get_header("Authorization") == "Bearer service-key"
    assert delete.get_header("Apikey") == "service-key"


@pytest.mark.usefixtures("env")
def test_zip_upload_is_kept_after_failure(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    project_id = add_project(
        conn, source_type="zip", source_url="", storage_path="u/p.zip"
    )
    fake = web({ZIP_URL: zipped({"a.py": APP})})
    monkeypatch.setattr(embed, "get_embedder", lambda: FakeEmbedder(bad_at=0))

    run_ingest(conn, project_id)

    assert project(conn, project_id)[0] != "ready"
    assert [r.get_method() for r in fake.requests] == ["GET"]


@pytest.mark.usefixtures("env")
def test_failed_upload_delete_does_not_fail_the_job(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
    caplog: pytest.LogCaptureFixture,
) -> None:
    project_id = add_project(
        conn, source_type="zip", source_url="", storage_path="u/p.zip"
    )
    web({ZIP_URL: zipped({"a.py": APP}), f"DELETE {ZIP_URL}": 500})

    with caplog.at_level(logging.WARNING):
        job_id = run_ingest(conn, project_id)

    assert job_row(conn, job_id)["status"] == "done"
    assert project(conn, project_id)[0] == "ready"
    assert "upload delete failed" in caplog.text
    assert "service-key" not in caplog.text
    assert "u/p.zip" not in caplog.text
