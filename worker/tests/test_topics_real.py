"""Runs the real model on a small project to check that topics find the right code.

It also prints every topic's best scores, which is how MIN_TOPIC_SCORE was chosen.
"""

import uuid

import psycopg
import pytest
from core.embed import FastEmbedder
from core.rag import MIN_TOPIC_SCORE

from worker.chunks import chunk_files
from worker.files import SourceFile
from worker.store import store_chunks

FILES = [
    SourceFile(
        "app/cache.py",
        "python",
        "import time\n\n\n"
        "class TTLCache:\n"
        "    def __init__(self, ttl_seconds):\n"
        "        self.ttl = ttl_seconds\n"
        "        self.entries = {}\n\n"
        "    def get(self, key):\n"
        "        value, expires = self.entries.get(key, (None, 0))\n"
        "        if time.time() > expires:\n"
        "            self.entries.pop(key, None)\n"
        "            return None\n"
        "        return value\n\n"
        "    def set(self, key, value):\n"
        "        self.entries[key] = (value, time.time() + self.ttl)\n",
    ),
    SourceFile(
        "app/routes.py",
        "python",
        "from fastapi import FastAPI, HTTPException\n\napp = FastAPI()\n\n\n"
        '@app.get("/users/{user_id}")\n'
        "def get_user(user_id: int):\n"
        "    user = db.find_user(user_id)\n"
        "    if user is None:\n"
        '        raise HTTPException(status_code=404, detail="User not found")\n'
        "    return user\n\n\n"
        '@app.post("/orders", status_code=201)\n'
        "def create_order(order: OrderIn):\n"
        "    return db.insert_order(order)\n",
    ),
    SourceFile(
        "Dockerfile",
        "dockerfile",
        "FROM python:3.12-slim\nWORKDIR /app\nCOPY requirements.txt .\n"
        "RUN pip install --no-cache-dir -r requirements.txt\nCOPY . .\n"
        'CMD ["uvicorn", "app.routes:app", "--host", "0.0.0.0"]\n',
    ),
    SourceFile(
        ".github/workflows/ci.yml",
        "yaml",
        "name: CI\non: [push, pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n"
        "    steps:\n      - uses: actions/checkout@v4\n"
        "      - run: pip install -r requirements.txt\n      - run: pytest\n",
    ),
    SourceFile(
        "web/SignupForm.tsx",
        "typescript",
        'import { useState } from "react";\n\n'
        "export function SignupForm() {\n"
        '  const [email, setEmail] = useState("");\n'
        '  const [error, setError] = useState("");\n'
        "  const submit = (event) => {\n"
        "    event.preventDefault();\n"
        '    if (!email.includes("@")) {\n'
        '      setError("Enter a valid email address");\n'
        "      return;\n"
        "    }\n"
        '    fetch("/api/signup", { method: "POST", body: JSON.stringify({ email }) });\n'
        "  };\n"
        "  return (\n"
        "    <form onSubmit={submit}>\n"
        "      <input value={email} onChange={(e) => setEmail(e.target.value)} />\n"
        "      {error && <p>{error}</p>}\n"
        '      <button type="submit">Sign up</button>\n'
        "    </form>\n"
        "  );\n"
        "}\n",
    ),
]

EXPECTED = {
    "caching": "app/cache.py",
    "api_design": "app/routes.py",
    "container_images": "Dockerfile",
    "ci_cd": ".github/workflows/ci.yml",
    "forms_validation": "web/SignupForm.tsx",
}


@pytest.fixture(scope="module")
def matches(database_url: str) -> dict[str, list[tuple[int, str, float]]]:
    with psycopg.connect(database_url, autocommit=True) as conn:
        owner = uuid.uuid4()
        conn.execute("insert into auth.users (id) values (%s)", (owner,))
        row = conn.execute(
            "insert into app.projects (owner_id, name, source_type)"
            " values (%s, 'real', 'zip') returning id",
            (owner,),
        ).fetchone()
        assert row is not None
        store_chunks(conn, row[0], owner, chunk_files(FILES), FastEmbedder())
        rows = conn.execute(
            "select m.topic_id, m.rank, c.file_path, m.score from app.topic_matches m"
            " join app.chunks c on c.id = m.chunk_id where m.project_id = %s"
            " order by m.topic_id, m.rank",
            (row[0],),
        ).fetchall()
    found: dict[str, list[tuple[int, str, float]]] = {}
    for topic_id, rank, file_path, score in rows:
        found.setdefault(topic_id, []).append((rank, file_path, round(score, 3)))
    for topic_id, best in sorted(found.items()):
        print(topic_id, best[:3])
    return found


@pytest.mark.parametrize(("topic_id", "file_path"), sorted(EXPECTED.items()))
def test_topic_finds_its_code_in_the_top_3(
    matches: dict[str, list[tuple[int, str, float]]], topic_id: str, file_path: str
) -> None:
    top_3 = matches[topic_id][:3]

    assert file_path in [match[1] for match in top_3]
    assert any(match[1] == file_path and match[2] >= MIN_TOPIC_SCORE for match in top_3)


def test_cache_code_is_not_a_strong_match_for_ci(
    matches: dict[str, list[tuple[int, str, float]]],
) -> None:
    cache_for_ci = [m for m in matches["ci_cd"] if m[1] == "app/cache.py"]

    assert all(score < MIN_TOPIC_SCORE for _, _, score in cache_for_ci)
