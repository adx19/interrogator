"""Turns kept files into chunks for embedding: top-level functions, classes (header and
method signatures only), methods, one summary per source file, and README sections.

Line numbers are 1-based and inclusive and match the original file, whether it uses LF
or CRLF. A file that doesn't parse cleanly still gets its summary.
"""

import re
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import PurePosixPath

import tree_sitter_javascript
import tree_sitter_python
import tree_sitter_typescript
from tree_sitter import Language, Node, Parser

from worker.errors import TOO_MANY_CHUNKS, ingest_error
from worker.files import CONFIG_LANGUAGES, SourceFile

MAX_CHUNKS = 3000
MAX_CHUNK_LINES = 200

_GRAMMARS = {
    "python": Language(tree_sitter_python.language()),
    "javascript": Language(tree_sitter_javascript.language()),
    "typescript": Language(tree_sitter_typescript.language_typescript()),
    "tsx": Language(tree_sitter_typescript.language_tsx()),
}

_JS_FUNCTION_VALUES = {"arrow_function", "function_expression", "generator_function"}
_REACT_WRAPPERS = {"memo", "forwardRef"}
_JS_CLASSES = {"class_declaration", "abstract_class_declaration", "class"}
_TS_TYPES = {"interface_declaration", "type_alias_declaration", "enum_declaration"}
_HEADING = re.compile(r" {0,3}#{1,6}(?:[ \t]|$)")
_FENCE = re.compile(r" {0,3}(```|~~~)")

Lines = list[tuple[int, str]]  # (1-based line number, text)


@dataclass(frozen=True)
class Chunk:
    file_path: str
    symbol: str | None
    kind: str  # function, class, method, readme or file_summary
    start_line: int
    end_line: int
    language: str
    content: str


@dataclass
class _Outline:
    """What a source file defines at top level, as line ranges."""

    # (kind, name, lines, methods, last line) in source order. Classes only: methods,
    # and the class's own last line (its lines skip method bodies, so may end earlier).
    items: list[tuple[str, str, Lines, list[tuple[str, Lines]], int | None]] = field(
        default_factory=list
    )
    imports: list[str] = field(default_factory=list)
    symbols: list[str] = field(default_factory=list)


class _Source:
    """The file's text with LF line endings, as bytes for the parser and as lines."""

    def __init__(self, text: str) -> None:
        self.text = text.replace("\r\n", "\n")
        self.data = self.text.encode("utf-8")
        self.lines = self.text.split("\n")
        if self.text.endswith("\n"):
            self.lines.pop()

    def node_text(self, node: Node) -> str:
        return self.data[node.start_byte : node.end_byte].decode("utf-8", "replace")

    def span(self, node: Node) -> tuple[int, int]:
        """1-based first and last line of a node."""
        start, end = node.start_point, node.end_point
        last = end.row if end.column == 0 and end.row > start.row else end.row + 1
        return start.row + 1, last

    def take(self, first: int, last: int, skip: set[int] | None = None) -> Lines:
        return [
            (number, self.lines[number - 1])
            for number in range(first, min(last, len(self.lines)) + 1)
            if not skip or number not in skip
        ]

    def name(self, node: Node | None, *fields: str) -> str | None:
        for name in fields:
            child = node.child_by_field_name(name) if node else None
            if child is not None:
                return self.node_text(child)
        return None


def _chunks(
    file: SourceFile,
    symbol: str | None,
    kind: str,
    lines: Lines,
    last_line: int | None = None,
) -> list[Chunk]:
    """One chunk, or parts of at most MAX_CHUNK_LINES lines with " (part n)" symbols.

    last_line, when given, is the end of a single chunk whose lines skip some of the
    lines it covers (a class without its method bodies still covers the whole class).
    """
    if not lines:
        return []
    if last_line is not None and len(lines) <= MAX_CHUNK_LINES:
        content = "\n".join(text for _, text in lines)
        return [
            Chunk(
                file.path, symbol, kind, lines[0][0], last_line, file.language, content
            )
        ]
    parts = [
        lines[i : i + MAX_CHUNK_LINES] for i in range(0, len(lines), MAX_CHUNK_LINES)
    ]
    chunks = []
    for number, part in enumerate(parts, 1):
        label = (
            symbol if len(parts) == 1 or symbol is None else f"{symbol} (part {number})"
        )
        content = "\n".join(text for _, text in part)
        chunks.append(
            Chunk(
                file.path, label, kind, part[0][0], part[-1][0], file.language, content
            )
        )
    return chunks


def _top_level(root: Node) -> Iterator[Node]:
    """Top-level nodes, looking one level into error nodes to keep what was recovered."""
    for child in root.children:
        if child.type == "ERROR":
            yield from child.children
        else:
            yield child


