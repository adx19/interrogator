import io
import itertools
import json
import uuid
from typing import Any

import jwt
import pytest
from conftest import SIGNING_KEY, FakeJWKClient, add_user, auth, make_token
from fastapi.testclient import TestClient
from test_auth import all_routes

from api import auth as auth_module
from api.main import app

ALLOWED = "https://interrogator.example"


def test_unknown_route_is_404_in_our_shape(client: TestClient) -> None:
    response = client.get("/nothing-here")

    assert response.status_code == 404
    assert response.json() == {"code": "not_found", "message": "Not found."}


def test_wrong_method_is_405_in_our_shape(client: TestClient) -> None:
    response = client.delete("/health")

    assert response.status_code == 405
    assert response.json() == {
        "code": "method_not_allowed",
        "message": "This method is not allowed here.",
    }


def test_invalid_body_is_422_in_our_shape(
    client: TestClient, database_url: str
) -> None:
    user = add_user(database_url)

    responses = [
        client.post("/projects", content=b"{not json", headers=auth(user)),
        client.post("/projects", json={"name": 5}, headers=auth(user)),
        client.get("/projects/not-a-uuid", headers=auth(user)),
    ]

    for response in responses:
        assert response.status_code == 422
        assert response.json() == {
            "code": "invalid_request",
            "message": "The request is not valid.",
        }


def test_body_over_32_kb_is_413(client: TestClient, database_url: str) -> None:
    user = add_user(database_url)
    big = {"name": "x" * (32 * 1024), "source_url": "https://github.com/a/b"}

    response = client.post("/projects", json=big, headers=auth(user))

    assert response.status_code == 413
    assert response.json() == {
        "code": "too_large",
        "message": "The request is too large.",
    }


def test_body_without_a_length_header_is_counted_too(
    client: TestClient, database_url: str
) -> None:
    user = add_user(database_url)

    def chunks() -> Any:
        for _ in range(40):
            yield b"x" * 1024

    response = client.post(
        "/projects",
        content=chunks(),
        headers={**auth(user), "Content-Type": "application/json"},
    )

    assert response.status_code == 413


def test_body_of_32_kb_or_less_is_read(client: TestClient, database_url: str) -> None:
    user = add_user(database_url)
    body = {"name": "x" * (31 * 1024), "source_url": "https://github.com/a/b"}

    response = client.post("/projects", json=body, headers=auth(user))

    assert response.status_code == 422  # too long a name, but the body was read


def test_cors_allows_only_the_listed_origins(client: TestClient) -> None:
    def preflight(origin: str) -> Any:
        return client.options(
            "/projects",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )

    for origin in (ALLOWED, "http://localhost:3000"):
        response = preflight(origin)
        assert response.status_code == 200
        assert response.headers["access-control-allow-origin"] == origin

    for origin in ("https://evil.example", "http://localhost:3001"):
        response = preflight(origin)
        assert "access-control-allow-origin" not in response.headers

    simple = client.get("/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in simple.headers


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("get", "/health"),
        ("get", "/nothing-here"),
        ("get", "/projects"),
        ("delete", "/health"),
    ],
)
def test_every_response_has_the_security_headers(
    client: TestClient, method: str, path: str
) -> None:
    response = getattr(client, method)(path)

    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["cache-control"] == "no-store"


def test_jwks_cooldown_is_set_to_30_seconds(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SUPABASE_URL", "https://test-project.supabase.co")
    auth_module.get_jwks_client.cache_clear()
    try:
        assert auth_module.get_jwks_client().cooldown_duration == 30
    finally:
        auth_module.get_jwks_client.cache_clear()


def test_random_key_ids_refetch_the_jwks_at_most_once_per_30_seconds(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Our real client, with only the network faked: every fetch is counted."""
    jwks = json.dumps(FakeJWKClient().fetch_data()).encode()
    fetches: list[float] = []
    clock = [1000.0]

    class Opener:
        def open(self, request: Any, timeout: float) -> io.BytesIO:
            fetches.append(clock[0])
            return io.BytesIO(jwks)

    monkeypatch.setenv("SUPABASE_URL", "https://test-project.supabase.co")
    monkeypatch.setattr(
        "jwt.jwks_client.urllib.request.build_opener", lambda *_: Opener()
    )
    monkeypatch.setattr("jwt.jwks_client.time.monotonic", lambda: clock[0])
    auth_module.get_jwks_client.cache_clear()
    client = auth_module.get_jwks_client()
    user = uuid.uuid4()
    try:
        for second in range(0, 60, 2):  # a forged token every 2 seconds for a minute
            clock[0] = 1000.0 + second
            forged = jwt.encode(
                {"sub": str(user)},
                SIGNING_KEY,
                algorithm="ES256",
                headers={"kid": uuid.uuid4().hex},
            )
            with pytest.raises(jwt.PyJWKClientError):
                client.get_signing_key_from_jwt(forged)
    finally:
        auth_module.get_jwks_client.cache_clear()

    assert fetches[0] == 1000.0  # the first fetch
    gaps = [b - a for a, b in itertools.pairwise(fetches)]
    assert all(gap >= 30 for gap in gaps), fetches
    assert len(fetches) <= 3


def test_valid_token_still_works_after_forged_ones(
    client: TestClient, database_url: str
) -> None:
    user = add_user(database_url)
    for _ in range(5):
        forged = jwt.encode(
            {"sub": str(user)}, SIGNING_KEY, algorithm="ES256", headers={"kid": "nope"}
        )
        assert (
            client.get(
                "/projects", headers={"Authorization": f"Bearer {forged}"}
            ).status_code
            == 401
        )

    response = client.get(
        "/projects", headers={"Authorization": f"Bearer {make_token(user)}"}
    )
    assert response.status_code == 200


def test_route_guard_covers_the_new_routes() -> None:
    paths = {route.path for route in all_routes(app.routes)}

    assert {
        "/projects",
        "/projects/{project_id}",
        "/sessions",
        "/sessions/{session_id}",
        "/sessions/{session_id}/answers",
        "/sessions/{session_id}/continue",
        "/sessions/{session_id}/abandon",
        "/sessions/{session_id}/report",
        "/usage",
    } <= paths


def test_cors_allows_patch_for_preferences(client: TestClient) -> None:
    response = client.options(
        "/me/preferences",
        headers={
            "Origin": ALLOWED,
            "Access-Control-Request-Method": "PATCH",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )

    assert response.status_code == 200
    assert "PATCH" in response.headers["access-control-allow-methods"]
