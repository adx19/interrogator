import os

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from starlette.exceptions import HTTPException

from api import me, projects, sessions, shares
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
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-Share-Token"],
)
app.add_middleware(SecurityHeaders)

app.include_router(me.router)
app.include_router(projects.router)
app.include_router(sessions.router)
app.include_router(shares.router)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