def _without_bodies(
    source: _Source, outer: Node, methods: list[tuple[Node, int | None]]
) -> Lines:
    """The class's lines minus each method's body (kept: everything up to its body)."""
    first, last = source.span(outer)
    skip: set[int] = set()
    for method, signature_end in methods:
        if signature_end is not None:
            skip.update(range(signature_end + 1, source.span(method)[1] + 1))
    return source.take(first, last, skip)


# Python


def _python_definition(node: Node) -> tuple[Node, Node] | None:
    """(outer node with decorators, function or class node), or None."""
    if node.type == "decorated_definition":
        inner = node.child_by_field_name("definition")
        if inner is not None and inner.type in (
            "function_definition",
            "class_definition",
        ):
            return node, inner
        return None
    if node.type in ("function_definition", "class_definition"):
        return node, node
    return None


def _python_signature_end(function: Node) -> int | None:
    """The line of the colon that ends a def's signature."""
    colon = next((c for c in function.children if c.type == ":"), None)
    return colon.start_point.row + 1 if colon is not None else None


def _python_outline(source: _Source, root: Node) -> _Outline:
    outline = _Outline()
    for node in _top_level(root):
        if node.type in (
            "import_statement",
            "import_from_statement",
            "future_import_statement",
        ):
            outline.imports.append(" ".join(source.node_text(node).split()))
            continue
        definition = _python_definition(node)
        name = source.name(definition[1], "name") if definition else None
        if definition is None or name is None:
            continue
        outer, inner = definition
        outline.symbols.append(name)
        if inner.type == "function_definition":
            outline.items.append(
                ("function", name, source.take(*source.span(outer)), [], None)
            )
            continue
        methods: list[tuple[str, Lines]] = []
        signatures: list[tuple[Node, int | None]] = []
        body = inner.child_by_field_name("body")
        for member in body.children if body else []:
            method = _python_definition(member)
            method_name = source.name(method[1], "name") if method else None
            if (
                method is None
                or method_name is None
                or method[1].type != "function_definition"
            ):
                continue
            methods.append(
                (f"{name}.{method_name}", source.take(*source.span(method[0])))
            )
            signatures.append((method[0], _python_signature_end(method[1])))
        lines = _without_bodies(source, outer, signatures)
        outline.items.append(("class", name, lines, methods, source.span(outer)[1]))
    return outline


# JavaScript and TypeScript


def _js_signature_end(member: Node) -> int | None:
    """The line where a method's body starts; None for signatures without a body."""
    body = member.child_by_field_name("body")
    if body is None:
        value = member.child_by_field_name("value")
        body = value.child_by_field_name("body") if value is not None else None
    if body is None or body.type != "statement_block":
        return None
    return body.start_point.row + 1


def _js_class(
    source: _Source, outline: _Outline, name: str, outer: Node, node: Node
) -> None:
    methods: list[tuple[str, Lines]] = []
    signatures: list[tuple[Node, int | None]] = []
    body = node.child_by_field_name("body")
    for member in body.named_children if body else []:
        is_method = member.type in ("method_definition", "abstract_method_signature")
        value = member.child_by_field_name("value")
        is_function_field = member.type in (
            "field_definition",
            "public_field_definition",
        ) and (value is not None and value.type in _JS_FUNCTION_VALUES)
        member_name = source.name(member, "name", "property")
        if not (is_method or is_function_field) or member_name is None:
            continue
        methods.append((f"{name}.{member_name}", source.take(*source.span(member))))
        signatures.append((member, _js_signature_end(member)))
    lines = _without_bodies(source, outer, signatures)
    outline.items.append(("class", name, lines, methods, source.span(outer)[1]))


def _is_require(source: _Source, declaration: Node) -> bool:
    for declarator in declaration.named_children:
        value = declarator.child_by_field_name("value")
        if (
            value is not None
            and value.type == "call_expression"
            and source.name(value, "function") == "require"
        ):
            return True
    return False


def _unwrapped_function(source: _Source, value: Node | None) -> Node | None:
    """The function inside memo(...) or forwardRef(...) (also React.memo), however deeply
    wrapped, or the function itself when it is not wrapped; None for anything else, such as
    memo(Card), which wraps a name, or some other call."""
    while value is not None and value.type == "call_expression":
        callee = value.child_by_field_name("function")
        if callee is None:
            return None
        if callee.type == "member_expression":
            owner = callee.child_by_field_name("object")
            callee = callee.child_by_field_name("property")
            if callee is None or owner is None or source.node_text(owner) != "React":
                return None
        elif callee.type != "identifier":
            return None
        if source.node_text(callee) not in _REACT_WRAPPERS:
            return None
        arguments = value.child_by_field_name("arguments")
        value = (
            arguments.named_children[0]
            if arguments and arguments.named_children
            else None
        )
    return value if value is not None and value.type in _JS_FUNCTION_VALUES else None


