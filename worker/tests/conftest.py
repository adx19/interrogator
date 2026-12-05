import hashlib
import io
import tempfile
import urllib.error
import urllib.request
from collections.abc import Callable, Iterator
from email.message import Message
from pathlib import Path
from typing import IO, Any

import psycopg
import pytest
from core import embed
from core.embed import DIMENSIONS, QUERY_INSTRUCTION
from db.testing import migrated_database
from psycopg.rows import TupleRow

from worker import fetch


@pytest.fixture(scope="session")
def database_url() -> Iterator[str]:
    """A fresh migrated database for the worker tests, dropped afterwards."""
    with migrated_database() as url:
        yield url


@pytest.fixture
def conn(database_url: str) -> Iterator[psycopg.Connection[TupleRow]]:
    """An autocommit connection on an empty jobs table, as the worker uses it."""
    with psycopg.connect(database_url, autocommit=True) as conn:
        conn.execute("delete from app.jobs")
        yield conn


def add_job(
    conn: psycopg.Connection[TupleRow],
    *,
    kind: str = "ingest",
    payload: str = "{}",
    status: str = "queued",
    attempts: int = 0,
    locked_by: str | None = None,
    locked_minutes_ago: int | None = None,
    run_after_hours: int = 0,
) -> int:
    row = conn.execute(
        "insert into app.jobs (kind, payload, status, attempts, locked_by, locked_at,"
        " run_after) values (%s, %s, %s, %s, %s, now() - make_interval(mins => %s),"
        " now() + make_interval(hours => %s)) returning id",
        (
            kind,
            payload,
            status,
            attempts,
            locked_by,
            locked_minutes_ago,
            run_after_hours,
        ),
    ).fetchone()
    assert row is not None
    return int(row[0])


def job_row(conn: psycopg.Connection[TupleRow], job_id: int) -> dict[str, Any]:
    cur = conn.execute(
        "select status, attempts, locked_at, locked_by, last_error,"
        " extract(epoch from run_after - now())::int as delay"
        " from app.jobs where id = %s",
        (job_id,),
    )
    row = cur.fetchone()
    assert row is not None and cur.description is not None
    return {
        column.name: value for column, value in zip(cur.description, row, strict=True)
    }


Route = bytes | int | tuple[int, bytes] | Callable[[], IO[bytes]]


class FakeWeb:
    """Stands in for the network: maps each URL to a body, an HTTP status or a stream.

    A key "METHOD url" (for example "DELETE https://...") matches only that method.
    """

    def __init__(self, routes: dict[str, Route]) -> None:
        self.routes = routes
        self.requests: list[urllib.request.Request] = []

    def __call__(self, request: urllib.request.Request) -> IO[bytes]:
        self.requests.append(request)
        url = request.full_url
        route = self.routes.get(
            f"{request.get_method()} {url}", self.routes.get(url, 404)
        )
        if isinstance(route, int):
            raise urllib.error.HTTPError(
                request.full_url, route, "error", Message(), None
            )
        if isinstance(route, tuple):  # an error status that comes with a body
            raise urllib.error.HTTPError(
                request.full_url, route[0], "error", Message(), io.BytesIO(route[1])
            )
        if isinstance(route, bytes):
            return io.BytesIO(route)
        return route()


def fake_vector(text: str) -> list[float]:
    """A fixed 384-number vector for a text, so tests need no model."""
    digest = hashlib.sha256(text.encode("utf-8")).digest()
    return [(digest[i % len(digest)] + i % 7) / 300 for i in range(DIMENSIONS)]


class FakeEmbedder:
    """Records what it embeds; bad_at gives one wrong-sized vector to break a store."""

    def __init__(self, bad_at: int | None = None) -> None:
        self.bad_at = bad_at
        self.texts: list[str] = []

    def embed_passages(self, texts: list[str]) -> list[list[float]]:
        vectors = []
        for text in texts:
            vector = fake_vector(text)
            if self.bad_at is not None and len(self.texts) == self.bad_at:
                vector = vector[:-1]
            self.texts.append(text)
            vectors.append(vector)
        return vectors

    def embed_queries(self, texts: list[str]) -> list[list[float]]:
        return [fake_vector(QUERY_INSTRUCTION + text) for text in texts]


@pytest.fixture(autouse=True)
def embedder(monkeypatch: pytest.MonkeyPatch) -> FakeEmbedder:
    """Every worker test uses the fake embedder unless it installs another one."""
    fake = FakeEmbedder()
    monkeypatch.setattr(embed, "get_embedder", lambda: fake)
    return fake


TEST_SUPABASE_URL = "https://test-project.supabase.co"


@pytest.fixture
def temp_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Where the handler's temp folders go, so the test can see what is left."""
    root = tmp_path / "temp"
    root.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(root))
    return root


@pytest.fixture
def env(database_url: str, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", database_url)
    monkeypatch.setenv("SUPABASE_URL", TEST_SUPABASE_URL)
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service-key")


@pytest.fixture
def web(monkeypatch: pytest.MonkeyPatch) -> Callable[[dict[str, Route]], FakeWeb]:
    def install(routes: dict[str, Route]) -> FakeWeb:
        fake = FakeWeb(routes)
        monkeypatch.setattr(fetch, "open_url", fake)
        return fake

    return install
