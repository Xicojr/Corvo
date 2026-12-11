"""Pydantic schemas for passwordless TOTP + Passkey (WebAuthn) authentication and sessions."""

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field, field_validator


class AuthStatus(BaseModel):
    """Public authentication status returned to the PWA on startup."""

    auth_enabled: bool
    authenticated: bool
    backup_codes_remaining: int = 0
    passkeys_count: int = 0


class AuthLoginRequest(BaseModel):
    """Payload containing a 6-digit TOTP code or a single-use backup code."""

    code: str = Field(min_length=6, max_length=32)

    @field_validator("code")
    @classmethod
    def normalize_code(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Informe o código do Authenticator ou um código de recuperação.")
        return cleaned


class AuthLoginResponse(BaseModel):
    """Response returned after a successful TOTP, backup-code, or Passkey login."""

    authenticated: bool
    method: str
    expires_at: datetime
    backup_codes_remaining: int


class PasskeyRead(BaseModel):
    """Serialized registered Passkey device."""

    id: UUID
    device_name: str
    created_at: datetime
    last_used_at: datetime | None


class PasskeyRegisterVerifyRequest(BaseModel):
    """WebAuthn registration response from the browser plus optional device label."""

    credential: dict[str, Any]
    device_name: str = Field(default="Dispositivo", min_length=1, max_length=80)

    @field_validator("device_name")
    @classmethod
    def clean_device_name(cls, value: str) -> str:
        cleaned = value.strip()
        return cleaned or "Dispositivo"


class PasskeyLoginVerifyRequest(BaseModel):
    """WebAuthn authentication assertion returned by the browser."""

    credential: dict[str, Any]
