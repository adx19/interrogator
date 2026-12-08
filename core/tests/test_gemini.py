import json
import logging
import urllib.error
from datetime import UTC, datetime
from email.message import Message
from typing import Any

import pytest
from conftest import live
from pydantic import BaseModel

from core.llm import BUSY_MESSAGE, LLMBusyError, LLMError, LLMResponseError, gemini
from core.llm.gemini import (
    BACKOFF_SECONDS,
    FALLBACK_MODEL_ID,
    MAX_NO_REPLY,
    MODEL_ID,
    TIMEOUT_SECONDS,
    GeminiClient,
)
from core.quota import QuotaExceededError

KEY = "test-key-" + "7f3a9c" * 4


class Verdict(BaseModel):
    score: int
    reason: str


def reply(payload: Any, status: int = 200) -> tuple[int, dict[str, str], bytes]:
    text = payload if isinstance(payload, str) else json.dumps(payload)
    body = {"candidates": [{"content": {"parts": [{"text": text}]}}]}
    return status, {}, json.dumps(body).encode()


def error(
    status: int, headers: dict[str, str] | None = None
) -> tuple[int, dict[str, str], bytes]:
    body = {
        "error": {
            "code": status,
            "message": "slow down",
            "status": "RESOURCE_EXHAUSTED",
        }
    }
    return status, headers or {}, json.dumps(body).encode()


class FakeTransport:
    def __init__(self, *responses: tuple[int, dict[str, str], bytes]) -> None:
        self.responses = list(responses)
        self.requests: list[dict[str, Any]] = []

    def __call__(
        self, url: str, headers: dict[str, str], body: bytes, timeout: float
    ) -> tuple[int, dict[str, str], bytes]:
        self.requests.append(
            {
                "url": url,
                "headers": headers,
                "body": json.loads(body),
                "timeout": timeout,
            }
        )
        return self.responses.pop(0)


class Clock:
    def __init__(self) -> None:
        self.sleeps: list[float] = []

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)


def client(
    transport: FakeTransport,
    clock: Clock | None = None,
    consumed: list[int] | None = None,
) -> GeminiClient:
    counter = consumed if consumed is not None else []
    return GeminiClient(
        consume=lambda: counter.append(1),
        api_key=KEY,
        transport=transport,
        sleep=(clock or Clock()).sleep,
    )


def test_returns_validated_data_and_sends_the_request_gemini_expects() -> None:
    transport = FakeTransport(reply({"score": 3, "reason": "names the lock"}))

    result = client(transport).generate_json("system rules", "the answer", Verdict)

    assert result == Verdict(score=3, reason="names the lock")
    [request] = transport.requests
    assert request["url"] == (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"{MODEL_ID}:generateContent"
    )
    assert request["headers"]["x-goog-api-key"] == KEY
    assert request["timeout"] == TIMEOUT_SECONDS == 30
    assert request["body"] == {
        "systemInstruction": {"parts": [{"text": "system rules"}]},
        "contents": [{"role": "user", "parts": [{"text": "the answer"}]}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "responseJsonSchema": Verdict.model_json_schema(),
        },
    }


def test_thought_parts_are_left_out() -> None:
    body = {
        "candidates": [
            {
                "content": {
                    "parts": [
                        {"text": "thinking about it", "thought": True},
                        {"text": '{"score": 1, "reason": "vague"}'},
                    ]
                }
            }
        ]
    }
    transport = FakeTransport((200, {}, json.dumps(body).encode()))

    assert client(transport).generate_json("s", "u", Verdict).score == 1


def test_invalid_json_raises_a_clear_error() -> None:
    transport = FakeTransport(reply("{score: 3"))

    with pytest.raises(LLMResponseError, match="not valid JSON"):
        client(transport).generate_json("s", "u", Verdict)


def test_schema_mismatch_raises_a_clear_error() -> None:
    transport = FakeTransport(reply({"score": "high"}))

    with pytest.raises(LLMResponseError, match="did not match Verdict"):
        client(transport).generate_json("s", "u", Verdict)


