import re

import pytest
import tree_sitter_javascript
import tree_sitter_python
import tree_sitter_typescript
from tree_sitter import Language, Parser

from worker.bugfix import KINDS, SYMPTOMS, build_tasks, mutate
from worker.chunks import Chunk

PY = """def clamp(value, low, high):
    if value < low and value > 0:
        return low
    if value == high or value != 0:
        return high
    items = list(range(0, value))
    return items[value - 1]"""

JS = """function clamp(value, low, high) {
  if (value < low && value > 0) {
    return low;
  }
  if (value === high || value !== 0) {
    return high;
  }
  const items = [];
  return items[value - 1];
}"""

TS = """export function clamp(value: number, low: number, high: number): number {
  if (value < low && value > 0) {
    return low;
  }
  if (value === high || value !== 0) {
    return high;
  }
  const items: number[] = [];
  return items[value - 1];
}"""

GRAMMARS = {
    "python": Language(tree_sitter_python.language()),
    "javascript": Language(tree_sitter_javascript.language()),
    "typescript": Language(tree_sitter_typescript.language_typescript()),
}

EXPECTED = {
    # kind: (python change, js/ts change): the first site in the function, in order
    "boundary": ("value <= low", "value <= low"),
    "equality": ("value != high", "value !== high"),
    "boolean": ("value < low or value > 0", "value < low || value > 0"),
    "off_by_one": ("value > 1", "value > 1"),
    "dropped_condition": ("    if value < low:\n", "  if (value < low) {\n"),
}


def chunk(
    content: str,
    language: str = "python",
    *,
    path: str = "app.py",
    symbol: str = "clamp",
    kind: str = "function",
    start: int = 1,
) -> Chunk:
    lines = content.count("\n") + 1
    return Chunk(path, symbol, kind, start, start + lines - 1, language, content)


def parses(text: str, language: str, method: bool = False) -> bool:
    if method:
        text = (
            f"class W:\n{text}\n" if language == "python" else f"class W {{\n{text}\n}}"
        )
    tree = Parser(GRAMMARS[language]).parse(text.encode())
    return not tree.root_node.has_error


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize(
    ("language", "source", "path"),
    [
        ("python", PY, "app.py"),
        ("javascript", JS, "app.js"),
        ("typescript", TS, "app.ts"),
    ],
)
def test_each_mutation_parses_and_differs(
    kind: str, language: str, source: str, path: str
) -> None:
    original = chunk(source, language, path=path)

    buggy = mutate(original, kind)

    assert buggy is not None and buggy != source
    assert parses(buggy, language)
    change = EXPECTED[kind][0 if language == "python" else 1]
    assert change in buggy
    assert original.content == source  # the chunk itself is untouched


@pytest.mark.parametrize(
    ("language", "content"),
    [
        ("python", "    def check(self, x):\n        return x < 3"),
        ("typescript", "  check(x: number): boolean {\n    return x < 3;\n  }"),
    ],
)
def test_methods_are_mutated_in_place(language: str, content: str) -> None:
    method = chunk(
        content,
        language,
        path="a.ts" if language != "python" else "a.py",
        symbol="A.check",
        kind="method",
    )

    buggy = mutate(method, "boundary")

    assert buggy == content.replace("x < 3", "x <= 3")
    assert parses(buggy, language, method=True)


def test_nothing_to_mutate_gives_none() -> None:
    assert mutate(chunk("def f():\n    return 1"), "boundary") is None
    assert mutate(chunk("def f(a, b):\n    return a or b"), "dropped_condition") is None


def test_a_function_that_does_not_parse_is_never_used() -> None:
    assert mutate(chunk("def f(x):\n    return x < (3"), "boundary") is None


def long_function(name: str, body_line: str, lines: int = 25) -> str:
    filler = "".join(f"    step_{i} = {i}\n" for i in range(lines - 3))
    return f"def {name}(x):\n{filler}{body_line}\n    return x"


def tasks_by_level(
    chunks: list[Chunk], senior: set[tuple[str, int]] | None = None
) -> dict[str, object]:
    return {task.level: task for task in build_tasks(chunks, senior or set())}


