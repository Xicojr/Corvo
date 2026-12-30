"""Tests for the /health and /health/db endpoints."""

from fastapi.testclient import TestClient

from app.api import health as health_api
from app.core.config import Settings, get_settings
from app.main import create_app


def _client_with_settings(settings: Settings) -> TestClient:
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: settings
    return TestClient(app)


def test_health_check_defaults(monkeypatch) -> None:
    """GET /health returns 200 OK with expected service metadata."""
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("APP_ENV", raising=False)
    client = _client_with_settings(Settings(_env_file=None))
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "Corvo API",
        "version": "0.1.0",
        "environment": "development",
        "database_configured": False,
    }


def test_health_check_detects_database_configuration() -> None:
    """GET /health reflects DATABASE_URL presence and environment overrides."""
    client = _client_with_settings(
        Settings(
            _env_file=None,
            app_env="test",
            database_url="postgresql://postgres:postgres@localhost:5432/personal_assistant",
        )
    )
    response = client.get("/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["environment"] == "test"
    assert payload["database_configured"] is True


def test_database_health_requires_configuration(monkeypatch) -> None:
    """GET /health/db returns 503 when DATABASE_URL is not configured."""
    monkeypatch.delenv("DATABASE_URL", raising=False)
    client = _client_with_settings(Settings(_env_file=None))
    response = client.get("/health/db")

    assert response.status_code == 503


def test_database_health_returns_ok_when_connected(monkeypatch) -> None:
    """GET /health/db returns 200 OK when the database check succeeds."""
    monkeypatch.setattr(health_api, "check_database_connection", lambda _url: True)
    client = _client_with_settings(
        Settings(
            _env_file=None,
            database_url="postgresql://postgres:postgres@localhost:5432/personal_assistant",
        )
    )
    response = client.get("/health/db")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "connected"}


def test_database_health_returns_503_when_unreachable(monkeypatch) -> None:
    """GET /health/db returns 503 when the database check fails."""
    monkeypatch.setattr(health_api, "check_database_connection", lambda _url: False)
    client = _client_with_settings(
        Settings(
            _env_file=None,
            database_url="postgresql://postgres:postgres@localhost:5432/personal_assistant",
        )
    )
    response = client.get("/health/db")

    assert response.status_code == 503


def test_cors_allows_localhost_web_origin() -> None:
    """Preflight OPTIONS from a local Flutter Web port is allowed by CORS."""
    client = _client_with_settings(Settings(_env_file=None))
    response = client.options(
        "/health",
        headers={
            "Origin": "http://localhost:51234",
            "Access-Control-Request-Method": "GET",
        },
    )

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:51234"
