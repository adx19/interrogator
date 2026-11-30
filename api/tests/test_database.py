import uuid

import pytest

from api.database import user_db, user_session


@pytest.mark.parametrize("dependency", [user_db, user_session])
def test_connections_never_prepare_statements(
    dependency: object, database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Supabase's transaction pooler (the API's DATABASE_URL on Render) can't keep
    prepared statements between transactions, so psycopg must never make them."""
    monkeypatch.setenv("DATABASE_URL", database_url)
    claims = {"sub": str(uuid.uuid4()), "role": "authenticated"}

    opened = dependency(claims)  # type: ignore[operator]
    value = next(opened)
    conn = getattr(value, "conn", value)

    assert conn.prepare_threshold is None
    opened.close()
