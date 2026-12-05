import logging
import threading
from typing import Any

import psycopg
import pytest

from worker import main as worker_main
from worker.main import serve


class Clock(threading.Event):
    """A stop flag that records how long the loop waited instead of waiting."""

    def __init__(self, stop_after_waits: int) -> None:
        super().__init__()
        self.waits: list[float] = []
        self.stop_after_waits = stop_after_waits

    def wait(self, timeout: float | None = None) -> bool:
        self.waits.append(timeout or 0)
        if len(self.waits) >= self.stop_after_waits:
            self.set()
        return self.is_set()


class FakeConn:
    def __init__(self) -> None:
        self.closed = False

    def close(self) -> None:
        self.closed = True


def lost(
    message: str = "consuming input failed: SSL error: unexpected eof",
) -> Exception:
    return psycopg.OperationalError(message)


def test_a_dropped_connection_is_replaced_and_the_loop_goes_on(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    conns: list[FakeConn] = []

    def connect() -> Any:
        conns.append(FakeConn())
        return conns[-1]

    calls = {"n": 0}

    def run_once(conn: Any, worker_id: str, handlers: Any) -> bool:
        calls["n"] += 1
        if calls["n"] == 1:
            raise lost()
        return calls["n"] < 4  # then one job, then idle

    monkeypatch.setattr(worker_main, "run_once", run_once)
    stop = Clock(stop_after_waits=3)

    with caplog.at_level(logging.WARNING):
        serve(connect, "w", {}, stop)

    assert len(conns) == 2  # one lost, one new
    assert conns[0].closed  # the dead one is closed
    assert calls["n"] >= 4  # the loop carried on with the new connection
    assert "OperationalError" in caplog.text
    assert "SSL error" not in caplog.text  # only the error type is logged


def test_failed_reconnects_wait_longer_each_time_up_to_a_limit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    attempts = {"n": 0}

    def connect() -> Any:
        attempts["n"] += 1
        raise lost("connection refused")

    stop = Clock(stop_after_waits=9)

    serve(connect, "w", {}, stop)

    assert stop.waits == [1, 2, 5, 10, 30, 30, 30, 30, 30]
    assert attempts["n"] == 9


def test_a_working_connection_resets_the_wait(monkeypatch: pytest.MonkeyPatch) -> None:
    state = {"connects": 0}

    def connect() -> Any:
        state["connects"] += 1
        if state["connects"] == 2:  # the 2nd attempt fails, the others work
            raise lost("refused")
        return FakeConn()

    runs = {"n": 0}

    def run_once(conn: Any, worker_id: str, handlers: Any) -> bool:
        runs["n"] += 1
        if runs["n"] in (1, 3):  # the connection drops twice
            raise lost()
        return runs["n"] < 5

    monkeypatch.setattr(worker_main, "run_once", run_once)
    stop = Clock(stop_after_waits=6)

    serve(connect, "w", {}, stop)

    # First drop: wait 1. The reconnect fails: wait 2. It works, runs once fine, drops again
    # and the wait starts again at 1, not at 5.
    assert stop.waits[:3] == [1, 2, 1]


def test_a_stop_request_ends_the_loop_without_another_connection() -> None:
    stop = threading.Event()
    stop.set()
    connects: list[int] = []

    serve(lambda: connects.append(1), "w", {}, stop)  # type: ignore[arg-type,return-value]

    assert connects == []


def test_an_ordinary_bug_still_stops_the_worker(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def run_once(conn: Any, worker_id: str, handlers: Any) -> bool:
        raise ValueError("a bug, not a lost connection")

    monkeypatch.setattr(worker_main, "run_once", run_once)

    with pytest.raises(ValueError):
        serve(FakeConn, "w", {}, threading.Event())  # type: ignore[arg-type]


def test_the_connection_checks_that_it_is_alive() -> None:
    options = worker_main.CONNECT_OPTIONS

    assert options["connect_timeout"] == 5
    assert options["autocommit"] is True
    assert options["keepalives"] == 1
    assert options["keepalives_idle"] <= 60
    assert options["keepalives_count"] >= 1
