import io
import logging
import tarfile
import uuid
import zipfile
from collections.abc import Callable
from pathlib import Path

import psycopg
import pytest
from conftest import FakeWeb, Route, add_job, job_row
from core.queue import Job
from psycopg.rows import TupleRow

from worker import extract
from worker.errors import (
    INVALID_URL,
    NO_SOURCE,
    NOT_FOUND,
    TOO_MANY_CHUNKS,
    UNEXPECTED,
    UNREADABLE,
    UNSAFE,
    IngestError,
)
from worker.ingest import ingest
from worker.main import HANDLERS, run_once

SHA = "0123456789abcdef0123456789abcdef01234567"
SUPABASE_URL = "https://test-project.supabase.co"


def tarball(files: dict[str, bytes]) -> bytes:
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w:gz") as tar:
        for name, data in files.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    return buffer.getvalue()


def zipped(files: dict[str, bytes]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as zf:
        for name, data in files.items():
            zf.writestr(name, data)
    return buffer.getvalue()


def github_routes(archive: bytes) -> dict[str, Route]:
    return {
        "https://api.github.com/repos/octo/hello": b'{"default_branch": "main"}',
        "https://api.github.com/repos/octo/hello/commits/main": SHA.encode(),
        f"https://codeload.github.com/octo/hello/tar.gz/{SHA}": archive,
    }


def add_project(conn: psycopg.Connection[TupleRow], **columns: str) -> uuid.UUID:
    user_id = uuid.uuid4()
    conn.execute("insert into auth.users (id) values (%s)", (user_id,))
    values = {
        "source_type": "github",
        "source_url": "https://github.com/octo/hello",
        **columns,
    }
    row = conn.execute(
        "insert into app.projects (owner_id, name, source_type, source_url, storage_path)"
        " values (%s, 'demo', %s, %s, %s) returning id",
        (
            user_id,
            values["source_type"],
            values["source_url"],
            values.get("storage_path"),
        ),
    ).fetchone()
    assert row is not None
    return uuid.UUID(str(row[0]))


def project(
    conn: psycopg.Connection[TupleRow], project_id: uuid.UUID
) -> tuple[str | None, ...]:
    row = conn.execute(
        "select status, error, commit_sha from app.projects where id = %s",
        (project_id,),
    ).fetchone()
    assert row is not None
    return tuple(row)


def counts(
    conn: psycopg.Connection[TupleRow], project_id: uuid.UUID
) -> tuple[int, ...]:
    row = conn.execute(
        "select files_kept, files_skipped, secret_files_skipped, secrets_redacted"
        " from app.projects where id = %s",
        (project_id,),
    ).fetchone()
    assert row is not None
    return tuple(row)


def job_for(project_id: uuid.UUID, attempts: int = 1) -> Job:
    return Job(0, "ingest", {"project_id": str(project_id)}, attempts, 3)


@pytest.mark.usefixtures("env")
def test_github_project_is_fetched_and_extracted(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
    temp_root: Path,
) -> None:
    project_id = add_project(conn)
    web(
        github_routes(
            tarball(
                {
                    "octo-hello-0123/README.md": b"# hi",
                    "octo-hello-0123/app.py": b"print('hi')",
                    "octo-hello-0123/node_modules/x.js": b"x",
                }
            )
        )
    )

    ingest(job_for(project_id))

    assert project(conn, project_id) == ("ready", None, SHA)
    assert counts(conn, project_id) == (2, 1, 0, 0)
    assert list(temp_root.iterdir()) == []


@pytest.mark.usefixtures("env")
def test_repo_with_links_ingests_without_them(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
    temp_root: Path,
) -> None:
    project_id = add_project(conn)
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w:gz") as tar:
        for name, data in (
            ("octo-hello-0123/README.md", b"# hi"),
            ("octo-hello-0123/app.py", b"print('hi')"),
        ):
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
        for name, kind, target in (
            ("octo-hello-0123/link.py", tarfile.SYMTYPE, "app.py"),
            ("octo-hello-0123/hard.py", tarfile.LNKTYPE, "octo-hello-0123/app.py"),
        ):
            info = tarfile.TarInfo(name)
            info.type = kind
            info.linkname = target
            tar.addfile(info)
    web(github_routes(buffer.getvalue()))

    ingest(job_for(project_id))

    assert project(conn, project_id) == ("ready", None, SHA)
    assert counts(conn, project_id) == (2, 2, 0, 0)  # both links counted as skipped
    paths = conn.execute(
        "select distinct file_path from app.chunks where project_id = %s",
        (project_id,),
    ).fetchall()
    assert sorted(path for (path,) in paths) == ["README.md", "app.py"]


@pytest.mark.usefixtures("env")
def test_zip_project_is_fetched_from_storage(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
    temp_root: Path,
) -> None:
    project_id = add_project(
        conn, source_type="zip", source_url="", storage_path="u/p.zip"
    )
    fake = web(
        {
            f"{SUPABASE_URL}/storage/v1/object/uploads/u/p.zip": zipped(
                {"a.py": b"x = 1"}
            )
        }
    )

    ingest(job_for(project_id))

    assert [r.get_method() for r in fake.requests] == ["GET", "DELETE"]
    assert project(conn, project_id)[0] == "ready"
    assert list(temp_root.iterdir()) == []


@pytest.mark.usefixtures("env")
def test_failure_before_the_last_attempt_leaves_the_project_retrying(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
    temp_root: Path,
) -> None:
    project_id = add_project(conn)
    web({"https://api.github.com/repos/octo/hello": 500})

    with pytest.raises(IngestError):
        ingest(job_for(project_id, attempts=1))

    assert project(conn, project_id) == ("fetching", None, None)
    assert list(temp_root.iterdir()) == []


@pytest.mark.usefixtures("env")
@pytest.mark.parametrize(
    ("archive", "message"),
    [
        (None, NOT_FOUND),
        (tarball({"repo/ok.txt": b"x", "../evil": b"x"}), UNSAFE),
    ],
)
def test_last_attempt_failure_marks_the_project_failed(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
    temp_root: Path,
    archive: bytes | None,
    message: str,
) -> None:
    project_id = add_project(conn)
    web(github_routes(archive) if archive else {})

    with pytest.raises(IngestError):
        ingest(job_for(project_id, attempts=3))

    assert project(conn, project_id)[:2] == ("failed", message)
    assert list(temp_root.iterdir()) == []


@pytest.mark.usefixtures("env")
def test_unexpected_error_shows_only_a_generic_message(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
    temp_root: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    project_id = add_project(conn)
    web(github_routes(tarball({"repo/a.py": b"x"})))

    def broken(archive: Path, dest: Path) -> Path:
        raise RuntimeError(f"disk error in {dest} with service-key")

    monkeypatch.setattr(extract, "extract_tar", broken)

    with pytest.raises(RuntimeError):
        ingest(job_for(project_id, attempts=3))

    assert project(conn, project_id)[:2] == ("failed", UNEXPECTED)
    assert list(temp_root.iterdir()) == []


@pytest.mark.usefixtures("env")
def test_worker_runs_ingest_and_records_the_final_failure(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
    temp_root: Path,
) -> None:
    project_id = add_project(conn)
    web({})
    job_id = add_job(conn, payload=f'{{"project_id": "{project_id}"}}', attempts=2)

    run_once(conn, "worker-1", HANDLERS)

    status, error, _ = project(conn, project_id)
    assert (status, error) == ("failed", NOT_FOUND)
    row = job_row(conn, job_id)
    assert row["status"] == "failed"
    assert row["last_error"] == f"PermanentIngestError: {NOT_FOUND}"
    assert "Traceback" not in row["last_error"]


@pytest.mark.usefixtures("env")
@pytest.mark.parametrize(
    ("archive", "message"),
    [
        (None, NOT_FOUND),
        (tarball({"repo/ok.txt": b"x", "../evil": b"x"}), UNSAFE),
        (b"not an archive", UNREADABLE),
    ],
)
def test_permanent_error_fails_after_one_attempt(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
    temp_root: Path,
    archive: bytes | None,
    message: str,
) -> None:
    project_id = add_project(conn)
    web(github_routes(archive) if archive else {})
    job_id = add_job(conn, payload=f'{{"project_id": "{project_id}"}}')

    run_once(conn, "worker-1", HANDLERS)

    assert project(conn, project_id)[:2] == ("failed", message)
    row = job_row(conn, job_id)
    assert (row["status"], row["attempts"]) == ("failed", 1)
    assert list(temp_root.iterdir()) == []


@pytest.mark.usefixtures("env")
def test_invalid_stored_url_fails_after_one_attempt(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
) -> None:
    project_id = add_project(conn, source_url="https://evil.com/octo/hello")
    fake = web({})
    job_id = add_job(conn, payload=f'{{"project_id": "{project_id}"}}')

    run_once(conn, "worker-1", HANDLERS)

    assert project(conn, project_id)[:2] == ("failed", INVALID_URL)
    assert job_row(conn, job_id)["attempts"] == 1
    assert fake.requests == []


@pytest.mark.usefixtures("env")
def test_network_error_still_retries(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
) -> None:
    project_id = add_project(conn)
    web({"https://api.github.com/repos/octo/hello": 503})
    job_id = add_job(conn, payload=f'{{"project_id": "{project_id}"}}')

    run_once(conn, "worker-1", HANDLERS)

    row = job_row(conn, job_id)
    assert (row["status"], row["attempts"]) == ("queued", 1)
    assert 28 <= row["delay"] <= 30
    assert project(conn, project_id)[:2] == ("fetching", None)


@pytest.mark.usefixtures("env")
def test_secrets_never_reach_the_database_or_logs(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
    caplog: pytest.LogCaptureFixture,
) -> None:
    in_code = "hunter2-" + "in-code"
    in_env_file = "env-" + "file-secret"
    project_id = add_project(conn)
    web(
        github_routes(
            tarball(
                {
                    "repo/settings.py": f"DEBUG = 1\npassword = '{in_code}'\n".encode(),
                    "repo/.env": f"API_KEY={in_env_file}\n".encode(),
                    "repo/README.md": b"# demo",
                }
            )
        )
    )
    job_id = add_job(conn, payload=f'{{"project_id": "{project_id}"}}')

    with caplog.at_level(logging.DEBUG):
        run_once(conn, "worker-1", HANDLERS)

    assert job_row(conn, job_id)["status"] == "done"
    assert counts(conn, project_id) == (2, 0, 1, 1)
    stored = conn.execute(
        "select (select row_to_json(p)::text from app.projects p where p.id = %s)"
        " || (select string_agg(row_to_json(j)::text, '') from app.jobs j)"
        " || (select string_agg(content, '') from app.chunks c where c.project_id = %s)",
        (project_id, project_id),
    ).fetchone()
    assert stored is not None
    for secret in (in_code, in_env_file):
        assert secret not in stored[0]
        assert secret not in caplog.text


@pytest.mark.usefixtures("env")
def test_project_without_code_fails_permanently(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
    temp_root: Path,
) -> None:
    project_id = add_project(conn)
    web(github_routes(tarball({"repo/README.md": b"# docs", "repo/notes.txt": b"x"})))
    job_id = add_job(conn, payload=f'{{"project_id": "{project_id}"}}')

    run_once(conn, "worker-1", HANDLERS)

    assert project(conn, project_id)[:2] == ("failed", NO_SOURCE)
    assert counts(conn, project_id) == (1, 1, 0, 0)
    assert (job_row(conn, job_id)["status"], job_row(conn, job_id)["attempts"]) == (
        "failed",
        1,
    )
    assert list(temp_root.iterdir()) == []


@pytest.mark.usefixtures("env")
def test_project_over_3000_chunks_fails_permanently(
    conn: psycopg.Connection[TupleRow],
    web: Callable[[dict[str, Route]], FakeWeb],
    temp_root: Path,
) -> None:
    code = "".join(f"def f{i}(): pass\n" for i in range(3000)).encode()
    project_id = add_project(conn)
    web(github_routes(tarball({"repo/many.py": code})))
    job_id = add_job(conn, payload=f'{{"project_id": "{project_id}"}}')

    run_once(conn, "worker-1", HANDLERS)

    assert project(conn, project_id)[:2] == ("failed", TOO_MANY_CHUNKS)
    row = job_row(conn, job_id)
    assert (row["status"], row["attempts"]) == ("failed", 1)
    assert list(temp_root.iterdir()) == []
