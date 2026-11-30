import logging
from typing import Any

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from api.middleware import SECURITY_HEADERS

logger = logging.getLogger(__name__)


class ApiError(Exception):
    """An error returned to the client as a code and a message, never internal detail.
    extra adds fields such as reset_at."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        headers: dict[str, str] | None = None,
        extra: dict[str, Any] | None = None,
    ) -> None:
        self.status_code = status_code
        self.code = code
        self.message = message
        self.headers = headers
        self.extra = extra or {}


async def handle_api_error(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, ApiError)
    return JSONResponse(
        {"code": exc.code, "message": exc.message, **exc.extra},
        exc.status_code,
        exc.headers,
    )


# FastAPI's and Starlette's own errors, in the same shape.
_HTTP_ERRORS = {
    404: ("not_found", "Not found."),
    405: ("method_not_allowed", "This method is not allowed here."),
    413: ("too_large", "The request is too large."),
}


async def handle_http_error(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, HTTPException)
    code, message = _HTTP_ERRORS.get(exc.status_code, ("http_error", "Request failed."))
    return JSONResponse(
        {"code": code, "message": message}, exc.status_code, exc.headers
    )


async def handle_validation_error(request: Request, exc: Exception) -> JSONResponse:
    # No field details: they can echo the request body back.
    return JSONResponse(
        {"code": "invalid_request", "message": "The request is not valid."}, 422
    )


async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
    # Only the exception type is logged: messages can carry request data.
    logger.error(
        "unhandled %s on %s %s", type(exc).__name__, request.method, request.url.path
    )
    # Built outside the middleware stack, so it carries the security headers itself.
    return JSONResponse(
        {"code": "internal_error", "message": "Something went wrong. Try again later."},
        500,
        SECURITY_HEADERS,
    )
