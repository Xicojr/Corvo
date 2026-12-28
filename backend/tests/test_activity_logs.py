"""Integration tests for user action & external API activity logs."""

from collections.abc import Generator
from uuid import uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient

from app.core.auth import require_authenticated
from app.core.config import get_settings
from app.core.db import get_db
from app.main import app
from app.services.activity_log import record_external_api_call


@pytest.fixture()
def client() -> Generator[tuple[TestClient, psycopg.Connection], None, None]:
    settings = get_settings()
    conn = psycopg.connect(settings.database_url)
    conn.autocommit = False

    def override_get_db() -> Generator[psycopg.Connection, None, None]:
        yield conn

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[require_authenticated] = lambda: None
    try:
        with TestClient(app) as test_client:
            yield test_client, conn
    finally:
        app.dependency_overrides.clear()
        conn.rollback()
        conn.close()


def test_external_api_log_and_filters(
    client: tuple[TestClient, psycopg.Connection],
) -> None:
    test_client, conn = client
    marker = f"test-ext-{uuid4().hex[:8]}"

    record_external_api_call(
        provider="bcb_sgs",
        module="investments",
        action=f"bcb_sgs.{marker}",
        path="api.bcb.gov.br/sgs.12",
        status="success",
        status_code=200,
        duration_ms=42,
        summary=f"Teste BCB {marker}",
        metadata={"marker": marker},
        conn=conn,
    )

    resp = test_client.get(
        "/activity/logs",
        params={"source": "external_api", "module": "investments", "limit": 20},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["summary"]["external_apis_24h"] >= 1
    assert any(item["action"] == f"bcb_sgs.{marker}" for item in body["items"])

    err_resp = test_client.get(
        "/activity/logs",
        params={"source": "external_api", "status": "error", "limit": 20},
    )
    assert err_resp.status_code == 200
    assert not any(item["action"] == f"bcb_sgs.{marker}" for item in err_resp.json()["items"])
