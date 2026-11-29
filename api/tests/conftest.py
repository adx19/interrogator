import os
import time
import uuid
from collections.abc import Iterator
from typing import Any

import jwt
import psycopg
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from db.migrate import apply_local_shim, apply_migrations
from fastapi.testclient import TestClient
from jwt.algorithms import ECAlgorithm
from psycopg import sql
from psycopg.conninfo import make_conninfo

from api.auth import get_jwks_client
from api.main import app

SUPABASE_URL = "https://test-project.supabase.co"
ISSUER = f"{SUPABASE_URL}/auth/v1"
KID = "test-key"
SIGNING_KEY = ec.generate_private_key(ec.SECP256R1())
OTHER_KEY = ec.generate_private_key(ec.SECP256R1())


class FakeJWKClient(jwt.PyJWKClient):
    """Serves the test key's JWKS without any network call."""

    def __init__(self) -> None:
        super().__init__(f"{ISSUER}/.well-known/jwks.json")

    def fetch_data(self) -> Any:
        jwk = ECAlgorithm.to_jwk(SIGNING_KEY.public_key(), as_dict=True)
        return {"keys": [{**jwk, "kid": KID, "alg": "ES256", "use": "sig"}]}


def make_token(
    user_id: uuid.UUID,
    *,
    key: ec.EllipticCurvePrivateKey = SIGNING_KEY,
    **overrides: Any,
) -> str:
    now = int(time.time())
    claims = {
        "sub": str(user_id),
        "aud": "authenticated",
        "iss": ISSUER,
        "role": "authenticated",
        "iat": now,
        "exp": now + 3600,
        **overrides,
    }
    return jwt.encode(claims, key, algorithm="ES256", headers={"kid": KID})


@pytest.fixture(scope="session")
def database_url() -> Iterator[str]:
    """A fresh migrated database for the API tests, dropped afterwards."""
    admin_url = os.environ["DATABASE_URL"]
    name = f"test_{uuid.uuid4().hex}"
    with psycopg.connect(admin_url, autocommit=True) as conn:
        conn.execute(sql.SQL("create database {}").format(sql.Identifier(name)))
    url = make_conninfo(admin_url, dbname=name)
    try:
        apply_local_shim(url)
        apply_migrations(url)
        yield url
    finally:
        with psycopg.connect(admin_url, autocommit=True) as conn:
            conn.execute(
                sql.SQL("drop database {} with (force)").format(sql.Identifier(name))
            )


@pytest.fixture
def client(database_url: str, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("SUPABASE_URL", SUPABASE_URL)
    monkeypatch.setenv("DATABASE_URL", database_url)
    app.dependency_overrides[get_jwks_client] = FakeJWKClient
    try:
        yield TestClient(app, raise_server_exceptions=False)
    finally:
        app.dependency_overrides.clear()


def add_user(database_url: str, display_name: str | None = None) -> uuid.UUID:
    """Inserts a user, and a profile if a display name is given, as the migration role."""
    user_id = uuid.uuid4()
    with psycopg.connect(database_url) as conn:
        conn.execute("insert into auth.users (id) values (%s)", (user_id,))
        if display_name is not None:
            conn.execute(
                "insert into app.profiles (id, display_name) values (%s, %s)",
                (user_id, display_name),
            )
    return user_id
