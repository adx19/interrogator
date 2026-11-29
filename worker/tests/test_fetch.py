import io
import urllib.error
import urllib.request
from collections.abc import Callable
from email.message import Message
from pathlib import Path
from typing import IO

import pytest
from core.github import GitHubRepo

from worker import fetch
from worker.errors import DOWNLOAD_FAILED, MAX_BYTES, NOT_FOUND, TOO_LARGE, IngestError
from worker.fetch import download_github, download_upload, latest_sha

SHA = "0123456789abcdef0123456789abcdef01234567"
REPO = GitHubRepo("octo", "hello")

Route = bytes | int | Callable[[], IO[bytes]]


class FakeWeb:
    """Stands in for the network: maps each URL to a body, an HTTP status or a stream."""

    def __init__(self, routes: dict[str, Route]) -> None:
        self.routes = routes
        self.requests: list[urllib.request.Request] = []

    def __call__(self, request: urllib.request.Request) -> IO[bytes]:
        self.requests.append(request)
        route = self.routes.get(request.full_url, 404)
        if isinstance(route, int):
            raise urllib.error.HTTPError(
                request.full_url, route, "error", Message(), None
            )
        if isinstance(route, bytes):
            return io.BytesIO(route)
        return route()


class EndlessStream(io.RawIOBase):
    """A download that never ends; counts how much was served."""

    def __init__(self) -> None:
        self.served = 0

    def readable(self) -> bool:
        return True

    def readinto(self, buffer: bytearray | memoryview) -> int:  # type: ignore[override]
        buffer[:] = bytes(len(buffer))
        self.served += len(buffer)
        return len(buffer)


@pytest.fixture
def web(monkeypatch: pytest.MonkeyPatch) -> Callable[[dict[str, Route]], FakeWeb]:
    def install(routes: dict[str, Route]) -> FakeWeb:
        fake = FakeWeb(routes)
        monkeypatch.setattr(fetch, "open_url", fake)
        return fake

    return install


GITHUB_ROUTES: dict[str, Route] = {
    "https://api.github.com/repos/octo/hello": b'{"default_branch": "main"}',
    "https://api.github.com/repos/octo/hello/commits/main": SHA.encode(),
}


def test_latest_sha_asks_for_the_default_branch(
    web: Callable[[dict[str, Route]], FakeWeb],
) -> None:
    fake = web(GITHUB_ROUTES)

    assert latest_sha(REPO) == SHA
    assert fake.requests[1].get_header("Accept") == "application/vnd.github.sha"


def test_missing_or_private_repo_is_not_found(
    web: Callable[[dict[str, Route]], FakeWeb],
) -> None:
    web({})

    with pytest.raises(IngestError) as caught:
        latest_sha(REPO)
    assert caught.value.user_message == NOT_FOUND


@pytest.mark.parametrize(
    "routes",
    [
        {**GITHUB_ROUTES, "https://api.github.com/repos/octo/hello": 403},
        {**GITHUB_ROUTES, "https://api.github.com/repos/octo/hello/commits/main": 500},
        {
            **GITHUB_ROUTES,
            "https://api.github.com/repos/octo/hello/commits/main": b"nope",
        },
        {**GITHUB_ROUTES, "https://api.github.com/repos/octo/hello": b"[]"},
    ],
)
def test_other_github_failures_are_download_errors(
    web: Callable[[dict[str, Route]], FakeWeb], routes: dict[str, Route]
) -> None:
    web(routes)

    with pytest.raises(IngestError) as caught:
        latest_sha(REPO)
    assert caught.value.user_message == DOWNLOAD_FAILED


def test_network_error_is_a_download_error(monkeypatch: pytest.MonkeyPatch) -> None:
    def offline(request: urllib.request.Request) -> IO[bytes]:
        raise urllib.error.URLError("offline")

    monkeypatch.setattr(fetch, "open_url", offline)

    with pytest.raises(IngestError) as caught:
        latest_sha(REPO)
    assert caught.value.user_message == DOWNLOAD_FAILED


def test_github_download_uses_the_commit_sha(
    web: Callable[[dict[str, Route]], FakeWeb], tmp_path: Path
) -> None:
    fake = web({f"https://codeload.github.com/octo/hello/tar.gz/{SHA}": b"archive"})
    target = tmp_path / "source.tar.gz"

    download_github(REPO, SHA, target)

    assert target.read_bytes() == b"archive"
    assert [r.full_url for r in fake.requests] == [
        f"https://codeload.github.com/octo/hello/tar.gz/{SHA}"
    ]


def test_download_over_50_mb_stops_early(
    web: Callable[[dict[str, Route]], FakeWeb], tmp_path: Path
) -> None:
    stream = EndlessStream()
    web(
        {
            f"https://codeload.github.com/octo/hello/tar.gz/{SHA}": lambda: (
                io.BufferedReader(stream)
            )
        }
    )
    target = tmp_path / "source.tar.gz"

    with pytest.raises(IngestError) as caught:
        download_github(REPO, SHA, target)

    assert caught.value.user_message == TOO_LARGE
    assert stream.served <= MAX_BYTES + 2 * fetch.CHUNK
    assert target.stat().st_size <= MAX_BYTES


def test_upload_is_fetched_with_the_service_key_and_not_deleted(
    web: Callable[[dict[str, Route]], FakeWeb],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("SUPABASE_URL", "https://test-project.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service-key")
    url = "https://test-project.supabase.co/storage/v1/object/uploads/u1/p1.zip"
    fake = web({url: b"zip bytes"})
    target = tmp_path / "source.zip"

    download_upload("u1/p1.zip", target)

    assert target.read_bytes() == b"zip bytes"
    assert len(fake.requests) == 1
    request = fake.requests[0]
    assert (request.full_url, request.get_method()) == (url, "GET")
    assert request.get_header("Authorization") == "Bearer service-key"
    assert request.get_header("Apikey") == "service-key"


@pytest.mark.parametrize(
    "path", ["../other/p.zip", "/abs.zip", "u1//p.zip", "u1\\p.zip", ""]
)
def test_unsafe_storage_path_is_never_requested(
    web: Callable[[dict[str, Route]], FakeWeb],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    path: str,
) -> None:
    monkeypatch.setenv("SUPABASE_URL", "https://test-project.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service-key")
    fake = web({})

    with pytest.raises(IngestError):
        download_upload(path, tmp_path / "source.zip")
    assert fake.requests == []
