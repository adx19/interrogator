"""Gemini over plain HTTPS (standard library urllib), with JSON output and a schema.

The key is sent only in the x-goog-api-key header, never in the URL, and no error built
here carries the key, the request or the reply. Redirects are not followed.
"""

import json
import os
import urllib.error
import urllib.request
from collections.abc import Callable, Iterable
from time import sleep as real_sleep

from pydantic import ValidationError

from core.llm import LLMBusyError, LLMError, LLMResponseError, T

MODEL_ID = "gemini-3.1-flash-lite"
FALLBACK_MODEL_ID = "gemini-3.5-flash"  # tried once when the primary stays busy
API_URL = (
    "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
)
TIMEOUT_SECONDS = 30
BACKOFF_SECONDS = (2.0, 4.0)  # waits before the two retries
MAX_WAIT_SECONDS = 10.0  # a longer Retry-After gives up at once
RETRY_STATUSES = (429, 503)
NO_REPLY = 0  # the "status" of a timeout or a dropped connection
MAX_NO_REPLY = 2  # tries before giving up on a model that does not answer

Transport = Callable[
    [str, dict[str, str], bytes, float], tuple[int, dict[str, str], bytes]
]


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: object, **kwargs: object) -> None:
        return None


_opener = urllib.request.build_opener(_NoRedirect)


def urllib_transport(
    url: str, headers: dict[str, str], body: bytes, timeout: float
) -> tuple[int, dict[str, str], bytes]:
    """POSTs body and returns (status, headers with lower-case names, body)."""
    request = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with _opener.open(request, timeout=timeout) as response:
            return response.status, _lower(response.headers.items()), response.read()
    except urllib.error.HTTPError as exc:
        with exc:
            return exc.code, _lower(exc.headers.items() if exc.headers else []), b""
    except OSError:  # URLError, timeouts and dropped connections
        # Not re-raised, so the original error (which may show the request headers, key
        # included) is not kept anywhere. The caller treats it like a busy model.
        return NO_REPLY, {}, b""


def _lower(items: Iterable[tuple[str, str]]) -> dict[str, str]:
    return {name.lower(): value for name, value in items}


class GeminiClient:
    def __init__(
        self,
        consume: Callable[[], object],
        api_key: str | None = None,
        transport: Transport = urllib_transport,
        sleep: Callable[[float], None] = real_sleep,
    ) -> None:
        """consume is called before every attempt; it raises when the quota is used up."""
        self._consume = consume
        self._api_key = api_key or os.environ["GEMINI_API_KEY"]
        self._transport = transport
        self._sleep = sleep
        self.last_model = MODEL_ID  # the model that gave the latest reply

    def generate_json(self, system: str, user: str, response_schema: type[T]) -> T:
        body = json.dumps(
            {
                "systemInstruction": {"parts": [{"text": system}]},
                "contents": [{"role": "user", "parts": [{"text": user}]}],
                "generationConfig": {
                    "responseMimeType": "application/json",
                    "responseJsonSchema": response_schema.model_json_schema(),
                },
            }
        ).encode()
        headers = {"Content-Type": "application/json", "x-goog-api-key": self._api_key}

        try:
            return self._ask(MODEL_ID, headers, body, response_schema, retry=True)
        except LLMBusyError:
            # The primary stayed busy after its retries: one try on the fallback, no waiting
            # first and no retry. Its own busy answer (a 429 included) ends as the normal
            # busy message.
            return self._ask(
                FALLBACK_MODEL_ID, headers, body, response_schema, retry=False
            )

    def _ask(
        self,
        model: str,
        headers: dict[str, str],
        body: bytes,
        response_schema: type[T],
        retry: bool,
    ) -> T:
        url = API_URL.format(model=model)
        no_replies = 0
        for attempt in range(len(BACKOFF_SECONDS) + 1 if retry else 1):
            self._consume()  # every attempt, on either model, counts against the daily quota
            status, reply_headers, reply = self._transport(
                url, headers, body, TIMEOUT_SECONDS
            )
            if status == 200:
                self.last_model = model
                return _parse(reply, response_schema)
            if status == NO_REPLY:
                # An overloaded model can hold a request past the timeout: that is "busy",
                # not a permanent failure. Each try can take the whole timeout, so retry once.
                no_replies += 1
                if no_replies >= MAX_NO_REPLY:
                    break
            elif status not in RETRY_STATUSES:
                raise LLMError(f"Gemini returned HTTP {status}.")
            if not retry or attempt == len(BACKOFF_SECONDS):
                break
            wait = _retry_after(reply_headers) or BACKOFF_SECONDS[attempt]
            if wait > MAX_WAIT_SECONDS:
                break
            self._sleep(wait)
        raise LLMBusyError()


def _retry_after(headers: dict[str, str]) -> float | None:
    """Retry-After in seconds; the HTTP-date form and bad values are ignored."""
    value = headers.get("retry-after", "").strip()
    return float(value) if value.isdigit() else None


def _parse(reply: bytes, response_schema: type[T]) -> T:
    try:
        parts = json.loads(reply)["candidates"][0]["content"]["parts"]
        text = "".join(part["text"] for part in parts if not part.get("thought"))
    except (ValueError, LookupError, TypeError):
        raise LLMResponseError("Gemini's reply had no text.") from None
    try:
        return response_schema.model_validate_json(text)
    except ValidationError as exc:
        if any(error["type"] == "json_invalid" for error in exc.errors()):
            raise LLMResponseError("Gemini's reply was not valid JSON.") from None
        raise LLMResponseError(
            f"Gemini's reply did not match {response_schema.__name__}"
            f" ({exc.error_count()} errors)."
        ) from None
