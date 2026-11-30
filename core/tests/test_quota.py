import json
import uuid
from datetime import UTC, date, datetime

import psycopg
import pytest

from core.quota import QuotaExceededError, consume_llm_call, next_reset, pacific_day


def utc(year: int, month: int, day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(year, month, day, hour, minute, tzinfo=UTC)


@pytest.mark.parametrize(
    ("moment", "day"),
    [
        # Winter (PST, UTC-8): the Pacific day starts at 08:00 UTC.
        (utc(2026, 11, 30, 7, 59), date(2026, 11, 29)),
        (utc(2026, 11, 30, 8, 0), date(2026, 11, 30)),
        # Summer (PDT, UTC-7): it starts at 07:00 UTC.
        (utc(2026, 7, 1, 6, 59), date(2026, 6, 30)),
        (utc(2026, 7, 1, 7, 0), date(2026, 7, 1)),
        # 8 Mar 2026, clocks go forward: that day starts at 08:00 UTC, the next at 07:00.
        (utc(2026, 3, 8, 7, 59), date(2026, 3, 7)),
        (utc(2026, 3, 8, 8, 0), date(2026, 3, 8)),
        (utc(2026, 3, 9, 6, 59), date(2026, 3, 8)),
        (utc(2026, 3, 9, 7, 0), date(2026, 3, 9)),
        # 1 Nov 2026, clocks go back: that day starts at 07:00 UTC, the next at 08:00.
        (utc(2026, 11, 1, 6, 59), date(2026, 10, 31)),
        (utc(2026, 11, 1, 7, 0), date(2026, 11, 1)),
        (utc(2026, 11, 2, 7, 59), date(2026, 11, 1)),
        (utc(2026, 11, 2, 8, 0), date(2026, 11, 2)),
    ],
)
def test_pacific_day(moment: datetime, day: date) -> None:
    assert pacific_day(moment) == day


@pytest.mark.parametrize(
    ("moment", "reset"),
    [
        (utc(2026, 11, 30, 12, 0), utc(2026, 12, 1, 8, 0)),
        (utc(2026, 11, 30, 7, 59), utc(2026, 11, 30, 8, 0)),
        (utc(2026, 7, 1, 12, 0), utc(2026, 7, 2, 7, 0)),
        # On the short day (23 hours) and the long day (25 hours).
        (utc(2026, 3, 8, 12, 0), utc(2026, 3, 9, 7, 0)),
        (utc(2026, 11, 1, 12, 0), utc(2026, 11, 2, 8, 0)),
        # The night before each change, the reset is still the old offset's midnight.
        (utc(2026, 3, 8, 7, 0), utc(2026, 3, 8, 8, 0)),
        (utc(2026, 11, 1, 6, 0), utc(2026, 11, 1, 7, 0)),
    ],
)
def test_next_reset_is_the_next_pacific_midnight_in_utc(
    moment: datetime, reset: datetime
) -> None:
    result = next_reset(moment)
    assert result == reset
    assert result.utcoffset() is not None and result.utcoffset() == reset.utcoffset()


def as_user(database_url: str) -> psycopg.Connection:
    conn = psycopg.connect(database_url, autocommit=True)
    user_id = uuid.uuid4()
    conn.execute("insert into auth.users (id) values (%s)", (user_id,))
    conn.execute("set role authenticated")
    conn.execute(
        "select set_config('request.jwt.claims', %s, false)",
        (json.dumps({"sub": str(user_id), "role": "authenticated"}),),
    )
    return conn


def set_calls(database_url: str, calls: int) -> None:
    with psycopg.connect(database_url, autocommit=True) as conn:
        conn.execute("delete from app.usage")
        conn.execute(
            "insert into app.usage (scope, day, calls)"
            " values ('global', (now() at time zone 'America/Los_Angeles')::date, %s)",
            (calls,),
        )


def test_consume_returns_the_new_count(database_url: str) -> None:
    set_calls(database_url, 10)
    with as_user(database_url) as conn:
        assert consume_llm_call(conn) == 11


def test_consume_at_the_cap_raises_with_the_reset_time(database_url: str) -> None:
    set_calls(database_url, 400)
    with as_user(database_url) as conn, pytest.raises(QuotaExceededError) as caught:
        consume_llm_call(conn)

    assert caught.value.reset_at == next_reset(datetime.now(UTC))
