"""Per-request database access as the signed-in user, so RLS applies to every query."""

import json
import os
from collections.abc import Iterator
from typing import Annotated, Any

import psycopg
from core.interview.session import UserDB
from fastapi import Depends
from psycopg.rows import TupleRow

from api.auth import require_user

# On Render the API reaches Supabase through its transaction pooler, which can't keep
# prepared statements between transactions: psycopg must never prepare any
# (prepare_threshold=None on every connection).


def user_db(
    claims: Annotated[dict[str, Any], Depends(require_user)],
) -> Iterator[psycopg.Connection[TupleRow]]:
    """One transaction per request: committed if the route succeeds, rolled back if not."""
    with psycopg.connect(
        os.environ["DATABASE_URL"], connect_timeout=5, prepare_threshold=None
    ) as conn:
        conn.execute("set local role authenticated")
        conn.execute(
            "select set_config('request.jwt.claims', %s, true),"
            " set_config('search_path', 'app', true)",
            (json.dumps(claims),),
        )
        yield conn


def user_session(
    claims: Annotated[dict[str, Any], Depends(require_user)],
) -> Iterator[UserDB]:
    """An autocommit connection for routes that run their own short transactions
    (UserDB.transaction), so no transaction is open while the LLM works and every
    write is committed before the response is built."""
    with psycopg.connect(
        os.environ["DATABASE_URL"],
        autocommit=True,
        connect_timeout=5,
        prepare_threshold=None,
    ) as conn:
        yield UserDB(conn, claims)


def read_shared_report(token_hash: bytes) -> dict[str, Any] | None:
    """The public shared report for a token hash, or None for an unknown or revoked one.
    Runs on the API's own login role with no user claims: app.shared_report is callable
    by no user role."""
    with psycopg.connect(
        os.environ["DATABASE_URL"], connect_timeout=5, prepare_threshold=None
    ) as conn:
        row = conn.execute("select app.shared_report(%s)", (token_hash,)).fetchone()
    return row[0] if row else None
