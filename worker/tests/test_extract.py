import io
import stat
import tarfile
import zipfile
from collections.abc import Callable, Sequence
from pathlib import Path

import pytest

from worker.errors import (
    MAX_BYTES,
    TOO_LARGE,
    TOO_MANY_FILES,
    UNREADABLE,
    UNSAFE,
    IngestError,
)
from worker.extract import Extracted, extract_tar, extract_zip

Extract = Callable[[Path, Path], Extracted]


def make_tar(
    path: Path, members: Sequence[tarfile.TarInfo | tuple[str, bytes]]
) -> Path:
    with tarfile.open(path, "w:gz") as tar:
        for member in members:
            if isinstance(member, tarfile.TarInfo):
                tar.addfile(member)
            else:
                name, data = member
                info = tarfile.TarInfo(name)
                info.size = len(data)
                tar.addfile(info, io.BytesIO(data))
    return path


def make_zip(
    path: Path, members: Sequence[zipfile.ZipInfo | tuple[str, bytes]]
) -> Path:
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as zf:
        for member in members:
            if isinstance(member, zipfile.ZipInfo):
                zf.writestr(member, b"target")
            else:
                zf.writestr(*member)
    return path


def tar_link(name: str, kind: bytes) -> tarfile.TarInfo:
    info = tarfile.TarInfo(name)
    info.type = kind
    info.linkname = "/etc/passwd"
    return info


def zip_symlink(name: str) -> zipfile.ZipInfo:
    info = zipfile.ZipInfo(name)
    info.external_attr = (stat.S_IFLNK | 0o777) << 16
    return info


def files_on_disk(root: Path) -> dict[str, bytes]:
    return {
        path.relative_to(root).as_posix(): path.read_bytes()
        for path in root.rglob("*")
        if path.is_file()
    }


def bytes_on_disk(root: Path) -> int:
    return sum(path.stat().st_size for path in root.rglob("*") if path.is_file())


def failure(extract: Extract, archive: Path, dest: Path) -> str:
    with pytest.raises(IngestError) as caught:
        extract(archive, dest)
    return caught.value.user_message


@pytest.mark.parametrize(
    "member",
    [
        ("/etc/evil", b"x"),
        ("../evil", b"x"),
        ("repo/../../evil", b"x"),
        ("C:/evil", b"x"),
        ("repo/file.txt:stream", b"x"),
        tar_link("repo/device", tarfile.CHRTYPE),
        tar_link("repo/fifo", tarfile.FIFOTYPE),
    ],
)
def test_tar_with_unsafe_member_is_rejected(
    tmp_path: Path, member: tarfile.TarInfo | tuple[str, bytes]
) -> None:
    archive = make_tar(tmp_path / "a.tar.gz", [("repo/ok.txt", b"ok"), member])
    dest = tmp_path / "out"

    assert failure(extract_tar, archive, dest) == UNSAFE
    assert not (tmp_path / "evil").exists()


@pytest.mark.parametrize(
    "member",
    [
        ("/etc/evil", b"x"),
        ("../evil", b"x"),
        (r"repo\..\..\evil", b"x"),
        ("C:/evil", b"x"),
        ("repo/file.txt:stream", b"x"),
    ],
)
def test_zip_with_unsafe_member_is_rejected(
    tmp_path: Path, member: zipfile.ZipInfo | tuple[str, bytes]
) -> None:
    archive = make_zip(tmp_path / "a.zip", [("repo/ok.txt", b"ok"), member])
    dest = tmp_path / "out"

    assert failure(extract_zip, archive, dest) == UNSAFE
    assert not (tmp_path / "evil").exists()


def no_links(folder: Path) -> bool:
    return not any(path.is_symlink() for path in folder.rglob("*"))


def test_tar_links_are_skipped_and_counted(tmp_path: Path) -> None:
    archive = make_tar(
        tmp_path / "a.tar.gz",
        [
            ("repo/ok.txt", b"ok"),
            tar_link("repo/link", tarfile.SYMTYPE),
            tar_link("repo/hard", tarfile.LNKTYPE),
        ],
    )

    result = extract_tar(archive, tmp_path / "out")

    assert files_on_disk(result.root) == {"ok.txt": b"ok"}
    assert no_links(tmp_path / "out")
    assert result.links_skipped == 2


