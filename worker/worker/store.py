"""Embeds a project's chunks and stores them with their vectors.

Embedding runs first, outside any transaction, because it can take minutes. Storing is
one transaction: delete the project's old chunks, insert the new ones in batches, and
mark the project ready. If anything fails it rolls back, so nothing is half-written.
"""

from typing import Any

import psycopg
from core.embed import BATCH_SIZE, Embedder
from psycopg.rows import TupleRow

from worker.chunks import Chunk

_INSERT = (
    "insert into app.chunks (project_id, owner_id, file_path, symbol, kind, start_line,"
    " end_line, language, content, embedding)"
    " values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s::extensions.vector)"
)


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
    with conn.transaction():
        conn.execute("delete from app.chunks where project_id = %s", (project_id,))
        with conn.cursor() as cursor:
            for start in range(0, len(rows), BATCH_SIZE):
                cursor.executemany(_INSERT, rows[start : start + BATCH_SIZE])
        conn.execute(
            "update app.projects set status = 'ready', error = null where id = %s",
            (project_id,),
        )
