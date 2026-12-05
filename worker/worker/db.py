"""The worker's database connections. It uses Supabase's session pooler (see docs/deploy.md),
so a connection keeps its session and prepared statements are fine. Every connection gets a
connect timeout and keepalives: a connection the network silently dropped (a sleeping
laptop, a pooler restart) then fails within about a minute instead of hanging.
"""

import os

import psycopg
from psycopg.rows import TupleRow

CONNECT_OPTIONS: dict[str, int | bool] = {
    "autocommit": True,
    "connect_timeout": 5,
    "keepalives": 1,
    "keepalives_idle": 30,
    "keepalives_interval": 10,
    "keepalives_count": 3,
}


def connect() -> psycopg.Connection[TupleRow]:
    conn: psycopg.Connection[TupleRow] = psycopg.connect(
        os.environ["DATABASE_URL"],
        **CONNECT_OPTIONS,  # type: ignore[arg-type]
    )
    return conn
