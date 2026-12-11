"""Pydantic schemas for passwordless TOTP authentication and sessions."""

from datetime import datetime

from pydantic import BaseModel, Field, field_validator


class AuthStatus(BaseModel):
    """Public authentication status returned to the PWA on startup."""

    auth_enabled: bool
    authenticated: bool
    backup_codes_remaining: int = 0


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
    """Response returned after a successful TOTP or backup-code login."""

    authenticated: bool
    method: str
    expires_at: datetime
    backup_codes_remaining: int
