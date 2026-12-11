"""REST endpoints for passwordless TOTP (Microsoft Authenticator) login and session lifecycle."""

import math
from datetime import UTC, datetime
from typing import Annotated

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from app.core.auth import (
    generate_session_token,
    hash_token,
    is_request_authenticated,
    match_backup_code,
    require_authenticated,
    verify_totp_step,
)
from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.repositories import auth as auth_repo
from app.schemas.auth import AuthLoginRequest, AuthLoginResponse, AuthStatus

router = APIRouter(prefix="/auth", tags=["auth"])

DbConn = Annotated[psycopg.Connection, Depends(get_db)]
AppSettings = Annotated[Settings, Depends(get_settings)]


@router.get(
    "/status",
    response_model=AuthStatus,
    summary="Retorna o estado atual de autenticação",
)
def get_auth_status(
    request: Request,
    conn: DbConn,
    settings: AppSettings,
) -> AuthStatus:
    """Report whether authentication is enabled and whether the current browser is logged in."""
    if not settings.is_auth_enabled:
        return AuthStatus(auth_enabled=False, authenticated=True, backup_codes_remaining=0)

    authenticated = is_request_authenticated(request, conn, settings)
    backup_remaining = auth_repo.get_backup_codes_count(conn) if authenticated else 0
    return AuthStatus(
        auth_enabled=True,
        authenticated=authenticated,
        backup_codes_remaining=backup_remaining,
    )


@router.post(
    "/login",
    response_model=AuthLoginResponse,
    summary="Autentica com código TOTP (6 dígitos) ou código de recuperação",
)
def login_with_totp(
    payload: AuthLoginRequest,
    request: Request,
    response: Response,
    conn: DbConn,
    settings: AppSettings,
) -> AuthLoginResponse:
    """Validate a one-time TOTP or backup code, enforce rate-limit/anti-replay, and issue a session cookie."""
    if not settings.is_auth_enabled or not settings.totp_secret:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Autenticação TOTP não está ativada neste ambiente.",
        )

    now = datetime.now(UTC)
    state = auth_repo.get_auth_state_for_update(conn)

    if state.locked_until is not None and state.locked_until > now:
        remaining_minutes = max(1, math.ceil((state.locked_until - now).total_seconds() / 60))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Muitas tentativas inválidas. Tente novamente em {remaining_minutes} minuto(s).",
        )

    matched_method: str | None = None
    backup_remaining = len(state.backup_code_hashes)

    # 1. Try 6-digit TOTP with anti-replay
    matched_step = verify_totp_step(settings.totp_secret, payload.code, now=now)
    if matched_step is not None:
        if state.last_used_totp_step is not None and matched_step <= state.last_used_totp_step:
            auth_repo.record_failed_attempt(
                conn,
                max_attempts=settings.auth_max_failed_attempts,
                lockout_minutes=settings.auth_lockout_minutes,
                now=now,
            )
            conn.commit()
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Este código já foi utilizado. Aguarde o próximo código de 6 dígitos.",
            )
        auth_repo.record_successful_totp(conn, used_step=matched_step)
        matched_method = "totp"
    else:
        # 2. Try single-use backup code
        remaining_hashes = match_backup_code(payload.code, state.backup_code_hashes)
        if remaining_hashes is not None:
            auth_repo.consume_backup_code(conn, remaining_hashes=remaining_hashes)
            backup_remaining = len(remaining_hashes)
            matched_method = "backup_code"

    if matched_method is None:
        _, locked_until = auth_repo.record_failed_attempt(
            conn,
            max_attempts=settings.auth_max_failed_attempts,
            lockout_minutes=settings.auth_lockout_minutes,
            now=now,
        )
        conn.commit()
        if locked_until is not None:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Muitas tentativas inválidas. Acesso bloqueado por {settings.auth_lockout_minutes} minutos.",
            )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Código inválido. Verifique o Microsoft Authenticator e tente novamente.",
        )

    raw_token = generate_session_token()
    expires_at = auth_repo.create_session(
        conn,
        token_hash=hash_token(raw_token),
        user_agent=request.headers.get("user-agent"),
        ttl_days=settings.session_ttl_days,
    )

    response.set_cookie(
        key=settings.session_cookie_name,
        value=raw_token,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
        max_age=settings.session_ttl_days * 24 * 60 * 60,
        path="/",
    )

    return AuthLoginResponse(
        authenticated=True,
        method=matched_method,
        expires_at=expires_at,
        backup_codes_remaining=backup_remaining,
    )


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Encerra a sessão atual",
)
def logout(
    request: Request,
    response: Response,
    conn: DbConn,
    settings: AppSettings,
) -> Response:
    """Revoke the current browser session and clear the session cookie."""
    raw_token = request.cookies.get(settings.session_cookie_name)
    if raw_token:
        auth_repo.revoke_session(conn, token_hash=hash_token(raw_token))
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
    )
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.post(
    "/logout-all",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_authenticated)],
    summary="Encerra todas as sessões ativas em todos os dispositivos",
)
def logout_all(
    response: Response,
    conn: DbConn,
    settings: AppSettings,
) -> Response:
    """Revoke every active session in the database and clear the current cookie."""
    auth_repo.revoke_all_sessions(conn)
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
    )
    response.status_code = status.HTTP_204_NO_CONTENT
    return response
