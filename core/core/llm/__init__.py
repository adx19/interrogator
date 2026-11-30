"""The LLM interface the interview code uses, and its errors. Used by the API only."""

from typing import Protocol, TypeVar

from pydantic import BaseModel

T = TypeVar("T", bound=BaseModel)

BUSY_MESSAGE = "The interviewer is busy. Try again in a minute."


class LLMError(Exception):
    """The LLM call failed. Messages never contain the API key or the model's reply."""


class LLMBusyError(LLMError):
    """Gemini stayed rate limited or overloaded after the retries; the API returns 503."""

    def __init__(self) -> None:
        super().__init__(BUSY_MESSAGE)


class LLMResponseError(LLMError):
    """The reply was not valid JSON or did not match the response schema."""


class LLM(Protocol):
    def generate_json(self, system: str, user: str, response_schema: type[T]) -> T:
        """Sends one prompt and returns the reply validated against response_schema."""
        ...
