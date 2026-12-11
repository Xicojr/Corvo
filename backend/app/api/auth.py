"""REST endpoints for passwordless TOTP + Passkey (WebAuthn) login and session lifecycle."""

import json
import math
from datetime import UTC, datetime
from typing import Annotated, Any
from urllib.parse import urlparse
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    AuthenticatorTransport,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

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
from app.schemas.auth import (
    AuthLoginRequest,
    AuthLoginResponse,
    AuthStatus,
    PasskeyLoginVerifyRequest,
    PasskeyRead,
    PasskeyRegisterVerifyRequest,
)

router = APIRouter(prefix="/auth", tags=["auth"])

DbConn = Annotated[psycopg.Connection, Depends(get_db)]
AppSettings = Annotated[Settings, Depends(get_settings)]

_OWNER_USER_ID = b"corvo-owner"
_OWNER_USER_NAME = "Francisco"


def _resolve_webauthn_rp(request: Request, settings: Settings) -> tuple[str, str]:
    """Return (rp_id, origin) from explicit settings or derived from request Origin."""
    origin_header = request.headers.get("origin")
    origin = (settings.webauthn_origin or origin_header or str(request.base_url)).rstrip("/")
    parsed = urlparse(origin)
    rp_id = (settings.webauthn_rp_id or parsed.hostname or "localhost").strip()
    return rp_id, origin


def _extract_client_data_challenge(credential: dict[str, Any]) -> str:
    """Decode clientDataJSON from a WebAuthn credential payload and return its base64url challenge."""
    try:
        raw_b64 = credential["response"]["clientDataJSON"]
        client_data = json.loads(base64url_to_bytes(raw_b64).decode("utf-8"))
        challenge = client_data["challenge"]
        if not isinstance(challenge, str) or not challenge:
            raise ValueError("Missing challenge")
        return challenge
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Resposta WebAuthn inválida.",
        ) from exc


def _to_descriptors(passkeys: list[auth_repo.PasskeyRow]) -> list[PublicKeyCredentialDescriptor]:
    descriptors: list[PublicKeyCredentialDescriptor] = []
    valid_transports = {t.value: t for t in AuthenticatorTransport}
    for pk in passkeys:
        transports = [valid_transports[t] for t in pk.transports if t in valid_transports]
        descriptors.append(
            PublicKeyCredentialDescriptor(
                id=base64url_to_bytes(pk.credential_id),
                transports=transports or None,
            )
        )
    return descriptors


def _issue_session_cookie(
    *,
    conn: psycopg.Connection,
    request: Request,
    response: Response,
    settings: Settings,
) -> datetime:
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
    return expires_at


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
    """Report whether authentication is enabled, whether logged in, and passkey availability."""
    passkeys_count = auth_repo.count_passkeys(conn)
    if not settings.is_auth_enabled:
        return AuthStatus(
            auth_enabled=False,
            authenticated=True,
            backup_codes_remaining=0,
            passkeys_count=passkeys_count,
        )

    authenticated = is_request_authenticated(request, conn, settings)
    backup_remaining = auth_repo.get_backup_codes_count(conn) if authenticated else 0
    return AuthStatus(
        auth_enabled=True,
        authenticated=authenticated,
        backup_codes_remaining=backup_remaining,
        passkeys_count=passkeys_count,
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

    expires_at = _issue_session_cookie(
        conn=conn,
        request=request,
        response=response,
        settings=settings,
    )

    return AuthLoginResponse(
        authenticated=True,
        method=matched_method,
        expires_at=expires_at,
        backup_codes_remaining=backup_remaining,
    )


@router.get(
    "/passkeys",
    response_model=list[PasskeyRead],
    dependencies=[Depends(require_authenticated)],
    summary="Lista os dispositivos com biometria (Passkey) cadastrados",
)
def list_passkeys(conn: DbConn) -> list[PasskeyRead]:
    """List registered biometric passkeys."""
    rows = auth_repo.list_passkeys(conn)
    return [
        PasskeyRead(
            id=row.id,
            device_name=row.device_name,
            created_at=row.created_at,
            last_used_at=row.last_used_at,
        )
        for row in rows
    ]


@router.post(
    "/passkeys/register/options",
    dependencies=[Depends(require_authenticated)],
    summary="Gera opções WebAuthn para cadastrar biometria neste dispositivo",
)
def passkey_register_options(
    request: Request,
    conn: DbConn,
    settings: AppSettings,
) -> dict[str, Any]:
    """Generate WebAuthn registration options and store a single-use challenge."""
    rp_id, _ = _resolve_webauthn_rp(request, settings)
    existing = auth_repo.list_passkeys(conn)
    options = generate_registration_options(
        rp_id=rp_id,
        rp_name=settings.webauthn_rp_name,
        user_id=_OWNER_USER_ID,
        user_name=_OWNER_USER_NAME,
        user_display_name=_OWNER_USER_NAME,
        exclude_credentials=_to_descriptors(existing),
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.PREFERRED,
            user_verification=UserVerificationRequirement.REQUIRED,
        ),
    )
    challenge_b64 = bytes_to_base64url(options.challenge)
    auth_repo.store_webauthn_challenge(conn, challenge=challenge_b64, purpose="register")
    return json.loads(options_to_json(options))


