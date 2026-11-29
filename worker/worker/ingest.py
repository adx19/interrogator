"""The "ingest" job: fetch a project's source and extract it safely into a temp folder.

Later blocks add stages after extract (secret filter, parse, chunk, embed); for now the
job completes once the source is extracted. The temp folder is always deleted.
"""

import os
import tempfile
from pathlib import Path

import psycopg
from core.github import parse_github_url
from core.queue import Job, PermanentError
from psycopg.rows import TupleRow

from worker import extract, fetch
from worker.errors import INVALID_URL, UNEXPECTED, IngestError, ingest_error


def ingest(job: Job) -> None:
    project_id = job.payload["project_id"]
    with psycopg.connect(
        os.environ["DATABASE_URL"], autocommit=True, connect_timeout=5
    ) as conn:
        row = conn.execute(
            "select source_type, source_url, storage_path from app.projects where id = %s",
            (project_id,),
        ).fetchone()
        if row is None:
            raise ingest_error(UNEXPECTED)
        source_type, source_url, storage_path = row
        conn.execute(
            "update app.projects set status = 'fetching', error = null where id = %s",
            (project_id,),
        )
        try:
            with tempfile.TemporaryDirectory(prefix="interrogator-") as folder:
                _fetch_and_extract(
                    conn,
                    project_id,
                    source_type,
                    source_url,
                    storage_path,
                    Path(folder),
                )
        except Exception as error:
            if job.attempts >= job.max_attempts or isinstance(error, PermanentError):
                # Only messages written for users reach the project; anything else is
                # replaced, so paths, keys and traces never show.
                message = (
                    error.user_message if isinstance(error, IngestError) else UNEXPECTED
                )
                conn.execute(
                    "update app.projects set status = 'failed', error = %s where id = %s",
                    (message, project_id),
                )
            raise


def _fetch_and_extract(
    conn: psycopg.Connection[TupleRow],
    project_id: str,
    source_type: str,
    source_url: str | None,
    storage_path: str | None,
    folder: Path,
) -> Path:
    """Returns the extracted source root inside folder."""
    if source_type == "github":
        repo = parse_github_url(source_url or "")
        if repo is None:
            raise ingest_error(INVALID_URL)
        sha = fetch.latest_sha(repo)
        conn.execute(
            "update app.projects set commit_sha = %s where id = %s", (sha, project_id)
        )
        archive = folder / "source.tar.gz"
        fetch.download_github(repo, sha, archive)
        return extract.extract_tar(archive, folder / "source")
    if not storage_path:
        raise ingest_error(UNEXPECTED)
    archive = folder / "source.zip"
    fetch.download_upload(storage_path, archive)
    return extract.extract_zip(archive, folder / "source")
