from pathlib import Path

import pytest

from worker.files import SourceFile, select_files
from worker.redaction import REDACTED

SOURCES = {
    "src/app.py": "import os\n\nprint('hi')\n",
    "src/util.js": "export const add = (a, b) => a + b;\n",
    "web/App.tsx": "export default function App() { return null; }\n",
    "web/types.ts": "export type Id = string;\n",
    "web/Card.jsx": "export const Card = () => null;\n",
    "README.md": "# Demo\n",
    "docs/readme": "plain readme\n",
}
SECRET_FILES = [
    ".env",
    "config/.env.local",
    "certs/server.pem",
    "keys/id_rsa",
    "keys/id_ed25519.pub",
    "deploy.key",
]
OTHER_SKIPPED = {
    "node_modules/lib/index.js": "module.exports = 1;\n",
    ".git/config.py": "x = 1\n",
    ".venv/lib/site.py": "x = 1\n",
    "venv/lib/site.py": "x = 1\n",
    "src/__pycache__/app.py": "x = 1\n",
    "dist/bundle.js": "x\n",
    "build/out.py": "x = 1\n",
    ".next/page.js": "x\n",
    "coverage/report.js": "x\n",
    "package-lock.json": "{}\n",
    "yarn.lock": "x\n",
    "static/app.min.js": "var a=1;\n",
    "notes.txt": "not source\n",
}


def make_project(root: Path) -> Path:
    for name, text in {**SOURCES, **OTHER_SKIPPED}.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8", newline="\n")
    for name in SECRET_FILES:
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("SECRET_FILE_CONTENT\n", encoding="utf-8", newline="\n")
    (root / "img.py").write_bytes(b"\x89PNG\r\n\x1a\n\x00\x00")
    (root / "latin1.py").write_bytes("caf\xe9 = 1\n".encode("latin-1"))
    (root / "big.py").write_text(
        "x = 1\n" * (2 * 1024 * 1024 // 6), encoding="utf-8", newline="\n"
    )
    return root


def test_only_real_source_files_and_readmes_are_kept(tmp_path: Path) -> None:
    selection = select_files(make_project(tmp_path))

    assert sorted(f.path for f in selection.files) == sorted(SOURCES)
    assert selection.files_kept == 7
    assert selection.secret_files_skipped == len(SECRET_FILES)
    assert selection.files_skipped == len(OTHER_SKIPPED) + 3


def test_languages_and_text_are_recorded(tmp_path: Path) -> None:
    selection = select_files(make_project(tmp_path))
    by_path = {f.path: f for f in selection.files}

    assert by_path["src/app.py"] == SourceFile(
        "src/app.py", "python", SOURCES["src/app.py"]
    )
    assert {by_path[p].language for p in ("src/util.js", "web/Card.jsx")} == {
        "javascript"
    }
    assert {by_path[p].language for p in ("web/App.tsx", "web/types.ts")} == {
        "typescript"
    }
    assert by_path["README.md"].language == "markdown"
    assert selection.has_code


def test_secret_files_are_never_read(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    root = make_project(tmp_path)
    read: list[str] = []
    original = Path.read_bytes

    def spy(path: Path) -> bytes:
        read.append(path.name)
        return original(path)

    monkeypatch.setattr(Path, "read_bytes", spy)

    select_files(root)

    assert not {Path(name).name for name in SECRET_FILES} & set(read)


def test_kept_files_are_redacted_and_counted(tmp_path: Path) -> None:
    secret = "hunter2-" + "value"
    (tmp_path / "settings.py").write_text(
        f"DEBUG = True\npassword = '{secret}'\n", encoding="utf-8", newline="\n"
    )

    selection = select_files(tmp_path)

    assert selection.files[0].text == f"DEBUG = True\npassword = '{REDACTED}'\n"
    assert selection.secrets_redacted == 1
    assert secret not in repr(selection)


def test_readme_only_project_has_no_code(tmp_path: Path) -> None:
    (tmp_path / "README.md").write_text("# Docs only\n", encoding="utf-8", newline="\n")
    (tmp_path / "data.csv").write_text("a,b\n", encoding="utf-8", newline="\n")

    selection = select_files(tmp_path)

    assert selection.files_kept == 1
    assert not selection.has_code


def test_env_templates_are_ordinary_skips_and_never_read(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    templates = [".env.example", ".env.sample", ".env.template"]
    for name in [*templates, ".env.local", "app.py"]:
        (tmp_path / name).write_bytes(b"NAME=value")
    read: list[str] = []
    original = Path.read_bytes

    def spy(path: Path) -> bytes:
        read.append(path.name)
        return original(path)

    monkeypatch.setattr(Path, "read_bytes", spy)

    selection = select_files(tmp_path)

    assert (selection.files_kept, selection.files_skipped) == (1, 3)
    assert selection.secret_files_skipped == 1
    assert read == ["app.py"]


CONFIG_FILES = {
    "Dockerfile": "dockerfile",
    "api/Dockerfile.dev": "dockerfile",
    "docker-compose.yml": "yaml",
    "deploy/docker-compose.prod.yaml": "yaml",
    "compose.yaml": "yaml",
    ".github/workflows/ci.yml": "yaml",
    "package.json": "json",
    "pyproject.toml": "toml",
}


def test_config_files_are_kept_and_redacted(tmp_path: Path) -> None:
    secret = "db-" + "pass-value"
    for name in CONFIG_FILES:
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"name: demo")
    (tmp_path / "docker-compose.yml").write_bytes(f'password: "{secret}"'.encode())
    (tmp_path / ".github" / "notes.yml").write_bytes(b"not a workflow")
    (tmp_path / "config.yml").write_bytes(b"not kept")
    (tmp_path / ".env").write_bytes(b"NEVER=read")
    (tmp_path / "app.py").write_bytes(b"x = 1")

    selection = select_files(tmp_path)
    by_path = {f.path: f for f in selection.files}

    assert {p: by_path[p].language for p in CONFIG_FILES} == CONFIG_FILES
    assert secret not in by_path["docker-compose.yml"].text
    assert REDACTED in by_path["docker-compose.yml"].text
    assert (selection.files_kept, selection.files_skipped) == (9, 2)
    assert selection.secret_files_skipped == 1


def test_config_only_project_has_no_code(tmp_path: Path) -> None:
    (tmp_path / "Dockerfile").write_bytes(b"FROM python:3.12")
    (tmp_path / "package.json").write_bytes(b"{}")

    assert not select_files(tmp_path).has_code
