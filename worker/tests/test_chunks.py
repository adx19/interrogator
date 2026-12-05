from pathlib import Path

import pytest

from worker.chunks import MAX_CHUNKS, Chunk, chunk_file, chunk_files
from worker.errors import TOO_MANY_CHUNKS, PermanentIngestError
from worker.files import SourceFile, select_files
from worker.redaction import REDACTED

PY = """import os
from dataclasses import dataclass


def add(a, b):
    return a + b


async def fetch(url):
    def helper():
        return url

    return helper()


@dataclass
class Ledger:
    total: int = 0

    def record(self, amount):
        self.total += amount
        return self.total

    @staticmethod
    async def load(path):
        return path


@app.get("/health")
def health():
    return {"status": "ok"}
"""

JS = """import express from "express";
const path = require("path");

function start(port) {
  const inner = () => port;
  return inner();
}

export async function load(file) {
  return path.join(file);
}

export const double = (x) => x * 2;

let handler = function (req, res) {
  res.send("ok");
};

class Server {
  constructor(app) {
    this.app = app;
  }

  listen() {
    return this.app.listen();
  }
}

export default function main() {
  return new Server(express());
}
"""

JSX = """import React from "react";

export function Card({ title }) {
  return <div className="card">{title}</div>;
}

export const List = ({ items }) => (
  <ul>
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
);

const App = () => {
  const onClick = () => alert("hi");
  return <button onClick={onClick}>Go</button>;
};

export default App;
"""

TS = """import { Pool } from "pg";

export interface User {
  id: string;
}

export function findUser(pool: Pool, id: string): Promise<User> {
  return pool.query(id);
}

export const total = (values: number[]): number =>
  values.reduce((a, b) => a + b, 0);

export abstract class Repo<T> {
  protected items: T[] = [];

  abstract name(): string;

  add(item: T): void {
    this.items.push(item);
  }

  private async save(): Promise<void> {
    await Promise.resolve();
  }
}
"""

TSX = """import { useState } from "react";

type Props = { start: number };

export default function Counter({ start }: Props) {
  const [count, setCount] = useState(start);
  return <button onClick={() => setCount(count + 1)}>{count}</button>;
}

export const Label = ({ text }: { text: string }): JSX.Element => <span>{text}</span>;
"""

LANGUAGE_BY_SUFFIX = {
    ".py": "python",
    ".js": "javascript",
    ".jsx": "javascript",
    ".ts": "typescript",
    ".tsx": "typescript",
}


def source(path: str, text: str) -> SourceFile:
    return SourceFile(path, LANGUAGE_BY_SUFFIX[Path(path).suffix], text)


def outline(chunks: list[Chunk]) -> list[tuple[str | None, str, int, int]]:
    return [(c.symbol, c.kind, c.start_line, c.end_line) for c in chunks]


@pytest.mark.parametrize(
    ("path", "text", "expected"),
    [
        (
            "src/sample.py",
            PY,
            [
                ("add", "function", 5, 6),
                ("fetch", "function", 9, 13),
                ("Ledger", "class", 16, 26),
                ("Ledger.record", "method", 20, 22),
                ("Ledger.load", "method", 24, 26),
                ("health", "function", 29, 31),
                (None, "file_summary", 1, 31),
            ],
        ),
        (
            "src/sample.js",
            JS,
            [
                ("start", "function", 4, 7),
                ("load", "function", 9, 11),
                ("double", "function", 13, 13),
                ("handler", "function", 15, 17),
                ("Server", "class", 19, 27),
                ("Server.constructor", "method", 20, 22),
                ("Server.listen", "method", 24, 26),
                ("main", "function", 29, 31),
                (None, "file_summary", 1, 31),
            ],
        ),
        (
            "web/List.jsx",
            JSX,
            [
                ("Card", "function", 3, 5),
                ("List", "function", 7, 13),
                ("App", "function", 15, 18),
                (None, "file_summary", 1, 20),
            ],
        ),
        (
            "src/repo.ts",
            TS,
            [
                ("findUser", "function", 7, 9),
                ("total", "function", 11, 12),
                ("Repo", "class", 14, 26),
                ("Repo.name", "method", 17, 17),
                ("Repo.add", "method", 19, 21),
                ("Repo.save", "method", 23, 25),
                (None, "file_summary", 1, 26),
            ],
        ),
        (
            "web/Counter.tsx",
            TSX,
            [
                ("Counter", "function", 5, 8),
                ("Label", "function", 10, 10),
                (None, "file_summary", 1, 10),
            ],
        ),
    ],
)
def test_chunks_have_the_right_symbols_kinds_and_lines(
    path: str, text: str, expected: list[tuple[str | None, str, int, int]]
) -> None:
    chunks = chunk_file(source(path, text))

    assert outline(chunks) == expected
    assert {c.file_path for c in chunks} == {path}
    assert {c.language for c in chunks} == {LANGUAGE_BY_SUFFIX[Path(path).suffix]}


