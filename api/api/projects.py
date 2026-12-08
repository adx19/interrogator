"""Project routes. Zip uploads go from the browser straight to Supabase Storage with the
user's own token; the API only records the path after checking it is the caller's."""

import re
import uuid
from datetime import UTC, datetime
from typing import Annotated, Any

import psycopg
from core.github import parse_github_url
from core.interview.session import UserDB
from core.quota import next_reset
from fastapi import APIRouter, Depends, Response
from psycopg.rows import TupleRow
from pydantic import BaseModel, ConfigDict, Field

from api.database import user_session
from api.errors import ApiError

router = APIRouter()

MAX_PROJECTS = 5  # per user in total
# New projects per Pacific day; the real limit is the 5 in app.consume_project_slot,
# this copy is for display (GET /usage).
MAX_NEW_PROJECTS_PER_DAY = 5
_UPLOAD = re.compile(r"([0-9a-f-]{36})/([0-9a-f-]{36})\.zip")
_COLUMNS = (
    "id, name, source_type, source_url, commit_sha, status, error, files_kept,"
    " files_skipped, secret_files_skipped, secrets_redacted, created_at,"
    # Counted through RLS like everything else; 0 until the project is ready.
    " (select count(*) from app.chunks c where c.project_id = projects.id) as chunks"
)


def not_found() -> ApiError:
    return ApiError(404, "not_found", "Project not found.")


class NewProject(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=100)
    source_url: str | None = Field(default=None, max_length=300)
    storage_path: str | None = Field(default=None, max_length=200)


def _project(
    conn: psycopg.Connection[TupleRow], where: str, *params: Any
) -> list[dict[str, Any]]:
    cur = conn.execute(f"select {_COLUMNS} from app.projects {where}", params)
    assert cur.description is not None
    names = [column.name for column in cur.description]
    return [dict(zip(names, row, strict=True)) for row in cur.fetchall()]


def _own_upload(path: str, user_id: str) -> bool:
    """True for exactly <caller's user id>/<uuid>.zip."""
    match = _UPLOAD.fullmatch(path)
    if match is None or match.group(1) != user_id:
        return False
    try:
        return str(uuid.UUID(match.group(2))) == match.group(2)
    except ValueError:
        return False


@router.post("/projects", status_code=202)
def create_project(
    body: NewProject, db: Annotated[UserDB, Depends(user_session)]
) -> dict[str, Any]:
    if (body.source_url is None) == (body.storage_path is None):
        raise ApiError(
            422, "invalid_source", "Give either a GitHub link or an uploaded zip."
        )
    if body.source_url is not None:
        repo = parse_github_url(body.source_url)
        if repo is None:
            raise ApiError(
                422,
                "invalid_url",
                "Use a public GitHub link like https://github.com/owner/repo.",
            )
        source: tuple[str, str | None, str | None] = (
            "github",
            f"https://github.com/{repo.owner}/{repo.repo}",
            None,
        )
    else:
        assert body.storage_path is not None
        if not _own_upload(body.storage_path, db.claims["sub"]):
            raise ApiError(422, "invalid_storage_path", "The upload path is not valid.")
        source = ("zip", None, body.storage_path)

    with db.transaction() as conn:
        # One create at a time per user, so two requests can't both pass the count.
        conn.execute(
            "select pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0))"
        )
        row = conn.execute("select count(*) from app.projects").fetchone()
        assert row is not None
        if row[0] >= MAX_PROJECTS:
            raise ApiError(
                409,
                "project_limit",
                f"You can keep up to {MAX_PROJECTS} projects. Delete one to add another.",
            )
        slot = conn.execute("select app.consume_project_slot()").fetchone()
        if slot is None or slot[0] is None:
            raise ApiError(
                429,
                "project_daily_limit",
                "You can add up to 5 new projects a day.",
                extra={"reset_at": next_reset(datetime.now(UTC)).isoformat()},
            )
        created = conn.execute(
            "insert into app.projects (owner_id, name, source_type, source_url,"
            " storage_path) values (auth.uid(), %s, %s, %s, %s) returning id",
            (body.name, *source),
        ).fetchone()
        assert created is not None
        conn.execute("select app.enqueue_ingest(%s)", (created[0],))
        return _project(conn, "where id = %s", created[0])[0]


@router.get("/projects")
def list_projects(db: Annotated[UserDB, Depends(user_session)]) -> list[dict[str, Any]]:
    with db.transaction() as conn:  # RLS: only the caller's projects
        return _project(conn, "order by created_at desc")


@router.get("/projects/{project_id}")
def get_project(
    project_id: uuid.UUID, db: Annotated[UserDB, Depends(user_session)]
) -> dict[str, Any]:
    with db.transaction() as conn:
        found = _project(conn, "where id = %s", project_id)
    if not found:
        raise not_found()
    return found[0]


@router.delete("/projects/{project_id}", status_code=204)
def delete_project(
    project_id: uuid.UUID, db: Annotated[UserDB, Depends(user_session)]
) -> Response:
    # The function checks the owner, removes the project and its jobs, and queues the
    # removal of a zip upload for the worker. false: no such project (or not theirs).
    with db.transaction() as conn:
        row = conn.execute("select app.delete_project(%s)", (project_id,)).fetchone()
    if row is None or not row[0]:
        raise not_found()
    return Response(status_code=204)
