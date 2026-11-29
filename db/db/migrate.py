"""Applies db/migrations/*.sql in order and records each file in schema_migrations.

Run: python -m db.migrate [--local]   (--local first applies db/local/auth_shim.sql)
"""

import os
import sys
from pathlib import Path

import psycopg

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "migrations"
LOCAL_SHIM = ROOT / "local" / "auth_shim.sql"


def apply_local_shim(url: str) -> None:
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute(LOCAL_SHIM.read_text(encoding="utf-8"))


def apply_migrations(url: str) -> list[str]:
    applied: list[str] = []
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute(
            "create table if not exists schema_migrations ("
            "filename text primary key, applied_at timestamptz not null default now())"
        )
        conn.execute("alter table schema_migrations enable row level security")
        done = {
            row[0] for row in conn.execute("select filename from schema_migrations")
        }
        for path in sorted(MIGRATIONS.glob("*.sql")):
            if path.name in done:
                continue
            with conn.transaction():
                conn.execute(path.read_text(encoding="utf-8"))
                conn.execute(
                    "insert into schema_migrations (filename) values (%s)", (path.name,)
                )
            applied.append(path.name)
    return applied


def main() -> int:
    url = os.environ["DATABASE_URL"]
    if "--local" in sys.argv[1:]:
        apply_local_shim(url)
    for name in apply_migrations(url):
        print(f"applied {name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