def test_chunk_content_matches_its_lines() -> None:
    lines = PY.split("\n")
    for chunk in chunk_file(source("a.py", PY)):
        if chunk.kind in ("function", "method"):
            expected = "\n".join(lines[chunk.start_line - 1 : chunk.end_line])
            assert chunk.content == expected


def test_nested_function_stays_inside_its_parent() -> None:
    chunks = chunk_file(source("a.py", PY))
    fetch = next(c for c in chunks if c.symbol == "fetch")

    assert "def helper():" in fetch.content
    assert all("helper" not in (c.symbol or "") for c in chunks)


@pytest.mark.parametrize(
    ("path", "text", "symbol", "signatures", "bodies"),
    [
        (
            "a.py",
            PY,
            "Ledger",
            [
                "@dataclass",
                "class Ledger:",
                "total: int = 0",
                "def record(self, amount):",
                "@staticmethod",
                "async def load(path):",
            ],
            ["self.total += amount", "return self.total", "return path"],
        ),
        (
            "a.js",
            JS,
            "Server",
            ["class Server {", "constructor(app) {", "listen() {"],
            ["this.app = app;", "return this.app.listen();"],
        ),
        (
            "a.ts",
            TS,
            "Repo",
            [
                "export abstract class Repo<T> {",
                "protected items: T[] = [];",
                "abstract name(): string;",
                "add(item: T): void {",
                "private async save(): Promise<void> {",
            ],
            ["this.items.push(item);", "await Promise.resolve();"],
        ),
    ],
)
def test_class_chunk_has_signatures_but_no_method_bodies(
    path: str, text: str, symbol: str, signatures: list[str], bodies: list[str]
) -> None:
    chunk = next(c for c in chunk_file(source(path, text)) if c.symbol == symbol)

    for line in signatures:
        assert line in chunk.content
    for line in bodies:
        assert line not in chunk.content


@pytest.mark.parametrize(
    ("path", "text", "imports", "symbols"),
    [
        (
            "src/sample.py",
            PY,
            ["import os", "from dataclasses import dataclass"],
            "add, fetch, Ledger, health",
        ),
        (
            "src/sample.js",
            JS,
            ['import express from "express";', 'const path = require("path");'],
            "start, load, double, handler, Server, main",
        ),
        (
            "src/repo.ts",
            TS,
            ['import { Pool } from "pg";'],
            "User, findUser, total, Repo",
        ),
        (
            "web/Counter.tsx",
            TSX,
            ['import { useState } from "react";'],
            "Props, Counter, Label",
        ),
    ],
)
def test_file_summary_lists_path_language_imports_and_symbols(
    path: str, text: str, imports: list[str], symbols: str
) -> None:
    summary = next(
        c for c in chunk_file(source(path, text)) if c.kind == "file_summary"
    )

    assert summary.symbol is None
    assert f"File: {path}" in summary.content
    assert f"Language: {LANGUAGE_BY_SUFFIX[Path(path).suffix]}" in summary.content
    for line in imports:
        assert line in summary.content
    assert f"Symbols: {symbols}" in summary.content