@router.post(
    "/passkeys/register/verify",
    response_model=PasskeyRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_authenticated)],
    summary="Valida e salva a Passkey (biometria) recém-cadastrada",
)
def passkey_register_verify(
    payload: PasskeyRegisterVerifyRequest,
    request: Request,
    conn: DbConn,
    settings: AppSettings,
) -> PasskeyRead:
    """Verify WebAuthn attestation response and persist the passkey."""
    rp_id, origin = _resolve_webauthn_rp(request, settings)
    challenge_b64 = _extract_client_data_challenge(payload.credential)
    if not auth_repo.consume_webauthn_challenge(
        conn, challenge=challenge_b64, purpose="register"
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Desafio de cadastro expirado ou inválido. Tente novamente.",
        )

    try:
        verified = verify_registration_response(
            credential=payload.credential,
            expected_challenge=base64url_to_bytes(challenge_b64),
            expected_rp_id=rp_id,
            expected_origin=origin,
            require_user_verification=True,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Falha ao validar biometria: {exc}",
        ) from exc

    cred_id_b64 = bytes_to_base64url(verified.credential_id)
    raw_transports = payload.credential.get("response", {}).get("transports") or []
    transports = [str(t) for t in raw_transports if isinstance(t, str)]

    created = auth_repo.create_passkey(
        conn,
        credential_id=cred_id_b64,
        public_key=verified.credential_public_key,
        sign_count=verified.sign_count,
        transports=transports,
        device_name=payload.device_name,
    )
    return PasskeyRead(
        id=created.id,
        device_name=created.device_name,
        created_at=created.created_at,
        last_used_at=created.last_used_at,
    )


@router.delete(
    "/passkeys/{passkey_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_authenticated)],
    summary="Remove uma biometria cadastrada",
)
def delete_passkey(passkey_id: UUID, conn: DbConn) -> Response:
    """Delete a registered biometric passkey."""
    deleted = auth_repo.delete_passkey(conn, passkey_id=passkey_id)
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dispositivo biométrico não encontrado.",
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/passkeys/login/options",
    summary="Gera opções WebAuthn para entrar usando biometria",
)
def passkey_login_options(
    request: Request,
    conn: DbConn,
    settings: AppSettings,
) -> dict[str, Any]:
    """Generate WebAuthn authentication options for registered passkeys."""
    passkeys = auth_repo.list_passkeys(conn)
    if not passkeys:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nenhuma biometria cadastrada ainda. Entre com o Microsoft Authenticator primeiro.",
        )

    rp_id, _ = _resolve_webauthn_rp(request, settings)
    options = generate_authentication_options(
        rp_id=rp_id,
        allow_credentials=_to_descriptors(passkeys),
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    challenge_b64 = bytes_to_base64url(options.challenge)
    auth_repo.store_webauthn_challenge(conn, challenge=challenge_b64, purpose="login")
    return json.loads(options_to_json(options))


@router.post(
    "/passkeys/login/verify",
    response_model=AuthLoginResponse,
    summary="Valida o login biométrico e emite a sessão HttpOnly",
)
def passkey_login_verify(
    payload: PasskeyLoginVerifyRequest,
    request: Request,
    response: Response,
    conn: DbConn,
    settings: AppSettings,
) -> AuthLoginResponse:
    """Verify WebAuthn assertion, enforce rate limit, update sign_count, and issue session cookie."""
    now = datetime.now(UTC)
    state = auth_repo.get_auth_state_for_update(conn)
    if state.locked_until is not None and state.locked_until > now:
        remaining_minutes = max(1, math.ceil((state.locked_until - now).total_seconds() / 60))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Muitas tentativas inválidas. Tente novamente em {remaining_minutes} minuto(s).",
        )

    rp_id, origin = _resolve_webauthn_rp(request, settings)
    challenge_b64 = _extract_client_data_challenge(payload.credential)
    if not auth_repo.consume_webauthn_challenge(conn, challenge=challenge_b64, purpose="login"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Desafio biométrico expirado. Tente novamente.",
        )

    cred_id = payload.credential.get("id")
    passkey = (
        auth_repo.get_passkey_by_credential_id(conn, credential_id=cred_id)
        if isinstance(cred_id, str)
        else None
    )
    if passkey is None:
        auth_repo.record_failed_attempt(
            conn,
            max_attempts=settings.auth_max_failed_attempts,
            lockout_minutes=settings.auth_lockout_minutes,
            now=now,
        )
        conn.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Dispositivo biométrico não reconhecido.",
        )

    try:
        verified = verify_authentication_response(
            credential=payload.credential,
            expected_challenge=base64url_to_bytes(challenge_b64),
            expected_rp_id=rp_id,
            expected_origin=origin,
            credential_public_key=passkey.public_key,
            credential_current_sign_count=passkey.sign_count,
            require_user_verification=True,
        )
    except Exception as exc:
        auth_repo.record_failed_attempt(
            conn,
            max_attempts=settings.auth_max_failed_attempts,
            lockout_minutes=settings.auth_lockout_minutes,
            now=now,
        )
        conn.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Falha ao validar a biometria. Tente novamente.",
        ) from exc

    auth_repo.update_passkey_usage(
        conn,
        passkey_id=passkey.id,
        new_sign_count=verified.new_sign_count,
    )
    expires_at = _issue_session_cookie(
        conn=conn,
        request=request,
        response=response,
        settings=settings,
    )
    return AuthLoginResponse(
        authenticated=True,
        method="passkey",
        expires_at=expires_at,
        backup_codes_remaining=len(state.backup_code_hashes),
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
