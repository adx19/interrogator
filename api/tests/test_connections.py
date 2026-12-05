"""The API reaches Supabase through its transaction pooler, which cannot keep prepared
statements between transactions and needs short, bounded connections."""

import ast
from pathlib import Path

API = Path(__file__).resolve().parents[1] / "api"


def connect_calls() -> list[tuple[str, ast.Call]]:
    found = []
    for path in sorted(API.glob("*.py")):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Attribute)
                and node.func.attr == "connect"
                and getattr(node.func.value, "id", "") == "psycopg"
            ):
                found.append((f"{path.name}:{node.lineno}", node))
    return found


def keyword(call: ast.Call, name: str) -> ast.expr | None:
    return next((k.value for k in call.keywords if k.arg == name), None)


def test_the_api_opens_connections_somewhere() -> None:
    assert connect_calls(), "the scan found no psycopg.connect call"


def test_every_connection_gives_up_quickly_instead_of_hanging() -> None:
    for where, call in connect_calls():
        timeout = keyword(call, "connect_timeout")
        assert isinstance(timeout, ast.Constant), where
        assert isinstance(timeout.value, int) and 0 < timeout.value <= 10, where


def test_no_connection_uses_prepared_statements() -> None:
    for where, call in connect_calls():
        value = keyword(call, "prepare_threshold")
        assert isinstance(value, ast.Constant) and value.value is None, where


def test_connections_do_not_leak_between_requests() -> None:
    # Each is a `with` block: closed when the request ends, never kept in a module global.
    source = (API / "database.py").read_text(encoding="utf-8")
    assert source.count("with psycopg.connect(") == len(connect_calls())