def test_reply_without_text_raises_a_clear_error() -> None:
    body = {"candidates": [{"finishReason": "SAFETY"}]}
    transport = FakeTransport((200, {}, json.dumps(body).encode()))

    with pytest.raises(LLMResponseError, match="no text"):
        client(transport).generate_json("s", "u", Verdict)


def test_other_http_errors_are_not_retried() -> None:
    transport = FakeTransport(error(400), reply({"score": 1, "reason": "r"}))

    with pytest.raises(LLMError, match="HTTP 400") as caught:
        client(transport).generate_json("s", "u", Verdict)

    assert not isinstance(caught.value, LLMBusyError)
    assert len(transport.requests) == 1


@pytest.mark.parametrize("status", [429, 503])
def test_busy_then_success_is_retried_with_backoff(status: int) -> None:
    transport = FakeTransport(error(status), reply({"score": 2, "reason": "ok"}))
    clock = Clock()
    consumed: list[int] = []

    result = client(transport, clock, consumed).generate_json("s", "u", Verdict)

    assert result.score == 2
    assert clock.sleeps == [gemini.BACKOFF_SECONDS[0]]
    assert len(consumed) == 2  # one quota call before every attempt


def test_busy_three_times_raises_busy_error() -> None:
    transport = FakeTransport(error(429), error(503), error(429), error(503))
    clock = Clock()
    consumed: list[int] = []

    with pytest.raises(LLMBusyError) as caught:
        client(transport, clock, consumed).generate_json("s", "u", Verdict)

    assert str(caught.value) == BUSY_MESSAGE
    assert BUSY_MESSAGE == "The interviewer is busy. Try again in a minute."
    assert clock.sleeps == list(gemini.BACKOFF_SECONDS)
    assert len(transport.requests) == 4  # three on the primary, one on the fallback
    assert len(consumed) == 4


def test_retry_after_is_respected() -> None:
    transport = FakeTransport(
        error(429, {"retry-after": "7"}), reply({"score": 4, "reason": "r"})
    )
    clock = Clock()

    client(transport, clock).generate_json("s", "u", Verdict)

    assert clock.sleeps == [7.0]


def test_retry_after_longer_than_the_wait_limit_gives_busy_at_once() -> None:
    transport = FakeTransport(error(503, {"retry-after": "120"}), error(503))
    clock = Clock()

    with pytest.raises(LLMBusyError):
        client(transport, clock).generate_json("s", "u", Verdict)

    assert clock.sleeps == []
    assert len(transport.requests) == 2  # the primary once, then the fallback once


def test_quota_refusal_stops_before_calling_gemini() -> None:
    transport = FakeTransport()
    reset = datetime(2026, 12, 1, 8, tzinfo=UTC)

    def refuse() -> None:
        raise QuotaExceededError(reset)

    llm = GeminiClient(consume=refuse, api_key=KEY, transport=transport)
    with pytest.raises(QuotaExceededError) as caught:
        llm.generate_json("s", "u", Verdict)

    assert caught.value.reset_at == reset
    assert transport.requests == []


def test_key_is_read_from_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", KEY)
    transport = FakeTransport(reply({"score": 1, "reason": "r"}))

    GeminiClient(consume=lambda: None, transport=transport).generate_json(
        "s", "u", Verdict
    )

    assert transport.requests[0]["headers"]["x-goog-api-key"] == KEY


def all_text(exc: BaseException) -> str:
    """Everything an exception could show: its text, repr, notes and chained causes."""
    parts: list[str] = []
    current: BaseException | None = exc
    while current is not None:
        parts += [str(current), repr(current), *getattr(current, "__notes__", [])]
        current = current.__cause__ or current.__context__
    return "\n".join(parts)


