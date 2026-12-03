"""Database connectivity helpers and FastAPI dependency."""

from collections.abc import Iterator
from typing import Annotated

import psycopg
from fastapi import Depends, HTTPException, status
from psycopg.rows import dict_row

from app.core.config import Settings, get_settings


def check_database_connection(database_url: str) -> bool:
    """Return True if a SELECT 1 query succeeds against the configured PostgreSQL database."""
    try:
        with psycopg.connect(database_url, connect_timeout=3) as conn, conn.cursor() as cur:
            cur.execute("SELECT 1")
            row = cur.fetchone()
        return row == (1,)
    except psycopg.Error:
        return False


def get_db(
    settings: Annotated[Settings, Depends(get_settings)],
) -> Iterator[psycopg.Connection]:
    """Yield a PostgreSQL connection configured with dict rows and transactional cleanup."""
    if not settings.is_database_configured or settings.database_url is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="DATABASE_URL não configurada.",
        )

    conn = psycopg.connect(settings.database_url, row_factory=dict_row, connect_timeout=5)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
