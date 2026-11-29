import logging

from fastapi import Request
from fastapi.responses import JSONResponse

logger = logging.getLogger(__name__)


class ApiError(Exception):
    """An error returned to the client as a code and a message, never internal detail."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        headers: dict[str, str] | None = None,
    ) -> None:
        self.status_code = status_code
        self.code = code
        self.message = message
        self.headers = headers


async def handle_api_error(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, ApiError)
    return JSONResponse(
        {"code": exc.code, "message": exc.message}, exc.status_code, exc.headers
    )


async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
    # Only the exception type is logged: messages can carry request data.
    logger.error(
        "unhandled %s on %s %s", type(exc).__name__, request.method, request.url.path
    )
    return JSONResponse(
        {"code": "internal_error", "message": "Something went wrong. Try again later."},
        500,
    )
