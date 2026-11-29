"""Per-request database access as the signed-in user, so RLS applies to every query."""

import json
import os
from collections.abc import Iterator
from typing import Annotated, Any

import psycopg
from fastapi import Depends
from psycopg.rows import TupleRow

from api.auth import require_user


def user_db(
    claims: Annotated[dict[str, Any], Depends(require_user)],
) -> Iterator[psycopg.Connection[TupleRow]]:
    """One transaction per request: committed if the route succeeds, rolled back if not."""
    with psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=5) as conn:
        conn.execute("set local role authenticated")
        conn.execute(
            "select set_config('request.jwt.claims', %s, true),"
            " set_config('search_path', 'app', true)",
            (json.dumps(claims),),
        )
        yield conn