def test_key_never_appears_in_errors_logs_or_repr(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    failures = [
        FakeTransport(error(429), error(429), error(429), error(429)),
        FakeTransport(error(401)),
        FakeTransport(reply("not json")),
        FakeTransport(reply({"score": "x"})),
    ]
    texts: list[str] = []
    for transport in failures:
        with pytest.raises(LLMError) as caught:
            client(transport).generate_json("s", "u", Verdict)
        texts.append(all_text(caught.value))

    def broken_urlopen(*args: Any, **kwargs: Any) -> Any:
        raise urllib.error.URLError(f"failed with {args[0].headers}")

    monkeypatch.setattr(gemini._opener, "open", broken_urlopen)
    with pytest.raises(LLMError) as caught:
        GeminiClient(consume=lambda: None, api_key=KEY).generate_json("s", "u", Verdict)
    texts.append(all_text(caught.value))
    texts.append(repr(GeminiClient(consume=lambda: None, api_key=KEY)))
    texts.append(caplog.text)

    for text in texts:
        assert KEY not in text


def test_urllib_transport_returns_error_statuses(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def busy_urlopen(*args: Any, **kwargs: Any) -> Any:
        headers = Message()
        headers["Retry-After"] = "3"
        raise urllib.error.HTTPError(
            "https://example.invalid", 429, "Too Many Requests", headers, None
        )

    monkeypatch.setattr(gemini._opener, "open", busy_urlopen)
    status, headers, _ = gemini.urllib_transport(
        "https://example.invalid", {}, b"{}", 30
    )

    assert status == 429
    assert headers["retry-after"] == "3"


def unreachable() -> tuple[int, dict[str, str], bytes]:
    """What urllib_transport returns for a timeout or a dropped connection."""
    return gemini.NO_REPLY, {}, b""


@pytest.mark.parametrize("failure", [TimeoutError, ConnectionResetError])
def test_a_timeout_or_dropped_connection_is_not_an_http_status(
    monkeypatch: pytest.MonkeyPatch, failure: type[OSError]
) -> None:
    def hangs(*args: Any, **kwargs: Any) -> Any:
        raise failure("read timed out")

    monkeypatch.setattr(gemini._opener, "open", hangs)

    status, headers, body = gemini.urllib_transport(
        "https://example.invalid", {}, b"{}", 30
    )

    assert (status, headers, body) == (gemini.NO_REPLY, {}, b"")


def test_a_timeout_then_success_is_retried() -> None:
    transport = FakeTransport(unreachable(), reply({"score": 3, "reason": "ok"}))
    clock = Clock()
    consumed: list[int] = []

    result = client(transport, clock, consumed).generate_json("s", "u", Verdict)

    assert result.score == 3
    assert clock.sleeps == [gemini.BACKOFF_SECONDS[0]]
    assert len(consumed) == 2


def test_two_timeouts_in_a_row_say_busy_not_could_not_continue() -> None:
    # A model under heavy load can hold a request past the timeout. That is "busy, try
    # again", the same as a 503; only one retry, so the person waits about a minute at most.
    transport = FakeTransport(unreachable(), unreachable(), unreachable())

    with pytest.raises(LLMBusyError) as caught:
        client(transport).generate_json("s", "u", Verdict)

    assert str(caught.value) == BUSY_MESSAGE
    assert len(transport.requests) == 3  # two on the primary, one on the fallback


def models_asked(transport: FakeTransport) -> list[str]:
    return [r["url"].split("/models/")[1].split(":")[0] for r in transport.requests]


def test_each_attempt_waits_at_most_20_seconds_so_the_worst_case_is_about_a_minute() -> (
    None
):
    assert TIMEOUT_SECONDS == 20
    # Worst case: every primary try and the one fallback try time out, with one backoff.
    worst = (MAX_NO_REPLY + 1) * TIMEOUT_SECONDS + BACKOFF_SECONDS[0]
    assert worst <= 62


def test_the_primary_is_gemini_3_1_flash_lite_and_the_fallback_gemini_3_5_flash() -> (
    None
):
    assert MODEL_ID == "gemini-3.1-flash-lite"
    assert FALLBACK_MODEL_ID == "gemini-3.5-flash"


def test_a_good_primary_reply_never_touches_the_fallback() -> None:
    transport = FakeTransport(reply({"score": 2, "reason": "ok"}))
    gemini_client = client(transport)

    gemini_client.generate_json("s", "u", Verdict)

    assert models_asked(transport) == [MODEL_ID]
    assert gemini_client.last_model == MODEL_ID


def test_a_busy_primary_falls_back_once_and_the_fallback_reply_is_used() -> None:
    transport = FakeTransport(
        error(503), error(503), error(503), reply({"score": 4, "reason": "fb"})
    )
    clock = Clock()
    consumed: list[int] = []
    gemini_client = client(transport, clock, consumed)

    result = gemini_client.generate_json("s", "u", Verdict)

    assert result.reason == "fb"
    assert models_asked(transport) == [MODEL_ID] * 3 + [FALLBACK_MODEL_ID]
    assert clock.sleeps == list(gemini.BACKOFF_SECONDS)  # no wait before the fallback
    assert len(consumed) == 4  # every attempt counts against the daily quota
    assert gemini_client.last_model == FALLBACK_MODEL_ID


def test_timeouts_on_the_primary_also_fall_back() -> None:
    transport = FakeTransport(
        unreachable(), unreachable(), reply({"score": 1, "reason": "fb"})
    )
    gemini_client = client(transport)

    gemini_client.generate_json("s", "u", Verdict)

    assert models_asked(transport) == [MODEL_ID, MODEL_ID, FALLBACK_MODEL_ID]
    assert gemini_client.last_model == FALLBACK_MODEL_ID


def test_the_fallback_gets_one_try_and_a_429_there_is_the_normal_busy_message() -> None:
    transport = FakeTransport(error(503), error(503), error(503), error(429))
    clock = Clock()

    with pytest.raises(LLMBusyError) as caught:
        client(transport, clock).generate_json("s", "u", Verdict)

    assert str(caught.value) == BUSY_MESSAGE
    assert models_asked(transport) == [MODEL_ID] * 3 + [FALLBACK_MODEL_ID]
    assert clock.sleeps == list(gemini.BACKOFF_SECONDS)  # nothing after the fallback


def test_the_fallback_is_sent_the_same_request_with_the_same_key() -> None:
    transport = FakeTransport(
        error(503), error(503), error(503), reply({"score": 4, "reason": "fb"})
    )

    client(transport).generate_json("s", "u", Verdict)

    first, last = transport.requests[0], transport.requests[-1]
    assert last["body"] == first["body"]
    assert last["headers"] == first["headers"]
    assert last["timeout"] == TIMEOUT_SECONDS


def test_a_failed_primary_that_is_not_busy_does_not_fall_back() -> None:
    transport = FakeTransport(error(400), reply({"score": 1, "reason": "x"}))

    with pytest.raises(LLMError, match="HTTP 400"):
        client(transport).generate_json("s", "u", Verdict)

    assert models_asked(transport) == [MODEL_ID]


def test_an_exhausted_daily_quota_stops_before_the_fallback_is_called() -> None:
    transport = FakeTransport(
        error(503), error(503), error(503), reply({"score": 4, "reason": "fb"})
    )
    calls: list[int] = []

    def consume() -> None:
        calls.append(1)
        if len(calls) == 4:
            raise QuotaExceededError(datetime(2026, 12, 9, 8, 0, tzinfo=UTC))

    gemini_client = GeminiClient(
        consume=consume, api_key=KEY, transport=transport, sleep=Clock().sleep
    )

    with pytest.raises(QuotaExceededError):
        gemini_client.generate_json("s", "u", Verdict)

    assert models_asked(transport) == [MODEL_ID] * 3


def test_last_model_follows_the_latest_call() -> None:
    transport = FakeTransport(
        error(503),
        error(503),
        error(503),
        reply({"score": 4, "reason": "fb"}),
        reply({"score": 1, "reason": "again"}),
    )
    gemini_client = client(transport)

    gemini_client.generate_json("s", "u", Verdict)
    assert gemini_client.last_model == FALLBACK_MODEL_ID
    gemini_client.generate_json("s", "u", Verdict)

    assert gemini_client.last_model == MODEL_ID


@live
def test_live_gemini_smoke() -> None:
    """One real call, local only: CI has no key."""
    llm = GeminiClient(consume=lambda: None)
    result = llm.generate_json(
        "Reply with a score from 0 to 4 and a one-sentence reason.",
        "Rate this answer: 'A dict lookup is O(1) on average.'",
        Verdict,
    )
    assert 0 <= result.score <= 4
    assert result.reason
