"""PostgreSQL repository for TOTP auth state (rate limit, anti-replay) and sessions."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import psycopg


@dataclass(slots=True)
class AuthStateRow:
    """Singleton authentication security state stored in PostgreSQL."""

    last_used_totp_step: int | None
    failed_attempts: int
    locked_until: datetime | None
    backup_code_hashes: list[str]


def get_auth_state_for_update(conn: psycopg.Connection) -> AuthStateRow:
    """Lock and return the singleton auth_state row for atomic verification."""
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO public.auth_state (id)
            VALUES (1)
            ON CONFLICT (id) DO NOTHING
            """
        )
        cur.execute(
            """
            SELECT last_used_totp_step, failed_attempts, locked_until, backup_code_hashes
            FROM public.auth_state
            WHERE id = 1
            FOR UPDATE
            """
        )
        row: dict[str, Any] | None = cur.fetchone()
    assert row is not None
    return AuthStateRow(
        last_used_totp_step=row["last_used_totp_step"],
        failed_attempts=int(row["failed_attempts"]),
        locked_until=row["locked_until"],
        backup_code_hashes=list(row["backup_code_hashes"] or []),
    )


def get_backup_codes_count(conn: psycopg.Connection) -> int:
    """Return how many single-use backup codes remain."""
    with conn.cursor() as cur:
        cur.execute(
            "SELECT COALESCE(array_length(backup_code_hashes, 1), 0) AS cnt FROM public.auth_state WHERE id = 1"
        )
        row: dict[str, Any] | None = cur.fetchone()
    return int(row["cnt"]) if row else 0


def record_failed_attempt(
    conn: psycopg.Connection,
    *,
    max_attempts: int,
    lockout_minutes: int,
    now: datetime,
) -> tuple[int, datetime | None]:
    """Increment failed_attempts and set locked_until when threshold is reached."""
    state = get_auth_state_for_update(conn)
    next_attempts = state.failed_attempts + 1
    locked_until: datetime | None = None
    if next_attempts >= max_attempts:
        locked_until = now + timedelta(minutes=lockout_minutes)
        next_attempts = 0
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE public.auth_state
            SET failed_attempts = %(attempts)s,
                locked_until = %(locked_until)s,
                updated_at = now()
            WHERE id = 1
            """,
            {"attempts": next_attempts, "locked_until": locked_until},
        )
    return next_attempts, locked_until


def record_successful_totp(conn: psycopg.Connection, *, used_step: int) -> None:
    """Clear rate-limit counters and save last_used_totp_step to prevent replay."""
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE public.auth_state
            SET last_used_totp_step = %(step)s,
                failed_attempts = 0,
                locked_until = NULL,
                updated_at = now()
            WHERE id = 1
            """,
            {"step": used_step},
        )


def consume_backup_code(conn: psycopg.Connection, *, remaining_hashes: list[str]) -> None:
    """Clear rate-limit counters and persist remaining backup code hashes."""
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE public.auth_state
            SET backup_code_hashes = %(hashes)s,
                failed_attempts = 0,
                locked_until = NULL,
                updated_at = now()
            WHERE id = 1
            """,
            {"hashes": remaining_hashes},
        )


def create_session(
    conn: psycopg.Connection,
    *,
    token_hash: str,
    user_agent: str | None,
    ttl_days: int,
) -> datetime:
    """Insert a new session row and prune expired sessions."""
    now = datetime.now(UTC)
    expires_at = now + timedelta(days=ttl_days)
    with conn.cursor() as cur:
        cur.execute("DELETE FROM public.auth_sessions WHERE expires_at <= now()")
        cur.execute(
            """
            INSERT INTO public.auth_sessions (token_hash, user_agent, expires_at)
            VALUES (%(token_hash)s, %(user_agent)s, %(expires_at)s)
            """,
            {
                "token_hash": token_hash,
                "user_agent": (user_agent or "")[:500] or None,
                "expires_at": expires_at,
            },
        )
    return expires_at


def is_session_valid(conn: psycopg.Connection, *, token_hash: str) -> bool:
    """Return True if an unexpired session exists for token_hash and refresh last_seen_at."""
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE public.auth_sessions
            SET last_seen_at = now()
            WHERE token_hash = %(token_hash)s
              AND expires_at > now()
            RETURNING id
            """,
            {"token_hash": token_hash},
        )
        row = cur.fetchone()
    return row is not None


def revoke_session(conn: psycopg.Connection, *, token_hash: str) -> None:
    """Delete a specific session by token hash."""
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.auth_sessions WHERE token_hash = %(token_hash)s",
            {"token_hash": token_hash},
        )


def revoke_all_sessions(conn: psycopg.Connection) -> None:
    """Delete every active session."""
    with conn.cursor() as cur:
        cur.execute("DELETE FROM public.auth_sessions")
