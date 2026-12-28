"""Application configuration loaded from environment variables."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed runtime settings for the FastAPI service."""

    app_name: str = "Corvo API"
    app_env: str = "development"
    app_version: str = "0.1.0"

    supabase_url: str | None = None
    supabase_key: str | None = None
    database_url: str | None = None
    default_timezone: str = "America/Sao_Paulo"
    google_calendar_enabled: bool = False

    totp_secret: str | None = None
    session_ttl_days: int = 30
    session_cookie_name: str = "corvo_session"
    auth_max_failed_attempts: int = 5
    auth_lockout_minutes: int = 15

    webauthn_rp_id: str | None = None
    webauthn_rp_name: str = "Corvo"
    webauthn_origin: str | None = None

    cors_origins: list[str] = []
    cors_origin_regex: str | None = r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$"

    # Observability / OpenTelemetry (Vendor-neutral OTLP HTTP + Datadog Agentless shortcut)
    otel_service_name: str = "corvo-api"
    otel_exporter_otlp_endpoint: str | None = None
    otel_exporter_otlp_traces_endpoint: str | None = None
    otel_exporter_otlp_headers: str | None = None
    otel_span_processor: str | None = None
    dd_api_key: str | None = None
    dd_site: str = "datadoghq.com"

    # Personal AI Assistant (Google Gemini API)
    gemini_api_key: str | None = None
    gemini_model: str = "gemini-2.5-flash"

    # Web Push Notifications (VAPID) & Proactive Agent Cron
    vapid_public_key: str | None = None
    vapid_private_key: str | None = None
    vapid_subject: str = "mailto:admin@corvo.local"
    cron_secret: str | None = None

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def is_database_configured(self) -> bool:
        """Return whether a database connection string is configured."""
        return bool(self.database_url and self.database_url.strip())

    @property
    def is_auth_enabled(self) -> bool:
        """Return whether TOTP authentication is enabled via TOTP_SECRET."""
        return bool(self.totp_secret and self.totp_secret.strip())

    @property
    def session_cookie_secure(self) -> bool:
        """Use Secure cookies in production (HTTPS)."""
        return self.app_env.lower() == "production"

    @property
    def is_assistant_configured(self) -> bool:
        """Return whether GEMINI_API_KEY is configured for the AI assistant."""
        return bool(self.gemini_api_key and self.gemini_api_key.strip())

    @property
    def is_web_push_configured(self) -> bool:
        """Return whether both VAPID public and private keys are configured."""
        return bool(
            self.vapid_public_key
            and self.vapid_public_key.strip()
            and self.vapid_private_key
            and self.vapid_private_key.strip()
        )


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