def test_intern_gets_a_short_function_with_a_comparison_or_boolean_flip() -> None:
    long_one = chunk(
        long_function("big", "    if x < 3:\n        x = 1", lines=35), path="a.py"
    )
    short = chunk("def small(x):\n    return x < 3", path="b.py")

    task = build_tasks([long_one, short], set())
    intern = next(t for t in task if t.level == "intern")

    assert intern.file_path == "b.py"
    assert intern.kind in ("boundary", "equality", "boolean")
    assert intern.buggy_code == "def small(x):\n    return x <= 3"


def test_junior_gets_a_function_another_chunk_calls() -> None:
    lonely = chunk("def lonely(x):\n    return x < 3", path="a.py", symbol="lonely")
    helper = chunk("def helper(x):\n    return x < 3", path="b.py", symbol="helper")
    caller = chunk("def main():\n    return helper(1)", path="c.py", symbol="main")

    junior = next(
        t for t in build_tasks([lonely, helper, caller], set()) if t.level == "junior"
    )

    assert junior.file_path == "b.py"


def test_a_definition_is_not_a_call() -> None:
    helper = chunk("def helper(x):\n    return x < 3", path="b.py", symbol="helper")
    other = chunk("def other(helper):\n    return 1", path="c.py", symbol="other")

    assert "junior" not in {t.level for t in build_tasks([helper, other], set())}


def test_mid_gets_a_boundary_or_off_by_one_in_a_longer_function() -> None:
    short = chunk("def small(x):\n    return x < 3", path="a.py")
    longer = chunk(long_function("big", "    total = x + 1"), path="b.py")

    mid = next(t for t in build_tasks([short, longer], set()) if t.level == "mid")

    assert mid.file_path == "b.py" and mid.kind == "off_by_one"
    assert "total = x + 2" in mid.buggy_code


def test_senior_prefers_a_dropped_condition_in_risky_topic_code() -> None:
    plain = chunk(
        "def a(x, y):\n    if x and y:\n        return 1\n    return 0", path="a.py"
    )
    risky = chunk(
        "def b(x, y):\n    if x > 0 and y:\n        return 1\n    return 0", path="b.py"
    )

    with_topics = tasks_by_level([plain, risky], {("b.py", 1)})
    without = tasks_by_level([plain, risky])

    assert with_topics["senior"].file_path == "b.py"  # type: ignore[attr-defined]
    assert without["senior"].file_path == "a.py"  # type: ignore[attr-defined]
    assert with_topics["senior"].kind == "dropped_condition"  # type: ignore[attr-defined]


def test_levels_without_a_suitable_function_are_skipped() -> None:
    chunks = [
        chunk("def f():\n    return 1"),
        chunk("class A:\n    pass", kind="class", symbol="A"),
        Chunk("README.md", "Intro", "readme", 1, 3, "markdown", "if x < 3 and y"),
        Chunk("app.py", None, "file_summary", 1, 2, "python", "x < 3"),
    ]

    assert build_tasks(chunks, set()) == []


def test_tasks_are_deterministic_and_keep_the_original() -> None:
    chunks = [
        chunk(PY, path="a.py"),
        chunk(JS, "javascript", path="b.js"),
        chunk(
            long_function("big", "    if x > 1 and x < 9:\n        x = 0"), path="c.py"
        ),
        chunk("def run():\n    return clamp(1, 2, 3)", path="d.py", symbol="run"),
    ]

    first = build_tasks(chunks, set())
    second = build_tasks(list(reversed(chunks)), set())

    assert first == second
    assert {t.level for t in first} == {"intern", "junior", "mid", "senior"}
    by_source = {c.file_path: c.content for c in chunks}
    for task in first:
        assert task.expected_fix == task.original_code == by_source[task.file_path]
        assert task.buggy_code != task.original_code
        assert task.symptom == SYMPTOMS[task.kind]


def test_symptoms_describe_behaviour_not_the_fix() -> None:
    assert set(SYMPTOMS) == set(KINDS)
    assert SYMPTOMS["boundary"] == (
        "Values at the edge of the allowed range are handled the wrong way."
    )
    for symptom in SYMPTOMS.values():
        assert not re.search(r"[<>=!&|0-9]", symptom), symptom
        assert not re.search(
            r"\b(line|operator|and|or|fix|condition)\b", symptom, re.IGNORECASE
        )