@pytest.mark.parametrize(
    ("path", "text"), [("a.py", PY), ("a.js", JS), ("a.ts", TS), ("a.tsx", TSX)]
)
def test_crlf_gives_the_same_chunks(path: str, text: str) -> None:
    lf = chunk_file(source(path, text))
    crlf = chunk_file(source(path, text.replace("\n", "\r\n")))

    assert outline(crlf) == outline(lf)
    assert [c.content for c in crlf] == [c.content for c in lf]
    assert all("\r" not in c.content for c in crlf)


def test_long_function_is_split_into_parts() -> None:
    body = [f"    x{i} = {i}" for i in range(449)]
    text = "\n".join(["def big():", *body]) + "\n"

    chunks = chunk_file(source("big.py", text))

    assert outline(chunks) == [
        ("big (part 1)", "function", 1, 200),
        ("big (part 2)", "function", 201, 400),
        ("big (part 3)", "function", 401, 450),
        (None, "file_summary", 1, 450),
    ]
    assert chunks[1].content.split("\n")[0] == "    x199 = 199"
    assert len(chunks[2].content.split("\n")) == 50


@pytest.mark.parametrize(
    ("path", "text"),
    [
        ("broken.py", "def ok():\n    return 1\n\n\ndef broken(:\n    return (\n"),
        ("broken.js", "function ok() { return 1 }\nfunction broken( {\n  return [\n"),
        ("broken.tsx", "export const A = () => <div><span></div>;\nconst = ;\n"),
        ("garbage.ts", "@@@ ### !!! }}}\n"),
    ],
)
def test_file_with_syntax_errors_still_gets_a_summary(path: str, text: str) -> None:
    chunks = chunk_file(source(path, text))

    summaries = [c for c in chunks if c.kind == "file_summary"]
    assert len(summaries) == 1
    assert summaries[0].start_line == 1


def test_broken_python_keeps_what_parses() -> None:
    text = "def ok():\n    return 1\n\n\ndef broken(:\n    return (\n"

    symbols = [c.symbol for c in chunk_file(source("broken.py", text))]

    assert "ok" in symbols


README = """Intro text

# Title
Hello

## Setup
```bash
# not a heading
```

## Usage
Run it.
"""


def test_readme_is_split_by_headings() -> None:
    chunks = chunk_file(SourceFile("README.md", "markdown", README))

    assert outline(chunks) == [
        (None, "readme", 1, 1),
        (None, "readme", 3, 4),
        (None, "readme", 6, 9),
        (None, "readme", 11, 12),
    ]
    assert chunks[2].content == "## Setup\n```bash\n# not a heading\n```"
    assert {c.language for c in chunks} == {"markdown"}


def test_readme_without_headings_is_one_chunk() -> None:
    chunks = chunk_file(SourceFile("README", "text", "Just some text.\nMore text.\n"))

    assert outline(chunks) == [(None, "readme", 1, 2)]


def functions_file(count: int) -> SourceFile:
    return source("many.py", "".join(f"def f{i}(): pass\n" for i in range(count)))


def test_3000_chunks_are_allowed() -> None:
    chunks = chunk_files([functions_file(MAX_CHUNKS - 1)])

    assert len(chunks) == 3000


def test_more_than_3000_chunks_fails_permanently() -> None:
    with pytest.raises(PermanentIngestError) as caught:
        chunk_files([functions_file(MAX_CHUNKS)])

    assert caught.value.user_message == TOO_MANY_CHUNKS


