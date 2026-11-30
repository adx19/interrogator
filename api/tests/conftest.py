import os
import re
import time
import uuid
from collections.abc import Iterator
from typing import Any

import jwt
import psycopg
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from db.testing import migrated_database
from fastapi.testclient import TestClient
from jwt.algorithms import ECAlgorithm

# Read when the app is created, so it must be set before the import below.
os.environ["FRONTEND_ORIGINS"] = "https://interrogator.example, http://localhost:3000"

from core.judge import DIMENSIONS, DimensionScore, JudgeReply
from core.questions import GeneratedQuestion
from core.topics import TOPICS

from api.auth import get_jwks_client
from api.main import app
from api.sessions import get_llm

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
    with migrated_database() as url:
        yield url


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


def auth(user_id: uuid.UUID) -> dict[str, str]:
    return {"Authorization": f"Bearer {make_token(user_id)}"}


BACKEND = [t.id for t in TOPICS["backend"]]
ZERO = "[" + ",".join(["0"] * 384) + "]"


def add_ready_project(
    database_url: str, owner: uuid.UUID, expected_fix: str | None = None
) -> uuid.UUID:
    """A ready project with one chunk and topic match per backend topic (and a junior
    bug-fix task when expected_fix is given), as the migration role."""
    with psycopg.connect(database_url) as conn:
        row = conn.execute(
            "insert into app.projects (owner_id, name, source_type, status)"
            " values (%s, 'demo', 'zip', 'ready') returning id",
            (owner,),
        ).fetchone()
        assert row is not None
        project = uuid.UUID(str(row[0]))
        for rank, topic in enumerate(BACKEND):
            chunk = conn.execute(
                "insert into app.chunks (project_id, owner_id, file_path, symbol, kind,"
                " start_line, end_line, language, content, embedding) values (%s, %s,"
                " %s, 'main', 'function', 1, 5, 'python', 'def main(): pass', %s)"
                " returning id",
                (project, owner, f"app/{topic}.py", ZERO),
            ).fetchone()
            assert chunk is not None
            conn.execute(
                "insert into app.topic_matches (project_id, owner_id, topic_id,"
                " chunk_id, rank, score) values (%s, %s, %s, %s, 1, %s)",
                (project, owner, topic, chunk[0], 0.7 - rank * 0.01),
            )
        if expected_fix is not None:
            conn.execute(
                "insert into app.bugfix_tasks (project_id, owner_id, level, file_path,"
                " symptom, buggy_code, original_code, expected_fix)"
                " values (%s, %s, 'junior', 'app/x.py', 'wrong total', 'a - b',"
                " %s, %s)",
                (project, owner, f"ORIGINAL_{expected_fix}", expected_fix),
            )
    return project


_CHUNK = re.compile(r"Chunk id (\d+):\n<<<UNTRUSTED [0-9a-f]{32}>>>\n([^,]+),")
_TOPIC = re.compile(r"^Topic id: (\S+)$", re.MULTILINE)
_ANSWER = re.compile(
    r"(?:Candidate's answer|Submitted code):\n<<<UNTRUSTED ([0-9a-f]{32})>>>\n(.*?)"
    r"\n<<<END UNTRUSTED \1>>>",
    re.DOTALL,
)


class FakeLLM:
    """Writes a valid question from the prompt's first chunk; judges every answer 3."""

    def __init__(self, error: Exception | None = None) -> None:
        self.error = error

    def generate_json(self, system: str, user: str, response_schema: type[Any]) -> Any:
        if self.error is not None:
            raise self.error
        if response_schema is GeneratedQuestion:
            chunk_id, path = _CHUNK.findall(user)[0]
            return GeneratedQuestion(
                question=f"How does {path} handle its part of the work?",
                topic_id=_TOPIC.findall(user)[0],
                cited_chunk_ids=[int(chunk_id)],
            )
        quote = _ANSWER.findall(user)[0][1]
        return JudgeReply(
            **{d: DimensionScore(score=3, reason="r", quote=quote) for d in DIMENSIONS}
        )


@pytest.fixture
def llm(client: TestClient) -> FakeLLM:
    fake = FakeLLM()
    app.dependency_overrides[get_llm] = lambda: fake
    return fake
