"""Global pytest configuration and anti-production database safety guard.

Ensures every test run (and any background service like activity_log) talks ONLY
to an isolated local/CI PostgreSQL test database — never to production Supabase.
"""

from __future__ import annotations

import os
from urllib.parse import urlparse

import pytest

from app.core.config import get_settings

DEFAULT_LOCAL_TEST_DB_URL = "postgresql://postgres:postgres@localhost:5439/corvo_test"
_ALLOWED_TEST_HOSTS = {"localhost", "127.0.0.1", "::1", "postgres", "db", "corvo-test-db"}
_FORBIDDEN_HOST_FRAGMENTS = ("supabase.co", "supabase.com", "neon.tech", "amazonaws.com")


def resolve_safe_test_database_url() -> str:
    """Resolve TEST_DATABASE_URL and abort immediately if it points to production."""
    explicit_test_url = (os.environ.get("TEST_DATABASE_URL") or "").strip()
    if explicit_test_url:
        candidate = explicit_test_url
    elif os.environ.get("CI") == "true" and (os.environ.get("DATABASE_URL") or "").strip():
        candidate = os.environ["DATABASE_URL"].strip()
    else:
        candidate = DEFAULT_LOCAL_TEST_DB_URL

    parsed = urlparse(candidate)
    host = (parsed.hostname or "").lower()

    if any(frag in host for frag in _FORBIDDEN_HOST_FRAGMENTS):
        pytest.exit(
            f"[BLOQUEIO ANTI-PRODUÇÃO] Tentativa de rodar pytest contra banco remoto ({host})!\n"
            "Use ./scripts/test-local.sh ou defina TEST_DATABASE_URL apontando para o Postgres local (porta 5439).",
            returncode=2,
        )

    if host not in _ALLOWED_TEST_HOSTS and os.environ.get("ALLOW_REMOTE_TEST_DB") != "1":
        pytest.exit(
            f"[BLOQUEIO ANTI-PRODUÇÃO] Host '{host}' não está na lista segura de bancos de teste ({sorted(_ALLOWED_TEST_HOSTS)}).\n"
            "Use ./scripts/test-local.sh para subir o Postgres isolado em Docker.",
            returncode=2,
        )

    return candidate


def pytest_configure(config: pytest.Config) -> None:
    """Override DATABASE_URL with the isolated test database before any test runs."""
    safe_url = resolve_safe_test_database_url()
    os.environ["DATABASE_URL"] = safe_url
    os.environ["TEST_DATABASE_URL"] = safe_url
    os.environ.setdefault("APP_ENV", "test")
    get_settings.cache_clear()
