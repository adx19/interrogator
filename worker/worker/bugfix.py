"""Bug-fix tasks, made at ingest with no LLM: one deterministic mutation per level.

A task takes one function or method chunk and changes one thing with tree-sitter: a
comparison at a boundary, an equality, an and/or, an integer off by one, or one side of
an `and` dropped from an if. The mutated code must still parse with no errors. The
code is only parsed and rewritten as text, never run.
"""

import re
from collections.abc import Iterator
from dataclasses import dataclass

from tree_sitter import Node, Parser

from worker.chunks import _GRAMMARS, Chunk

KINDS = ("boundary", "equality", "boolean", "off_by_one", "dropped_condition")

# One fixed sentence per kind: what goes wrong, never where or how to fix it.
SYMPTOMS = {
    "boundary": "Values at the edge of the allowed range are handled the wrong way.",
    "equality": "Some inputs take the opposite path to the one they should.",
    "boolean": (
        "Certain combinations of inputs get the wrong decision, even though each"
        " input on its own looks fine."
    ),
    "off_by_one": "Some results come out exactly one step away from what they should be.",
    "dropped_condition": "Some inputs that should be turned away get through.",
}

INTERN_MAX_LINES = 30  # intern: under 30 lines
MID_MIN_LINES = 20  # mid: a longer function
SENIOR_TOPICS = ("caching", "concurrency_jobs", "failure_handling", "data_consistency")

_LEVELS: dict[str, tuple[str, ...]] = {
    "intern": ("boundary", "equality", "boolean"),
    "junior": KINDS,
    "mid": ("off_by_one", "boundary"),
    "senior": ("dropped_condition",),
}
_BOUNDARY = {"<": "<=", "<=": "<", ">": ">=", ">=": ">"}
_EQUALITY = {"==": "!=", "!=": "==", "===": "!==", "!==": "==="}
_BOOLEAN = {"and": "or", "or": "and", "&&": "||", "||": "&&"}
_SWAPS = {"boundary": _BOUNDARY, "equality": _EQUALITY, "boolean": _BOOLEAN}
_PART = re.compile(r" \(part \d+\)$")

Edit = tuple[int, int, bytes]  # start byte, end byte, replacement


@dataclass(frozen=True)
class Task:
    level: str
    kind: str
    file_path: str
    symptom: str
    buggy_code: str
    original_code: str
    expected_fix: str


def _grammar(chunk: Chunk) -> str | None:
    if chunk.language == "typescript" and chunk.file_path.endswith(".tsx"):
        return "tsx"
    return chunk.language if chunk.language in _GRAMMARS else None


def _wrap(chunk: Chunk) -> tuple[str, str]:
    """A method chunk parses only inside a class: the text around it while parsing."""
    if chunk.kind != "method":
        return "", ""
    return (
        ("class _W:\n", "") if chunk.language == "python" else ("class _W {\n", "\n}")
    )


def _walk(node: Node) -> Iterator[Node]:
    yield node
    for child in node.children:
        yield from _walk(child)


def _operator(node: Node) -> Node | None:
    """The operator token of a comparison, boolean or binary expression."""
    found = node.child_by_field_name("operator")
    if found is not None:
        return found
    # Python comparisons have their operators as plain children.
    return next(
        (
            c
            for c in node.children
            if not c.is_named and c.type in _BOUNDARY | _EQUALITY
        ),
        None,
    )