def _js_outline(source: _Source, root: Node) -> _Outline:
    outline = _Outline()
    for statement in _top_level(root):
        if statement.type == "import_statement":
            outline.imports.append(" ".join(source.node_text(statement).split()))
            continue
        node: Node | None = statement
        if statement.type == "export_statement":
            node = statement.child_by_field_name(
                "declaration"
            ) or statement.child_by_field_name("value")
        if node is None:
            continue
        if node.type in _TS_TYPES:
            type_name = source.name(node, "name")
            if type_name:
                outline.symbols.append(type_name)
        elif node.type in ("function_declaration", "generator_function_declaration"):
            name = source.name(node, "name")
            if name:
                outline.symbols.append(name)
                outline.items.append(
                    ("function", name, source.take(*source.span(statement)), [], None)
                )
        elif node.type in _JS_FUNCTION_VALUES or (
            node.type == "call_expression"
            and _unwrapped_function(source, node) is not None
        ):  # export default () => ... or export default memo(function Page() ...)
            function = _unwrapped_function(source, node)
            name = (function and source.name(function, "name")) or "default"
            outline.symbols.append(name)
            outline.items.append(
                ("function", name, source.take(*source.span(statement)), [], None)
            )
        elif node.type in _JS_CLASSES:
            name = source.name(node, "name") or "default"
            outline.symbols.append(name)
            _js_class(source, outline, name, statement, node)
        elif node.type in ("lexical_declaration", "variable_declaration"):
            if statement is node and _is_require(source, node):
                outline.imports.append(" ".join(source.node_text(node).split()))
                continue
            declarators = [
                c for c in node.named_children if c.type == "variable_declarator"
            ]
            for declarator in declarators:
                value = _unwrapped_function(
                    source, declarator.child_by_field_name("value")
                )
                name = source.name(declarator, "name")
                if value is None or name is None:
                    continue
                # A lone declaration keeps its "export const" line; several share one.
                outer = statement if len(declarators) == 1 else declarator
                outline.symbols.append(name)
                outline.items.append(
                    ("function", name, source.take(*source.span(outer)), [], None)
                )
    return outline


def _grammar(file: SourceFile) -> str | None:
    if file.language == "typescript":
        return (
            "tsx" if PurePosixPath(file.path).suffix.lower() == ".tsx" else "typescript"
        )
    return file.language if file.language in _GRAMMARS else None


def _summary(file: SourceFile, source: _Source, outline: _Outline) -> Chunk:
    imports = "\n".join(f"  {line}" for line in outline.imports) or "  none"
    symbols = ", ".join(outline.symbols) or "none"
    content = f"File: {file.path}\nLanguage: {file.language}\nImports:\n{imports}\nSymbols: {symbols}"
    return Chunk(
        file.path,
        None,
        "file_summary",
        1,
        max(len(source.lines), 1),
        file.language,
        content,
    )


def _readme_chunks(file: SourceFile, source: _Source) -> list[Chunk]:
    """Split before each Markdown heading (outside code fences); blank parts are dropped."""
    starts = [1]
    fence: str | None = None
    for number, line in enumerate(source.lines, 1):
        opening = _FENCE.match(line)
        if opening:
            if fence is None:
                fence = opening.group(1)
            elif line.lstrip().startswith(fence):
                fence = None
        elif fence is None and _HEADING.match(line) and number > 1:
            starts.append(number)
    chunks = []
    for index, first in enumerate(starts):
        last = starts[index + 1] - 1 if index + 1 < len(starts) else len(source.lines)
        while last >= first and not source.lines[last - 1].strip():
            last -= 1
        chunks.extend(_chunks(file, None, "readme", source.take(first, last)))
    return chunks


def chunk_file(file: SourceFile) -> list[Chunk]:
    source = _Source(file.text)
    if file.language in CONFIG_LANGUAGES:
        return _chunks(file, None, "config", source.take(1, len(source.lines)))
    grammar = _grammar(file)
    if grammar is None:
        return _readme_chunks(file, source)
    try:
        root = Parser(_GRAMMARS[grammar]).parse(source.data).root_node
        outline = (_python_outline if grammar == "python" else _js_outline)(
            source, root
        )
    except Exception:  # noqa: BLE001 - a file that can't be outlined still gets its summary
        outline = _Outline()
    chunks: list[Chunk] = []
    for kind, name, lines, methods, last_line in outline.items:
        chunks.extend(_chunks(file, name, kind, lines, last_line))
        for method_name, method_lines in methods:
            chunks.extend(_chunks(file, method_name, "method", method_lines))
    chunks.append(_summary(file, source, outline))
    return chunks


def chunk_files(files: list[SourceFile]) -> list[Chunk]:
    """Chunks for every kept file; more than MAX_CHUNKS fails the ingest permanently."""
    chunks: list[Chunk] = []
    for file in files:
        chunks.extend(chunk_file(file))
        if len(chunks) > MAX_CHUNKS:
            raise ingest_error(TOO_MANY_CHUNKS)
    return chunks
