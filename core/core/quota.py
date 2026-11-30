"""Daily limits, counted per Pacific day because Gemini's free quota resets at midnight
Pacific. The global LLM cap itself lives in app.consume_llm_call (0008_llm_quota.sql).
"""

from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import psycopg
from psycopg.rows import TupleRow

PACIFIC = ZoneInfo("America/Los_Angeles")


def pacific_day(now: datetime) -> date:
    """The Pacific calendar day that the moment now (timezone-aware) falls on."""
    return now.astimezone(PACIFIC).date()


def next_reset(now: datetime) -> datetime:
    """The next Pacific midnight after now, in UTC."""
    tomorrow = pacific_day(now) + timedelta(days=1)
    return datetime.combine(tomorrow, time(0), tzinfo=PACIFIC).astimezone(UTC)


class QuotaExceededError(Exception):
    """Today's global LLM calls are used up; reset_at is when they come back (UTC)."""

    def __init__(self, reset_at: datetime) -> None:
        super().__init__(f"Daily LLM quota reached; resets at {reset_at.isoformat()}.")
        self.reset_at = reset_at


def consume_llm_call(conn: psycopg.Connection[TupleRow]) -> int:
    """Counts one call on an as-user connection and returns today's count.

    The count holds a lock on the day's row until the transaction ends, so run it in a
    short transaction of its own (or autocommit), never in one that spans the LLM call.
    """
    row = conn.execute("select app.consume_llm_call(), now()").fetchone()
    assert row is not None
    calls, db_now = row
    if calls is None:
        raise QuotaExceededError(next_reset(db_now))
    return int(calls)
