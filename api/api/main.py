import os
from typing import Annotated, Any

import psycopg
from fastapi import Depends, FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from psycopg.rows import TupleRow
from starlette.exceptions import HTTPException

from api import projects, sessions
from api.auth import require_user
from api.database import user_db
from api.errors import (
    ApiError,
    handle_api_error,
    handle_http_error,
    handle_unexpected_error,
    handle_validation_error,
)
from api.middleware import BodyLimit, SecurityHeaders

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_exception_handler(ApiError, handle_api_error)
app.add_exception_handler(HTTPException, handle_http_error)
app.add_exception_handler(RequestValidationError, handle_validation_error)
app.add_exception_handler(Exception, handle_unexpected_error)

# The last one added runs first: headers on everything, then CORS, then the body limit.
app.add_middleware(BodyLimit)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in os.environ.get("FRONTEND_ORIGINS", "").split(",")
        if origin.strip()
    ],
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)
app.add_middleware(SecurityHeaders)

app.include_router(projects.router)
app.include_router(sessions.router)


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
