import json
import uuid
from collections.abc import Iterator
from contextlib import contextmanager

import psycopg
from psycopg.rows import TupleRow

from core.rag import MIN_TOPIC_SCORE, related_chunks, search_text, topic_chunks

ZERO = "[" + ",".join(["0"] * 384) + "]"


def add_project(
    conn: psycopg.Connection[TupleRow], owner: uuid.UUID | None = None
) -> tuple[uuid.UUID, uuid.UUID]:
    if owner is None:
        owner = uuid.uuid4()
        conn.execute("insert into auth.users (id) values (%s)", (owner,))
    row = conn.execute(
        "insert into app.projects (owner_id, name, source_type) values (%s, 'p', 'zip')"
        " returning id",
        (owner,),
    ).fetchone()
    assert row is not None
    return owner, uuid.UUID(str(row[0]))


def add_chunk(
    conn: psycopg.Connection[TupleRow],
    owner: uuid.UUID,
    project: uuid.UUID,
    file_path: str,
    symbol: str | None,
    content: str,
    start: int = 1,
) -> int:
    row = conn.execute(
        "insert into app.chunks (project_id, owner_id, file_path, symbol, kind, start_line,"
        " end_line, language, content, embedding)"
        " values (%s, %s, %s, %s, 'function', %s, %s, 'python', %s, %s) returning id",
        (project, owner, file_path, symbol, start, start + 1, content, ZERO),
    ).fetchone()
    assert row is not None
    return int(row[0])


def add_match(
    conn: psycopg.Connection[TupleRow],
    owner: uuid.UUID,
    project: uuid.UUID,
    topic: str,
    chunk_id: int,
    rank: int,
    score: float,
) -> None:
    conn.execute(
        "insert into app.topic_matches (project_id, owner_id, topic_id, chunk_id, rank, score)"
        " values (%s, %s, %s, %s, %s, %s)",
        (project, owner, topic, chunk_id, rank, score),
    )


@contextmanager
def as_user(
    database_url: str, user_id: uuid.UUID
) -> Iterator[psycopg.Connection[TupleRow]]:
    """A connection like the API's: role authenticated, the user's claims, search_path app."""
    with psycopg.connect(database_url) as conn:
        conn.execute("set local role authenticated")
        conn.execute(
            "select set_config('request.jwt.claims', %s, true),"
            " set_config('search_path', 'app', true)",
            (json.dumps({"sub": str(user_id), "role": "authenticated"}),),
        )
        yield conn


def test_topic_chunks_come_in_rank_order_above_the_minimum(
    conn: psycopg.Connection[TupleRow], database_url: str
) -> None:
    owner, project = add_project(conn)
    best = add_chunk(conn, owner, project, "cache.py", "get", "def get(key): ...")
    second = add_chunk(
        conn, owner, project, "cache.py", "put", "def put(key, value): ..."
    )
    weak = add_chunk(conn, owner, project, "misc.py", "noise", "x = 1")
    add_match(conn, owner, project, "caching", best, 1, MIN_TOPIC_SCORE + 0.2)
    add_match(conn, owner, project, "caching", second, 2, MIN_TOPIC_SCORE + 0.1)
    add_match(conn, owner, project, "caching", weak, 3, MIN_TOPIC_SCORE - 0.1)
    add_match(conn, owner, project, "ci_cd", weak, 1, MIN_TOPIC_SCORE - 0.2)

    with as_user(database_url, owner) as user:
        caching = topic_chunks(user, project, "caching", k=5)
        ci_cd = topic_chunks(user, project, "ci_cd", k=5)
        top_one = topic_chunks(user, project, "caching", k=1)

    assert [c.id for c in caching] == [best, second]
    assert caching[0].file_path == "cache.py" and caching[0].score is not None
    assert ci_cd == []  # no matching code: B11 skips the topic
    assert [c.id for c in top_one] == [best]


def test_related_chunks_come_from_the_same_files(
    conn: psycopg.Connection[TupleRow], database_url: str
) -> None:
    owner, project = add_project(conn)
    asked = add_chunk(
        conn, owner, project, "orders.py", "create", "def create(): ...", 1
    )
    sibling = add_chunk(
        conn, owner, project, "orders.py", "cancel", "def cancel(): ...", 10
    )
    add_chunk(conn, owner, project, "users.py", "login", "def login(): ...")

    with as_user(database_url, owner) as user:
        related = related_chunks(user, project, [asked], k=5)

    assert [c.id for c in related] == [sibling]


def test_search_text_uses_full_text_and_names(
    conn: psycopg.Connection[TupleRow], database_url: str
) -> None:
    owner, project = add_project(conn)
    invoice = add_chunk(
        conn,
        owner,
        project,
        "billing.py",
        "total",
        "def total(invoices): sum of invoice lines",
    )
    ledger = add_chunk(
        conn, owner, project, "books/ledger_store.py", "Ledger.record", "pass"
    )
    add_chunk(conn, owner, project, "other.py", "noise", "nothing related here")

    with as_user(database_url, owner) as user:
        by_words = search_text(user, project, "how are invoices summed", k=5)
        by_symbol = search_text(user, project, "Ledger", k=5)
        by_path = search_text(user, project, "ledger_store", k=5)
        nothing = search_text(user, project, "", k=5)

    assert [c.id for c in by_words] == [invoice]
    assert [c.id for c in by_symbol] == [ledger]
    assert [c.id for c in by_path] == [ledger]
    assert nothing == []


def test_results_stay_inside_one_project_and_one_user(
    conn: psycopg.Connection[TupleRow], database_url: str
) -> None:
    owner_a, project_a = add_project(conn)
    _, other_a = add_project(conn, owner_a)
    owner_b, _ = add_project(conn)
    chunk = add_chunk(
        conn, owner_a, project_a, "cache.py", "get", "cached value lookup"
    )
    add_chunk(conn, owner_a, project_a, "cache.py", "put", "store a cached value")
    add_chunk(conn, owner_a, other_a, "cache.py", "get", "cached value lookup")
    add_match(conn, owner_a, project_a, "caching", chunk, 1, 0.9)

    with as_user(database_url, owner_a) as user:
        assert len(search_text(user, project_a, "cached", k=10)) == 2
        assert {
            c.file_path for c in related_chunks(user, project_a, [chunk], k=10)
        } == {"cache.py"}
        assert len(related_chunks(user, project_a, [chunk], k=10)) == 1
    with as_user(database_url, owner_b) as user:
        assert topic_chunks(user, project_a, "caching", k=5) == []
        assert related_chunks(user, project_a, [chunk], k=5) == []
        assert search_text(user, project_a, "cached", k=5) == []
