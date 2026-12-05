"""The "delete_upload" and "delete_account" jobs. Both need the service key, which only
the worker holds: users may add files to Storage but not remove them, and the API can't
delete a sign-in user.
"""

import json
import os
import urllib.error
import urllib.request
import uuid

import psycopg
from core.queue import Job

from worker import fetch
from worker.errors import DOWNLOAD_FAILED, UNEXPECTED, ingest_error


def _says_not_found(error: urllib.error.HTTPError) -> bool:
    """Supabase Storage reports a missing object as HTTP 400 with statusCode "404" in the body."""
    if error.code != 400:
        return False
    try:
        body = json.loads(error.read(2000))
    except (OSError, ValueError):
        return False
    return isinstance(body, dict) and str(body.get("statusCode")) == "404"


def _delete(url: str, headers: dict[str, str]) -> None:
    """DELETE a URL. Already gone counts as done; any other failure is retried."""
    request = urllib.request.Request(
        url, headers={"User-Agent": fetch.USER_AGENT, **headers}, method="DELETE"
    )
    try:
        with fetch.open_url(request):
            pass
    except urllib.error.HTTPError as error:
        gone = error.code == 404 or _says_not_found(error)
        error.close()
        if gone:
            return
        fetch.log_failure(url, error)
        raise ingest_error(DOWNLOAD_FAILED) from None
    except OSError as error:
        fetch.log_failure(url, error)
        raise ingest_error(DOWNLOAD_FAILED) from None


def _delete_object(storage_path: str) -> None:
    url, headers = fetch.storage_object(storage_path)  # also checks the path
    _delete(url, headers)


def delete_upload(job: Job) -> None:
    """Removes the zip of a project the user deleted."""
    _delete_object(str(job.payload.get("storage_path", "")))


def delete_account(job: Job) -> None:
    """Removes the user's uploads and job rows, then the sign-in user, whose deletion
    cascades to every row they own. Safe to run again after a failure: the user id stays
    in the payload until the very end."""
    try:
        user_id = str(uuid.UUID(str(job.payload.get("user_id", ""))))
    except ValueError:
        raise ingest_error(UNEXPECTED) from None
    with psycopg.connect(
        os.environ["DATABASE_URL"], autocommit=True, connect_timeout=5
    ) as conn:
        for (path,) in conn.execute(
            "select storage_path from app.projects"
            " where owner_id = %s and storage_path is not null",
            (user_id,),
        ).fetchall():
            _delete_object(path)
        conn.execute(
            "delete from app.jobs where id <> %s and status <> 'running' and ("
            " payload ->> 'user_id' = %s or payload ->> 'project_id' in"
            " (select id::text from app.projects where owner_id = %s))",
            (job.id, user_id, user_id),
        )
        base = os.environ["SUPABASE_URL"].rstrip("/")
        key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
        _delete(
            f"{base}/auth/v1/admin/users/{user_id}",
            {"apikey": key, "Authorization": f"Bearer {key}"},
        )
        conn.execute("update app.jobs set payload = '{}' where id = %s", (job.id,))
