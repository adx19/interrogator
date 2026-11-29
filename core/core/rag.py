"""Retrieval for the API. It reads chunks and the topic matches the worker stored at
ingest, so the API never loads an embedding model.

Every function runs on the API's as-user connection (role authenticated, search_path
app), so RLS applies, and every query also filters by project_id.
"""

import re
import uuid
from dataclasses import dataclass
from typing import Any

import psycopg
from psycopg.rows import TupleRow

# Matches below this cosine similarity count as "no matching code" for a topic.
# Chosen from the real-model test (worker/tests/test_topics_real.py): bge-small's scores
# are bunched together; code that truly fits a topic scored 0.57 to 0.70, while topics
# with no such code in the project topped out at 0.48 to 0.55. 0.55 sits between them.
MIN_TOPIC_SCORE = 0.55

_COLUMNS = "c.id, c.file_path, c.symbol, c.kind, c.start_line, c.end_line, c.language, c.content"
_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_.]{2,}")


@dataclass(frozen=True)
class RetrievedChunk:
    id: int
    file_path: str
    symbol: str | None
    kind: str
    start_line: int
    end_line: int
    language: str
    content: str
    score: float | None


def _chunks(rows: list[tuple[Any, ...]]) -> list[RetrievedChunk]:
    return [RetrievedChunk(*row) for row in rows]


def topic_chunks(
    conn: psycopg.Connection[TupleRow],
    project_id: uuid.UUID,
    topic_id: str,
    k: int,
    min_score: float = MIN_TOPIC_SCORE,
) -> list[RetrievedChunk]:
    """The topic's stored matches in rank order; empty means no matching code."""
    rows = conn.execute(
        f"select {_COLUMNS}, m.score from app.topic_matches m"
        " join app.chunks c on c.id = m.chunk_id"
        " where m.project_id = %s and c.project_id = %s and m.topic_id = %s"
        " and m.score >= %s order by m.rank limit %s",
        (project_id, project_id, topic_id, min_score, k),
    ).fetchall()
    return _chunks(rows)


def related_chunks(
    conn: psycopg.Connection[TupleRow],
    project_id: uuid.UUID,
    chunk_ids: list[int],
    k: int,
) -> list[RetrievedChunk]:
    """Other chunks from the same files as the given ones, in file and line order."""
    rows = conn.execute(
        f"select {_COLUMNS}, null::real from app.chunks c"
        " where c.project_id = %s and c.id <> all(%s) and c.file_path in ("
        "   select file_path from app.chunks where project_id = %s and id = any(%s))"
        " order by c.file_path, c.start_line limit %s",
        (project_id, chunk_ids, project_id, chunk_ids, k),
    ).fetchall()
    return _chunks(rows)


def _like(word: str) -> str:
    escaped = word.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def search_text(
    conn: psycopg.Connection[TupleRow],
    project_id: uuid.UUID,
    text: str,
    k: int,
) -> list[RetrievedChunk]:
    """Full-text search on the chunks (english config, as tsv is built), plus a match of
    the text's identifier-like words on symbol and file path. A name match ranks first.
    """
    patterns = [_like(word) for word in _NAME.findall(text)]
    rows = conn.execute(
        f"select {_COLUMNS}, (ts_rank(c.tsv, q)"
        "   + case when c.symbol ilike any(%(names)s) or c.file_path ilike any(%(names)s)"
        "     then 1 else 0 end)::real as score"
        " from app.chunks c, websearch_to_tsquery('english', %(text)s) q"
        " where c.project_id = %(project)s and (c.tsv @@ q"
        "   or c.symbol ilike any(%(names)s) or c.file_path ilike any(%(names)s))"
        " order by score desc, c.id limit %(k)s",
        {"names": patterns, "text": text, "project": project_id, "k": k},
    ).fetchall()
    return _chunks(rows)
