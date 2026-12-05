import psycopg
import pytest
from conftest import act_as, one, seed_user


def test_a_new_profile_has_system_theme_and_no_defaults(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        user = seed_user(conn)
        row = conn.execute(
            "select theme, default_role, default_level from app.profiles where id = %s",
            (user["user_id"],),
        ).fetchone()
        assert row == ("system", None, None)


def test_a_user_can_change_their_own_preferences(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        user = seed_user(conn)
        act_as(conn, user["user_id"])
        conn.execute(
            "update app.profiles set theme = 'dark', default_role = 'devops',"
            " default_level = 'senior' where id = %s",
            (user["user_id"],),
        )
        row = conn.execute(
            "select theme, default_role, default_level from app.profiles"
        ).fetchone()
        assert row == ("dark", "devops", "senior")


def test_a_user_cannot_change_another_users_preferences(db_url: str) -> None:
    with psycopg.connect(db_url) as conn:
        a = seed_user(conn)
        b = seed_user(conn)
        act_as(conn, a["user_id"])
        conn.execute(
            "update app.profiles set theme = 'light' where id = %s", (b["user_id"],)
        )
        conn.execute("reset role")
        assert (
            one(conn, "select theme from app.profiles where id = %s", (b["user_id"],))
            == "system"
        )


@pytest.mark.parametrize(
    "assignment",
    [
        "theme = 'purple'",
        "default_role = 'manager'",
        "default_level = 'god'",
        "theme = null",
    ],
)
def test_invalid_values_are_refused(db_url: str, assignment: str) -> None:
    with psycopg.connect(db_url) as conn:
        user = seed_user(conn)
        with pytest.raises(
            (psycopg.errors.CheckViolation, psycopg.errors.NotNullViolation)
        ):
            conn.execute(
                f"update app.profiles set {assignment} where id = %s",
                (user["user_id"],),
            )