def _sites(root: Node, kind: str, data: bytes) -> Iterator[Edit]:
    for node in _walk(root):
        if kind in _SWAPS and node.type in (
            "comparison_operator",
            "boolean_operator",
            "binary_expression",
        ):
            op = _operator(node)
            if op is not None and op.type in _SWAPS[kind]:
                yield op.start_byte, op.end_byte, _SWAPS[kind][op.type].encode()
        elif kind == "off_by_one" and node.type in ("integer", "number"):
            text = data[node.start_byte : node.end_byte]
            if text.isdigit() and _counts(node):
                yield node.start_byte, node.end_byte, str(int(text) + 1).encode()
        elif kind == "dropped_condition" and node.type in (
            "if_statement",
            "elif_clause",
        ):
            condition = node.child_by_field_name("condition")
            if condition is not None and condition.type == "parenthesized_expression":
                condition = (
                    condition.named_children[0] if condition.named_children else None
                )
            if condition is None or condition.type not in (
                "boolean_operator",
                "binary_expression",
            ):
                continue
            op, left = _operator(condition), condition.child_by_field_name("left")
            if op is not None and op.type in ("and", "&&") and left is not None:
                yield (
                    condition.start_byte,
                    condition.end_byte,
                    data[left.start_byte : left.end_byte],
                )


def _counts(number: Node) -> bool:
    """An integer used as a bound: in a comparison, + or -, an index, or range()."""
    parent = number.parent
    if parent is None:
        return False
    if parent.type in (
        "comparison_operator",
        "subscript",
        "slice",
        "subscript_expression",
    ):
        return True
    if parent.type in ("binary_operator", "binary_expression"):
        op = _operator(parent)
        return op is not None and op.type in ("+", "-", *_BOUNDARY)
    if parent.type == "argument_list" and parent.parent is not None:
        function = parent.parent.child_by_field_name("function")
        return (
            function is not None
            and function.type == "identifier"
            and function.text == b"range"
        )
    return False


def mutate(chunk: Chunk, kind: str) -> str | None:
    """The chunk's code with the first change of this kind that still parses, or None."""
    grammar = _grammar(chunk)
    if grammar is None or chunk.kind not in ("function", "method"):
        return None
    before, after = _wrap(chunk)
    data = f"{before}{chunk.content}{after}".encode()
    parser = Parser(_GRAMMARS[grammar])
    tree = parser.parse(data)
    if tree.root_node.has_error:
        return None
    for start, end, replacement in _sites(tree.root_node, kind, data):
        changed = data[:start] + replacement + data[end:]
        if changed != data and not parser.parse(changed).root_node.has_error:
            text = changed.decode()
            return text[len(before) : len(text) - len(after)]
    return None


def _name(chunk: Chunk) -> str:
    return _PART.sub("", chunk.symbol or "").rsplit(".", 1)[-1]


def _is_called(chunk: Chunk, others: list[Chunk]) -> bool:
    name = _name(chunk)
    if not name:
        return False
    call = re.compile(rf"(?<![\w])(?<!def )(?<!function ){re.escape(name)}\s*\(")
    return any(call.search(other.content) for other in others if other is not chunk)


def _lines(chunk: Chunk) -> int:
    return chunk.end_line - chunk.start_line + 1


def build_tasks(chunks: list[Chunk], senior: set[tuple[str, int]]) -> list[Task]:
    """One task per level when a suitable function exists. senior holds the
    (file_path, start_line) of chunks matched to SENIOR_TOPICS; they are tried first."""
    code = sorted(
        (c for c in chunks if c.kind in ("function", "method") and _grammar(c)),
        key=lambda c: (c.file_path, c.start_line),
    )
    candidates = {
        "intern": [c for c in code if _lines(c) < INTERN_MAX_LINES],
        "junior": [c for c in code if _is_called(c, code)],
        "mid": [c for c in code if _lines(c) >= MID_MIN_LINES],
        "senior": sorted(code, key=lambda c: (c.file_path, c.start_line) not in senior),
    }
    tasks = []
    for level, kinds in _LEVELS.items():
        found = next(
            (
                (chunk, kind, buggy)
                for chunk in candidates[level]
                for kind in kinds
                if (buggy := mutate(chunk, kind)) is not None
            ),
            None,
        )
        if found is not None:
            chunk, kind, buggy = found
            tasks.append(
                Task(
                    level,
                    kind,
                    chunk.file_path,
                    SYMPTOMS[kind],
                    buggy,
                    chunk.content,
                    chunk.content,
                )
            )
    return tasks
