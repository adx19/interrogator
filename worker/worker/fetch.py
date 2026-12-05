"""Downloads a project's source: a GitHub tarball at a commit, or a zip from Storage.

Every URL is built here from validated parts. Redirects are not followed, so a key
can never be sent to another host. Downloads stop past MAX_BYTES.
"""

import json
import logging
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from email.message import Message
from pathlib import Path
from typing import IO, Any
from urllib.parse import quote

from core.github import GitHubRepo

from worker.errors import (
    DOWNLOAD_FAILED,
    MAX_BYTES,
    NOT_FOUND,
    TOO_LARGE,
    UNEXPECTED,
    ingest_error,
)

GITHUB_API = "https://api.github.com"
CODELOAD = "https://codeload.github.com"
STORAGE_BUCKET = "uploads"
CHUNK = 64 * 1024
USER_AGENT = "interrogator-worker"
GITHUB_HEADERS = {
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
}
_SHA = re.compile(r"[0-9a-f]{40}")
_STORAGE_SEGMENT = re.compile(r"[A-Za-z0-9._-]+")


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(
        self,
        req: urllib.request.Request,
        fp: IO[bytes],
        code: int,
        msg: str,
        headers: Message,
        newurl: str,
    ) -> None:
        return None


_opener = urllib.request.build_opener(_NoRedirects)


logger = logging.getLogger(__name__)


def _log_failure(url: str, error: BaseException) -> None:
    """Say why a download failed. Only the host is logged: paths can hold user ids."""
    reason = getattr(error, "reason", error)
    hint = (
        " (the TLS certificate could not be verified: a proxy or antivirus may be re-signing HTTPS, see certs/)"
        if "certificate" in str(reason).lower()
        else ""
    )
    logger.warning(
        "download failed: host=%s %s%s",
        urllib.parse.urlsplit(url).hostname,
        type(reason).__name__,
        hint,
    )


def open_url(request: urllib.request.Request) -> IO[bytes]:
    response: IO[bytes] = _opener.open(request, timeout=30)
    return response


def _get(
    url: str, headers: dict[str, str], not_found: str, method: str = "GET"
) -> IO[bytes]:
    request = urllib.request.Request(
        url, headers={"User-Agent": USER_AGENT, **headers}, method=method
    )
    try:
        return open_url(request)
    except urllib.error.HTTPError as error:
        error.close()
        if error.code != 404:
            logger.warning(
                "download failed: host=%s HTTP %s",
                urllib.parse.urlsplit(url).hostname,
                error.code,
            )
        raise ingest_error(
            not_found if error.code == 404 else DOWNLOAD_FAILED
        ) from None
    except OSError as error:
        _log_failure(url, error)
        raise ingest_error(DOWNLOAD_FAILED) from None


def _read_json(response: IO[bytes]) -> Any:
    try:
        with response:
            return json.loads(response.read(1_000_000))
    except (OSError, ValueError):
        raise ingest_error(DOWNLOAD_FAILED) from None


def latest_sha(repo: GitHubRepo) -> str:
    """The latest commit on the repository's default branch, from the public API."""
    base = f"{GITHUB_API}/repos/{repo.owner}/{repo.repo}"
    info = _read_json(_get(base, GITHUB_HEADERS, NOT_FOUND))
    branch = info.get("default_branch") if isinstance(info, dict) else None
    if not isinstance(branch, str) or not branch:
        raise ingest_error(DOWNLOAD_FAILED)
    headers = {**GITHUB_HEADERS, "Accept": "application/vnd.github.sha"}
    response = _get(f"{base}/commits/{quote(branch, safe='')}", headers, NOT_FOUND)
    try:
        with response:
            sha = response.read(100).decode("ascii", "replace").strip()
    except OSError:
        raise ingest_error(DOWNLOAD_FAILED) from None
    if not _SHA.fullmatch(sha):
        raise ingest_error(DOWNLOAD_FAILED)
    return sha


def _save(response: IO[bytes], target: Path) -> None:
    received = 0
    try:
        with response, target.open("wb") as out:
            while chunk := response.read(CHUNK):
                received += len(chunk)
                if received > MAX_BYTES:
                    raise ingest_error(TOO_LARGE)
                out.write(chunk)
    except OSError:
        raise ingest_error(DOWNLOAD_FAILED) from None


def download_github(repo: GitHubRepo, sha: str, target: Path) -> None:
    if not _SHA.fullmatch(sha):
        raise ingest_error(DOWNLOAD_FAILED)
    url = f"{CODELOAD}/{repo.owner}/{repo.repo}/tar.gz/{sha}"
    _save(_get(url, {}, NOT_FOUND), target)


def _storage_object(storage_path: str) -> tuple[str, dict[str, str]]:
    """The URL of an uploaded object and the service-key headers (worker only)."""
    segments = storage_path.split("/")
    if not all(
        _STORAGE_SEGMENT.fullmatch(part) and part not in (".", "..")
        for part in segments
    ):
        raise ingest_error(UNEXPECTED)
    base = os.environ["SUPABASE_URL"].rstrip("/")
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    url = f"{base}/storage/v1/object/{STORAGE_BUCKET}/{storage_path}"
    return url, {"apikey": key, "Authorization": f"Bearer {key}"}


def download_upload(storage_path: str, target: Path) -> None:
    """Downloads an uploaded zip from Storage."""
    url, headers = _storage_object(storage_path)
    _save(_get(url, headers, DOWNLOAD_FAILED), target)


def delete_upload(storage_path: str) -> None:
    """Deletes an uploaded zip from Storage; only called once the ingest has succeeded."""
    url, headers = _storage_object(storage_path)
    with _get(url, headers, DOWNLOAD_FAILED, method="DELETE"):
        pass
