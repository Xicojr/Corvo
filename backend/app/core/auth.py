"""TOTP verification, token hashing, and FastAPI authentication dependency."""

import hashlib
import hmac
import secrets
from datetime import UTC, datetime
from typing import Annotated

import psycopg
import pyotp
from fastapi import Depends, HTTPException, Request, status

from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.repositories import auth as auth_repo

TOTP_INTERVAL_SECONDS = 30
TOTP_VALID_WINDOW = 1


def hash_token(raw_value: str) -> str:
    """Return a SHA-256 hex digest for session tokens or backup codes."""
    return hashlib.sha256(raw_value.encode("utf-8")).hexdigest()


def normalize_backup_code(raw_code: str) -> str:
    """Normalize backup code input (strip spaces/hyphens, uppercase)."""
    return raw_code.replace("-", "").replace(" ", "").upper()


def generate_session_token() -> str:
    """Generate a cryptographically secure random session token."""
    return secrets.token_urlsafe(32)


def verify_totp_step(secret: str, raw_code: str, now: datetime | None = None) -> int | None:
    """Validate a 6-digit TOTP code across [-1, 0, +1] steps and return the matching step."""
    digits = "".join(ch for ch in raw_code if ch.isdigit())
    if len(digits) != 6 or digits != raw_code.replace(" ", ""):
        return None

    totp = pyotp.TOTP(secret.strip(), interval=TOTP_INTERVAL_SECONDS)
    current_ts = int((now or datetime.now(UTC)).timestamp())
    current_step = current_ts // TOTP_INTERVAL_SECONDS

    for offset in range(-TOTP_VALID_WINDOW, TOTP_VALID_WINDOW + 1):
        candidate_step = current_step + offset
        expected = totp.at(candidate_step * TOTP_INTERVAL_SECONDS)
        if hmac.compare_digest(digits, expected):
            return candidate_step
    return None


def match_backup_code(raw_code: str, stored_hashes: list[str]) -> list[str] | None:
    """If raw_code matches one of stored_hashes, return the remaining hashes without it."""
    normalized = normalize_backup_code(raw_code)
    if len(normalized) < 8:
        return None
    candidate_hash = hash_token(normalized)
    for idx, stored in enumerate(stored_hashes):
        if hmac.compare_digest(candidate_hash, stored):
            return stored_hashes[:idx] + stored_hashes[idx + 1 :]
    return None


def is_request_authenticated(
    request: Request,
    conn: psycopg.Connection,
    settings: Settings,
) -> bool:
    """Return True if auth is disabled or the request carries a valid session cookie."""
    if not settings.is_auth_enabled:
        return True
    raw_token = request.cookies.get(settings.session_cookie_name)
    if not raw_token:
        return False
    return auth_repo.is_session_valid(conn, token_hash=hash_token(raw_token))


def require_authenticated(
    request: Request,
    conn: Annotated[psycopg.Connection, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    """FastAPI dependency enforcing an active authenticated session when TOTP_SECRET is set."""
    if not settings.is_auth_enabled:
        return
    if not is_request_authenticated(request, conn, settings):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sessão expirada ou não autenticada. Faça login com o Authenticator.",
        )
