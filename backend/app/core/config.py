"""Application configuration loaded from environment variables."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed runtime settings for the FastAPI service."""

    app_name: str = "Personal Assistant API"
    app_env: str = "development"
    app_version: str = "0.1.0"

    supabase_url: str | None = None
    supabase_key: str | None = None
    database_url: str | None = None
    default_timezone: str = "America/Sao_Paulo"
    google_calendar_enabled: bool = False

    cors_origins: list[str] = []
    cors_origin_regex: str | None = r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def is_database_configured(self) -> bool:
        """Return whether a database connection string is configured."""
        return bool(self.database_url and self.database_url.strip())


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
