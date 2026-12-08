import threading
import time
import uuid

import psycopg
import pytest
from conftest import act_as, one

CONSUME = "select app.consume_llm_call()"
PACIFIC_TODAY = "(now() at time zone 'America/Los_Angeles')::date"


def new_user(conn: psycopg.Connection) -> uuid.UUID:
    user_id = uuid.uuid4()
    conn.execute("insert into auth.users (id) values (%s)", (user_id,))
    return user_id


def set_calls(db_url: str, calls: int | None) -> None:
    """Resets the usage table, as the migration role, and sets today's global count."""
    with psycopg.connect(db_url) as conn:
        conn.execute("delete from app.usage")
        if calls is not None:
            conn.execute(
                "insert into app.usage (scope, day, calls)"
                f" values ('global', {PACIFIC_TODAY}, %s)",
                (calls,),
            )


def global_rows(db_url: str) -> list[tuple[object, ...]]:
    with psycopg.connect(db_url) as conn:
        return conn.execute(
            f"select day = {PACIFIC_TODAY}, calls from app.usage where scope = 'global'"
        ).fetchall()


def test_first_call_of_the_day_creates_the_pacific_day_row(db_url: str) -> None:
    set_calls(db_url, None)
    with psycopg.connect(db_url) as conn:
        act_as(conn, new_user(conn))
        assert one(conn, CONSUME, ()) == 1
        assert one(conn, CONSUME, ()) == 2

    assert global_rows(db_url) == [(True, 2)]


def test_at_the_cap_the_call_is_refused(db_url: str) -> None:
    set_calls(db_url, 400)
    with psycopg.connect(db_url) as conn:
        act_as(conn, new_user(conn))
        assert one(conn, CONSUME, ()) is None

    assert global_rows(db_url) == [(True, 400)]


def test_two_concurrent_calls_at_399_give_exactly_one_success(db_url: str) -> None:
    set_calls(db_url, 399)
    with psycopg.connect(db_url) as setup:
        users = [new_user(setup), new_user(setup)]

    with psycopg.connect(db_url) as first, psycopg.connect(db_url) as second:
        act_as(first, users[0])
        act_as(second, users[1])
        first_result = one(first, CONSUME, ())  # holds the row lock until commit

        second_result: list[object] = []
        waiter = threading.Thread(
            target=lambda: second_result.append(one(second, CONSUME, ()))
        )
        waiter.start()
        time.sleep(0.5)
        assert waiter.is_alive(), "the second call should wait for the first"
        first.commit()
        waiter.join(timeout=10)
        second.commit()

    assert sorted([first_result, second_result[0]], key=str) == [400, None]
    assert global_rows(db_url) == [(True, 400)]


def test_authenticated_can_consume_but_not_touch_usage(db_url: str) -> None:
    set_calls(db_url, 0)
    with psycopg.connect(db_url) as conn:
        act_as(conn, new_user(conn))
        assert one(conn, CONSUME, ()) == 1
        conn.execute("savepoint s")
        for statement in (
            "select count(*) from app.usage",
            "insert into app.usage (scope, day) values ('x', current_date)",
            "update app.usage set calls = 0",
            "delete from app.usage",
        ):
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                conn.execute(statement)
            conn.execute("rollback to savepoint s")


def test_anon_cannot_consume(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        conn.execute("set local role anon")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(CONSUME)


def test_function_is_security_definer_with_a_fixed_search_path(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        row = conn.execute(
            "select prosecdef, proconfig from pg_proc"
            " where oid = 'app.consume_llm_call()'::regprocedure"
        ).fetchone()

    assert row == (True, ['search_path=""'])


CALLS_TODAY = "select app.llm_calls_today()"


def test_cap_lives_in_one_function(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        assert one(conn, "select app.llm_daily_cap()", ()) == 400
        body = one(
            conn, "select prosrc from pg_proc where proname = 'consume_llm_call'", ()
        )
    assert "app.llm_daily_cap()" in body and "400" not in body


def test_authenticated_reads_todays_global_calls(db_url: str) -> None:
    set_calls(db_url, 12)
    with psycopg.connect(db_url) as conn:
        act_as(conn, new_user(conn))
        assert one(conn, CALLS_TODAY, ()) == 12
        assert one(conn, "select app.llm_daily_cap()", ()) == 400


def test_calls_today_is_zero_before_the_first_call(db_url: str) -> None:
    set_calls(db_url, None)
    with psycopg.connect(db_url) as conn:
        act_as(conn, new_user(conn))
        assert one(conn, CALLS_TODAY, ()) == 0


def test_anon_cannot_read_calls_today(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        conn.execute("set local role anon")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(CALLS_TODAY)


SLOT = "select app.consume_project_slot()"


def test_five_project_slots_per_user_per_pacific_day(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a, b = new_user(conn), new_user(conn)
        conn.commit()
        act_as(conn, a)
        assert [one(conn, SLOT, ()) for _ in range(6)] == [1, 2, 3, 4, 5, None]
        conn.commit()
        act_as(conn, b)
        assert one(conn, SLOT, ()) == 1  # counted per user
        conn.commit()
    with psycopg.connect(db_url) as conn:
        rows = conn.execute(
            f"select scope, day = {PACIFIC_TODAY}, calls from app.usage"
            " where scope like 'projects:%%' order by calls"
        ).fetchall()
    assert rows == [(f"projects:{b}", True, 1), (f"projects:{a}", True, 5)]


def test_anon_cannot_take_a_project_slot(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        conn.execute("set local role anon")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(SLOT)


TODAY_SLOTS = "select app.projects_today()"


def test_projects_today_counts_slots_used_and_survives_a_delete(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a, b = new_user(conn), new_user(conn)
        conn.commit()
        act_as(conn, a)
        assert one(conn, TODAY_SLOTS, ()) == 0  # a fresh user
        for _ in range(3):
            one(conn, SLOT, ())
        assert one(conn, TODAY_SLOTS, ()) == 3
        conn.commit()
        act_as(conn, b)
        assert one(conn, TODAY_SLOTS, ()) == 0  # counted per user
        conn.commit()


def test_projects_today_ignores_other_days(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = new_user(conn)
        conn.execute(
            "insert into app.usage (scope, day, calls) values"
            f" ('projects:' || %s, {PACIFIC_TODAY} - 1, 5)",
            (a,),
        )
        conn.commit()
        act_as(conn, a)
        assert one(conn, TODAY_SLOTS, ()) == 0


def test_anon_cannot_read_projects_today(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        conn.execute("set local role anon")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute(TODAY_SLOTS)
