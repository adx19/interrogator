import logging
import time
import uuid
from collections.abc import Callable, Iterator
from typing import Any

import pytest
from conftest import OTHER_KEY, add_user, make_token
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from api.auth import require_user
from api.main import app

UNAUTHORIZED = {"code": "unauthorized", "message": "Missing or invalid access token."}


def test_health_needs_no_token(client: TestClient) -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_me_without_token_is_401(client: TestClient) -> None:
    response = client.get("/me")

    assert response.status_code == 401
    assert response.json() == UNAUTHORIZED


@pytest.mark.parametrize(
    "token",
    [
        pytest.param(
            make_token(
                uuid.uuid4(), exp=int(time.time()) - 60, iat=int(time.time()) - 3600
            ),
            id="expired",
        ),
        pytest.param(make_token(uuid.uuid4(), aud="anon"), id="wrong-audience"),
        pytest.param(
            make_token(uuid.uuid4(), iss="https://other.supabase.co/auth/v1"),
            id="wrong-issuer",
        ),
        pytest.param(make_token(uuid.uuid4(), key=OTHER_KEY), id="bad-signature"),
        pytest.param("not-a-jwt", id="garbage"),
    ],
)
def test_me_with_invalid_token_is_401(client: TestClient, token: str) -> None:
    response = client.get("/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 401
    assert response.json() == UNAUTHORIZED
    assert token not in response.text
    assert "Traceback" not in response.text


def test_me_with_valid_token_returns_the_user(
    client: TestClient, database_url: str
) -> None:
    user_id = add_user(database_url, "Ada")
    token = make_token(user_id)

    response = client.get("/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    body = response.json()
    assert (body["user_id"], body["display_name"]) == (str(user_id), "Ada")


def test_me_never_returns_another_users_profile(
    client: TestClient, database_url: str
) -> None:
    add_user(database_url, "Someone else")
    user_id = add_user(database_url)
    token = make_token(user_id)

    response = client.get("/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    body = response.json()
    assert (body["user_id"], body["display_name"]) == (str(user_id), None)


def test_server_error_hides_details_and_token(
    client: TestClient,
    database_url: str,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    token = make_token(add_user(database_url))
    monkeypatch.setenv("DATABASE_URL", "postgresql://nobody:secret@127.0.0.1:1/none")

    started = time.monotonic()
    with caplog.at_level(logging.DEBUG):
        response = client.get("/me", headers={"Authorization": f"Bearer {token}"})

    assert time.monotonic() - started < 10, (
        "an unreachable database must not hang requests"
    )
    assert response.status_code == 500
    assert response.json() == {
        "code": "internal_error",
        "message": "Something went wrong. Try again later.",
    }
    for text in (response.text, caplog.text):
        assert token not in text
        assert "secret" not in text
    assert "Traceback" not in response.text


def _calls(dependant: Dependant) -> Iterator[Callable[..., Any] | None]:
    for dependency in dependant.dependencies:
        yield dependency.call
        yield from _calls(dependency)


def all_routes(routes: list[Any]) -> Iterator[APIRoute]:
    """Every APIRoute, also those inside included routers (FastAPI wraps each included
    router in one entry that holds the original router)."""
    for route in routes:
        if isinstance(route, APIRoute):
            yield route
        elif (inner := getattr(route, "original_router", None)) is not None:
            yield from all_routes(inner.routes)


# The only routes that need no token: the health check and the shared report, which is
# reached by an unguessable link and is rate limited (api/shares.py).
PUBLIC_ROUTES = {"/health", "/shared/{token}"}


def test_every_route_except_the_public_ones_requires_auth() -> None:
    routes = list(all_routes(app.routes))
    unguarded = [
        route.path
        for route in routes
        if route.path not in PUBLIC_ROUTES
        and require_user not in _calls(route.dependant)
    ]

    assert {route.path for route in routes} >= {"/health", "/me", "/shared/{token}"}
    assert unguarded == []
