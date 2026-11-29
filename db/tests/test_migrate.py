from pathlib import Path

import psycopg

from db.migrate import apply_local_shim, apply_migrations
from db.testing import fresh_database

MIGRATIONS = Path(__file__).resolve().parents[1] / "migrations"


def test_migrations_apply_once_to_an_empty_database() -> None:
    expected = sorted(path.name for path in MIGRATIONS.glob("*.sql"))

    with fresh_database() as url:
        apply_local_shim(url)
        first = apply_migrations(url)
        second = apply_migrations(url)

        with psycopg.connect(url) as conn:
            recorded = [
                row[0]
                for row in conn.execute(
                    "select filename from app.schema_migrations order by filename"
                )
            ]

    assert expected
    assert first == expected
    assert second == []
    assert recorded == expected