def test_redacted_text_stays_redacted_in_every_chunk(tmp_path: Path) -> None:
    secret = "hunter2-" + "in-a-chunk"
    (tmp_path / "settings.py").write_bytes(
        f"def connect():\n    password = '{secret}'\n    return password\n".encode()
    )

    chunks = chunk_files(select_files(tmp_path).files)

    assert all(secret not in c.content for c in chunks)
    connect = next(c for c in chunks if c.symbol == "connect")
    assert REDACTED in connect.content


def test_config_file_is_one_config_chunk() -> None:
    text = "FROM python:3.12-slim\nCOPY . /app\nCMD python -m app\n"

    chunks = chunk_file(SourceFile("Dockerfile", "dockerfile", text))

    assert outline(chunks) == [(None, "config", 1, 3)]
    assert chunks[0].content == text.rstrip("\n")


def test_long_config_file_is_split_into_parts() -> None:
    text = "".join(f"key{i}: {i}\n" for i in range(450))

    chunks = chunk_file(SourceFile(".github/workflows/ci.yml", "yaml", text))

    assert outline(chunks) == [
        (None, "config", 1, 200),
        (None, "config", 201, 400),
        (None, "config", 401, 450),
    ]


REACT = """import React, { memo, forwardRef } from "react";

export const Card = memo(({ title }) => <div>{title}</div>);

const Input = forwardRef(function Input(props, ref) {
  return <input ref={ref} {...props} />;
});

export const Row = React.memo(React.forwardRef((props, ref) => <tr ref={ref} />));

const Wrapped = memo(
  forwardRef((p, r) => {
    return null;
  }),
);

export default memo(function Page() {
  return <main />;
});

const Alias = memo(Card);
const other = wrap(() => 1);
const fn = (x) => x + 1;
"""


def functions(chunks: list[Chunk]) -> dict[str, Chunk]:
    return {c.symbol: c for c in chunks if c.kind == "function" and c.symbol}


@pytest.mark.parametrize("path", ["Cards.tsx", "Cards.jsx"])
def test_react_components_wrapped_in_memo_and_forward_ref_are_chunked(
    path: str,
) -> None:
    chunks = (
        chunk_file(source(path, REACT))
        if path.endswith("tsx")
        else chunk_file(SourceFile(path, "javascript", REACT))
    )

    found = functions(chunks)

    assert {"Card", "Input", "Row", "Wrapped", "Page", "fn"} <= set(found)
    assert (
        found["Card"].content
        == "export const Card = memo(({ title }) => <div>{title}</div>);"
    )
    assert (found["Input"].start_line, found["Input"].end_line) == (5, 7)
    assert found["Input"].content.startswith(
        "const Input = forwardRef(function Input(props, ref) {"
    )
    assert found["Row"].content.startswith(
        "export const Row = React.memo(React.forwardRef("
    )
    assert (found["Wrapped"].start_line, found["Wrapped"].end_line) == (11, 15)
    assert found["Page"].content.startswith("export default memo(function Page() {")


def test_only_real_wrappers_around_a_function_count() -> None:
    chunks = chunk_file(source("Cards.tsx", REACT))

    found = functions(chunks)

    assert "Alias" not in found  # memo(Card) wraps a name, not a function body
    assert "other" not in found  # wrap() is not a React wrapper
    summary = next(c for c in chunks if c.kind == "file_summary")
    assert "Card" in summary.content and "Input" in summary.content


def test_an_anonymous_default_memo_is_named_default() -> None:
    chunks = chunk_file(source("A.tsx", "export default memo(() => <p />);\n"))

    assert "default" in functions(chunks)


def test_a_wrapped_component_inside_a_function_is_not_top_level() -> None:
    text = "function make() {\n  const Inner = memo(() => <p />);\n  return Inner;\n}\n"

    assert set(functions(chunk_file(source("A.tsx", text)))) == {"make"}


def test_a_broken_wrapped_component_still_gets_a_summary() -> None:
    chunks = chunk_file(
        source("B.tsx", "export const A = memo(() => <div><span></div>);\nconst = ;\n")
    )

    assert any(c.kind == "file_summary" for c in chunks)
