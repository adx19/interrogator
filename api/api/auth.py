"""Verifies Supabase access tokens against the project's published signing keys."""

import os
from functools import lru_cache
from typing import Annotated, Any

import jwt
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from api.errors import ApiError

# Asymmetric keys only: tokens signed with the legacy shared secret (HS256) are rejected.
ALGORITHMS = ["ES256", "RS256"]
# At most one forced JWKS refetch per 30 seconds, however many unknown key ids arrive.
JWKS_COOLDOWN_SECONDS = 30

bearer = HTTPBearer(auto_error=False)


def issuer() -> str:
    return os.environ["SUPABASE_URL"].rstrip("/") + "/auth/v1"


@lru_cache
def get_jwks_client() -> jwt.PyJWKClient:
    # Keys stay in memory for 5 minutes (Supabase asks apps not to cache them longer
    # than 10); a token with an unknown key id triggers one refetch.
    return jwt.PyJWKClient(
        f"{issuer()}/.well-known/jwks.json",
        lifespan=300,
        timeout=5,
        cooldown_duration=JWKS_COOLDOWN_SECONDS,
    )


def unauthorized() -> ApiError:
    return ApiError(
        401,
        "unauthorized",
        "Missing or invalid access token.",
        {"WWW-Authenticate": "Bearer"},
    )


def require_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    jwks: Annotated[jwt.PyJWKClient, Depends(get_jwks_client)],
) -> dict[str, Any]:
    """Returns the verified token claims; every route except /health depends on this."""
    if credentials is None:
        raise unauthorized()
    token = credentials.credentials
    try:
        signing_key = jwks.get_signing_key_from_jwt(token)
        claims: dict[str, Any] = jwt.decode(
            token,
            signing_key.key,
            algorithms=ALGORITHMS,
            audience="authenticated",
            issuer=issuer(),
            options={"require": ["exp", "iat", "sub", "aud", "iss"]},
        )
    except jwt.PyJWKClientConnectionError:
        raise ApiError(
            503,
            "auth_unavailable",
            "Sign-in can't be checked right now. Try again later.",
        ) from None
    except jwt.PyJWTError:
        raise unauthorized() from None
    return claims
