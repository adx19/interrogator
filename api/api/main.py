from typing import Annotated, Any

import psycopg
from fastapi import Depends, FastAPI
from psycopg.rows import TupleRow

from api.auth import require_user
from api.database import user_db
from api.errors import ApiError, handle_api_error, handle_unexpected_error

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_exception_handler(ApiError, handle_api_error)
app.add_exception_handler(Exception, handle_unexpected_error)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/me")
def me(
    claims: Annotated[dict[str, Any], Depends(require_user)],
    conn: Annotated[psycopg.Connection[TupleRow], Depends(user_db)],
) -> dict[str, Any]:
    # No owner filter on purpose: RLS returns only the signed-in user's profile.
    row = conn.execute("select display_name from profiles").fetchone()
    return {"user_id": claims["sub"], "display_name": row[0] if row else None}
