"""Safe extraction of tar.gz and zip archives into an empty folder.

Same rules for both: no absolute paths, no ".." segments and no device files (any of
these rejects the archive), at most MAX_FILES files and MAX_BYTES real bytes, counted
while writing. Symlinks and hardlinks are skipped and counted, never created. File
contents are only written, never run, and no file modes from the archive are applied.
"""

import re
import stat
import tarfile
import zipfile
import zlib
from pathlib import Path
from typing import IO, NamedTuple

from worker.errors import (
    MAX_BYTES,
    MAX_FILES,
    TOO_LARGE,
    TOO_MANY_FILES,
    UNREADABLE,
    UNSAFE,
    ingest_error,
)

CHUNK = 64 * 1024
_DRIVE = re.compile(r"[A-Za-z]:")


class Extracted(NamedTuple):
    root: Path
    links_skipped: int


class _Writer:
    """Writes archive entries under one folder and enforces the limits."""

    def __init__(self, dest: Path) -> None:
        dest.mkdir(parents=True, exist_ok=True)
        self.dest = dest.resolve()
        self.files = 0
        self.bytes = 0
        self.links_skipped = 0

    def target(self, name: str) -> Path | None:
        """The path for an entry name, or None for an empty name such as "./"."""
        name = name.replace("\\", "/")
        if name.startswith("/") or _DRIVE.match(name) or "\x00" in name:
            raise ingest_error(UNSAFE)
        parts = [part for part in name.split("/") if part not in ("", ".")]
        # ":" would write an alternate data stream on Windows.
        if any(part == ".." or ":" in part for part in parts):
            raise ingest_error(UNSAFE)
        if not parts:
            return None
        path = self.dest.joinpath(*parts)
        if not path.resolve().is_relative_to(self.dest):
            raise ingest_error(UNSAFE)
        return path

    def directory(self, name: str) -> None:
        path = self.target(name)
        if path is not None:
            path.mkdir(parents=True, exist_ok=True)

    def link(self, name: str) -> None:
        """Skips a link entry; its name must still be safe."""
        self.target(name)
        self.links_skipped += 1

    def file(self, name: str, source: IO[bytes]) -> None:
        path = self.target(name)
        if path is None:
            return
        self.files += 1
        if self.files > MAX_FILES:
            raise ingest_error(TOO_MANY_FILES)
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("wb") as out:
            while chunk := source.read(CHUNK):
                self.bytes += len(chunk)
                if self.bytes > MAX_BYTES:
                    raise ingest_error(TOO_LARGE)
                out.write(chunk)

    def result(self) -> Extracted:
        """The source root (the single top folder if that is all there is, as GitHub's
        archives have) and the number of links skipped."""
        entries = list(self.dest.iterdir())
        root = entries[0] if len(entries) == 1 and entries[0].is_dir() else self.dest
        return Extracted(root, self.links_skipped)


def extract_tar(archive: Path, dest: Path) -> Extracted:
    writer = _Writer(dest)
    try:
        with tarfile.open(archive, "r:gz") as tar:
            for member in tar:
                if member.issym() or member.islnk():
                    writer.link(member.name)
                    continue
                if not (member.isfile() or member.isdir()):
                    raise ingest_error(UNSAFE)
                try:
                    tarfile.data_filter(member, str(writer.dest))
                except tarfile.FilterError:
                    raise ingest_error(UNSAFE) from None
                if member.isdir():
                    writer.directory(member.name)
                    continue
                source = tar.extractfile(member)
                if source is None:
                    raise ingest_error(UNREADABLE)
                with source:
                    writer.file(member.name, source)
    except (tarfile.TarError, EOFError, zlib.error, OSError):
        raise ingest_error(UNREADABLE) from None
    return writer.result()


def extract_zip(archive: Path, dest: Path) -> Extracted:
    writer = _Writer(dest)
    try:
        with zipfile.ZipFile(archive) as zf:
            for info in zf.infolist():
                # Unix file type bits, when the zip was made on a Unix system.
                mode = info.external_attr >> 16
                if stat.S_IFMT(mode) == stat.S_IFLNK:
                    writer.link(info.filename)
                    continue
                if stat.S_IFMT(mode) not in (0, stat.S_IFREG, stat.S_IFDIR):
                    raise ingest_error(UNSAFE)
                if info.is_dir():
                    writer.directory(info.filename)
                    continue
                with zf.open(info) as source:
                    writer.file(info.filename, source)
    except (zipfile.BadZipFile, RuntimeError, EOFError, zlib.error, OSError):
        raise ingest_error(UNREADABLE) from None
    return writer.result()