def test_zip_symlink_is_skipped_and_counted(tmp_path: Path) -> None:
    archive = make_zip(
        tmp_path / "a.zip", [("repo/ok.txt", b"ok"), zip_symlink("repo/link")]
    )

    result = extract_zip(archive, tmp_path / "out")

    assert files_on_disk(result.root) == {"ok.txt": b"ok"}
    assert no_links(tmp_path / "out")
    assert result.links_skipped == 1


@pytest.mark.parametrize("name", ["../link", "/abs-link", "repo/../../link"])
def test_link_with_an_unsafe_name_still_rejects_the_archive(
    tmp_path: Path, name: str
) -> None:
    tar = make_tar(tmp_path / "a.tar.gz", [tar_link(name, tarfile.SYMTYPE)])
    zipped = make_zip(tmp_path / "a.zip", [zip_symlink(name)])

    assert failure(extract_tar, tar, tmp_path / "t") == UNSAFE
    assert failure(extract_zip, zipped, tmp_path / "z") == UNSAFE


def test_zip_bomb_stops_by_real_byte_count(tmp_path: Path) -> None:
    archive = make_zip(
        tmp_path / "bomb.zip", [("bomb.bin", bytes(MAX_BYTES + 10_000_000))]
    )
    dest = tmp_path / "out"

    assert archive.stat().st_size < 1_000_000
    assert failure(extract_zip, archive, dest) == TOO_LARGE
    assert bytes_on_disk(dest) <= MAX_BYTES


def test_tar_bomb_stops_by_real_byte_count(tmp_path: Path) -> None:
    archive = make_tar(
        tmp_path / "bomb.tar.gz", [("repo/bomb.bin", bytes(MAX_BYTES + 10_000_000))]
    )
    dest = tmp_path / "out"

    assert failure(extract_tar, archive, dest) == TOO_LARGE
    assert bytes_on_disk(dest) <= MAX_BYTES


@pytest.mark.parametrize(
    ("extract", "suffix"), [(extract_tar, "tar.gz"), (extract_zip, "zip")]
)
def test_more_than_2000_files_is_rejected(
    tmp_path: Path, extract: Extract, suffix: str
) -> None:
    members: list[tuple[str, bytes]] = [(f"repo/f{i}.txt", b"x") for i in range(2001)]
    make = make_tar if suffix == "tar.gz" else make_zip
    archive = make(tmp_path / f"many.{suffix}", members)

    assert failure(extract, archive, tmp_path / "out") == TOO_MANY_FILES


@pytest.mark.parametrize(
    ("extract", "suffix"), [(extract_tar, "tar.gz"), (extract_zip, "zip")]
)
def test_exactly_2000_files_is_accepted(
    tmp_path: Path, extract: Extract, suffix: str
) -> None:
    members: list[tuple[str, bytes]] = [(f"repo/f{i}.txt", b"x") for i in range(2000)]
    make = make_tar if suffix == "tar.gz" else make_zip
    archive = make(tmp_path / f"many.{suffix}", members)

    root = extract(archive, tmp_path / "out").root

    assert len(files_on_disk(root)) == 2000


def test_single_top_folder_is_stripped(tmp_path: Path) -> None:
    archive = make_tar(
        tmp_path / "gh.tar.gz",
        [
            ("octo-repo-abc123/README.md", b"# hi"),
            ("octo-repo-abc123/src/a.py", b"x = 1"),
        ],
    )

    root = extract_tar(archive, tmp_path / "out").root

    assert files_on_disk(root) == {"README.md": b"# hi", "src/a.py": b"x = 1"}


def test_several_top_level_entries_are_kept(tmp_path: Path) -> None:
    archive = make_zip(
        tmp_path / "flat.zip", [("README.md", b"# hi"), ("src/a.py", b"x")]
    )

    root = extract_zip(archive, tmp_path / "out").root

    assert files_on_disk(root) == {"README.md": b"# hi", "src/a.py": b"x"}


@pytest.mark.parametrize(
    ("extract", "name"), [(extract_tar, "a.tar.gz"), (extract_zip, "a.zip")]
)
def test_corrupt_archive_is_unreadable(
    tmp_path: Path, extract: Extract, name: str
) -> None:
    archive = tmp_path / name
    archive.write_bytes(b"this is not an archive")

    assert failure(extract, archive, tmp_path / "out") == UNREADABLE
