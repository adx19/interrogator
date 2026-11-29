"""Test helpers shared by every package: throwaway databases on the local Postgres."""

import os
import uuid
from collections.abc import Iterator
from contextlib import contextmanager

import psycopg
from psycopg import sql
from psycopg.conninfo import make_conninfo

from db.migrate import apply_local_shim, apply_migrations


@contextmanager
def fresh_database() -> Iterator[str]:
    """Creates an empty database on DATABASE_URL's server and drops it afterwards."""
    admin_url = os.environ["DATABASE_URL"]
    name = f"test_{uuid.uuid4().hex}"
    with psycopg.connect(admin_url, autocommit=True) as conn:
        conn.execute(sql.SQL("create database {}").format(sql.Identifier(name)))
    try:
        yield make_conninfo(admin_url, dbname=name)
    finally:
        with psycopg.connect(admin_url, autocommit=True) as conn:
            conn.execute(
                sql.SQL("drop database {} with (force)").format(sql.Identifier(name))
            )


@contextmanager
def migrated_database() -> Iterator[str]:
    """A fresh database with the local auth shim and every migration applied."""
    with fresh_database() as url:
        apply_local_shim(url)
        apply_migrations(url)
        yield url
