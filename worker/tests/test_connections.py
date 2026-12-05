"""Every database connection of the worker goes through worker.db, so each one gets the
timeout and the keepalives that notice a dropped network."""

import ast
from pathlib import Path

from worker import db

WORKER = Path(__file__).resolve().parents[1] / "worker"


def test_nothing_outside_db_opens_its_own_connection() -> None:
    offenders = []
    for path in sorted(WORKER.glob("*.py")):
        if path.name == "db.py":
            continue
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Attribute)
                and node.func.attr == "connect"
                and getattr(node.func.value, "id", "") == "psycopg"
            ):
                offenders.append(f"{path.name}:{node.lineno}")
    assert offenders == []


def test_the_shared_options_notice_a_dead_connection() -> None:
    options = db.CONNECT_OPTIONS

    assert options["connect_timeout"] == 5
    assert options["autocommit"] is True
    assert options["keepalives"] == 1
    # Dead after about idle + interval x count seconds: well under two minutes.
    dead_after = (
        options["keepalives_idle"]
        + options["keepalives_interval"] * options["keepalives_count"]
    )
    assert dead_after <= 90
