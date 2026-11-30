"""Embeds a project's chunks and stores them with their vectors and topic matches.

Embedding runs first, outside any transaction, because it can take minutes. Storing is
one transaction: delete the project's old chunks, insert the new ones in batches, store
each topic's best chunks, replace the bug-fix tasks, and mark the project ready. If anything fails it rolls back,
so nothing is half-written.
"""

from typing import Any

import psycopg
from core.embed import BATCH_SIZE, Embedder
from core.rag import MIN_TOPIC_SCORE
from core.topics import all_topics
from psycopg.rows import TupleRow

from worker.bugfix import SENIOR_TOPICS, build_tasks
from worker.chunks import Chunk

TOPIC_MATCHES = 12

_INSERT = (
    "insert into app.chunks (project_id, owner_id, file_path, symbol, kind, start_line,"
    " end_line, language, content, embedding)"
    " values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s::extensions.vector)"
)

# Exact cosine search over this project's chunks: "offset 0" keeps the planner from
# using the shared HNSW index, which could return fewer than the limit after filtering.
_MATCH = """
insert into app.topic_matches (project_id, owner_id, topic_id, chunk_id, rank, score)
select %(project)s, %(owner)s, %(topic)s, id, row_number() over (order by distance),
       1 - distance
from (
  select id, embedding operator(extensions.<=>) %(query)s::extensions.vector as distance
  from (select id, embedding from app.chunks where project_id = %(project)s offset 0) c
  order by distance
  limit %(limit)s
) best
"""


def embedding_text(chunk: Chunk) -> str:
    """Path, symbol and kind first: the model reads only the first 512 tokens."""
    header = " | ".join(
        part for part in (chunk.file_path, chunk.symbol, chunk.kind) if part
    )
    return f"{header}\n{chunk.content}"


def _vector(values: list[float]) -> str:
    return "[" + ",".join(repr(value) for value in values) + "]"


def store_chunks(
    conn: psycopg.Connection[TupleRow],
    project_id: str,
    owner_id: Any,
    chunks: list[Chunk],
    embedder: Embedder,
) -> None:
    vectors: list[list[float]] = []
    for start in range(0, len(chunks), BATCH_SIZE):
        batch = chunks[start : start + BATCH_SIZE]
        vectors.extend(embedder.embed_passages([embedding_text(c) for c in batch]))
    rows = [
        (
            project_id,
            owner_id,
            chunk.file_path,
            chunk.symbol,
            chunk.kind,
            chunk.start_line,
            chunk.end_line,
            chunk.language,
            chunk.content,
            _vector(vector),
        )
        for chunk, vector in zip(chunks, vectors, strict=True)
    ]
    topics = all_topics()
    queries = embedder.embed_queries([topic.description for topic in topics])
    with conn.transaction():
        # Deleting the chunks also deletes their topic matches (foreign key cascade).
        conn.execute("delete from app.chunks where project_id = %s", (project_id,))
        with conn.cursor() as cursor:
            for start in range(0, len(rows), BATCH_SIZE):
                cursor.executemany(_INSERT, rows[start : start + BATCH_SIZE])
            cursor.executemany(
                _MATCH,
                [
                    {
                        "project": project_id,
                        "owner": owner_id,
                        "topic": topic.id,
                        "query": _vector(query),
                        "limit": TOPIC_MATCHES,
                    }
                    for topic, query in zip(topics, queries, strict=True)
                ],
            )
        _store_bugfix_tasks(conn, project_id, owner_id, chunks)
        conn.execute(
            "update app.projects set status = 'ready', error = null where id = %s",
            (project_id,),
        )


def _store_bugfix_tasks(
    conn: psycopg.Connection[TupleRow],
    project_id: str,
    owner_id: Any,
    chunks: list[Chunk],
) -> None:
    """Replaces the project's tasks; senior prefers code matched to the risky topics."""
    senior = {
        (path, start)
        for path, start in conn.execute(
            "select distinct c.file_path, c.start_line from app.topic_matches m"
            " join app.chunks c on c.id = m.chunk_id"
            " where m.project_id = %s and m.topic_id = any(%s) and m.score >= %s",
            (project_id, list(SENIOR_TOPICS), MIN_TOPIC_SCORE),
        ).fetchall()
    }
    conn.execute("delete from app.bugfix_tasks where project_id = %s", (project_id,))
    with conn.cursor() as cursor:
        cursor.executemany(
            "insert into app.bugfix_tasks (project_id, owner_id, level, file_path,"
            " symptom, buggy_code, original_code, expected_fix)"
            " values (%s, %s, %s, %s, %s, %s, %s, %s)",
            [
                (
                    project_id,
                    owner_id,
                    t.level,
                    t.file_path,
                    t.symptom,
                    t.buggy_code,
                    t.original_code,
                    t.expected_fix,
                )
                for t in build_tasks(chunks, senior)
            ],
        )
