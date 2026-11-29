"""Picks the files later stages need from an extracted project and redacts them.

Later stages read only the returned list, never the folder. Secret files are skipped
by name and never opened.
"""

import os
from dataclasses import dataclass, field
from pathlib import Path

from worker.redaction import redact

MAX_FILE_BYTES = 1024 * 1024
LANGUAGES = {
    ".py": "python",
    ".js": "javascript",
    ".jsx": "javascript",
    ".ts": "typescript",
    ".tsx": "typescript",
}
README_NAMES = {"readme": "text", "readme.md": "markdown"}
CONFIG_LANGUAGES = {"dockerfile", "yaml", "json", "toml"}
SKIPPED_FOLDERS = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    "dist",
    "build",
    ".next",
    "coverage",
}
LOCK_FILES = {
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "poetry.lock",
    "pipfile.lock",
    "uv.lock",
}
SECRET_EXTENSIONS = {".pem", ".key", ".p12", ".pfx", ".p8", ".ppk", ".jks", ".keystore"}
SECRET_KEY_NAMES = {"id_rsa", "id_dsa", "id_ecdsa", "id_ed25519"}
# Templates hold variable names only: skipped like any unsupported file, not as secrets.
ENV_TEMPLATES = {".env.example", ".env.sample", ".env.template"}


@dataclass(frozen=True)
class SourceFile:
    path: str  # relative to the project root, with "/" separators
    language: str  # python, javascript, typescript, markdown or text
    text: str  # already redacted


@dataclass
class FileSelection:
    files: list[SourceFile] = field(default_factory=list)
    files_skipped: int = 0
    secret_files_skipped: int = 0
    secrets_redacted: int = 0

    @property
    def files_kept(self) -> int:
        return len(self.files)

    @property
    def has_code(self) -> bool:
        return any(f.language in LANGUAGES.values() for f in self.files)


def is_secret_file(name: str) -> bool:
    lower = name.lower()
    if lower in ENV_TEMPLATES:
        return False
    if lower == ".env" or lower.startswith(".env."):
        return True
    if lower.removesuffix(".pub") in SECRET_KEY_NAMES:
        return True
    return Path(lower).suffix in SECRET_EXTENSIONS


def _language(relative: Path) -> str | None:
    """The language of a file worth keeping by name and place, else None."""
    if any(part in SKIPPED_FOLDERS for part in relative.parts[:-1]):
        return None
    name = relative.name.lower()
    if name in README_NAMES:
        return README_NAMES[name]
    if name in LOCK_FILES or name.endswith(".min.js"):
        return None
    return LANGUAGES.get(relative.suffix.lower()) or _config_language(relative, name)


def _config_language(relative: Path, name: str) -> str | None:
    """Config files kept for the DevOps role, each stored as one "config" chunk."""
    if name == "dockerfile" or name.startswith("dockerfile."):
        return "dockerfile"
    if name in ("package.json", "pyproject.toml"):
        return "json" if name.endswith(".json") else "toml"
    yaml = relative.suffix.lower() in (".yml", ".yaml")
    if yaml and (name.startswith(("docker-compose", "compose"))):
        return "yaml"
    parents = [part.lower() for part in relative.parts[:-1]]
    if yaml and parents[-2:] == [".github", "workflows"]:
        return "yaml"
    return None


def _read_text(path: Path) -> str | None:
    """The file as UTF-8 text, or None if it is too large or binary."""
    if path.stat().st_size > MAX_FILE_BYTES:
        return None
    try:
        text = path.read_bytes().decode("utf-8")
    except UnicodeDecodeError:
        return None
    return None if "\x00" in text else text


def select_files(root: Path) -> FileSelection:
    selection = FileSelection()
    for folder, _, names in sorted(os.walk(root)):
        for name in sorted(names):
            path = Path(folder) / name
            if is_secret_file(name):
                selection.secret_files_skipped += 1
                continue
            relative = path.relative_to(root)
            language = _language(relative)
            text = _read_text(path) if language else None
            if language is None or text is None:
                selection.files_skipped += 1
                continue
            redacted, count = redact(text)
            selection.secrets_redacted += count
            selection.files.append(SourceFile(relative.as_posix(), language, redacted))
    return selection
