"""Integration tests for PWA Web Push subscriptions and proactive dispatches."""

from collections.abc import Generator
from typing import Any
from uuid import uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.core.auth import require_authenticated
from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.main import app


@pytest.fixture()
def client() -> Generator[tuple[TestClient, psycopg.Connection], None, None]:
    real_settings = get_settings()
    conn = psycopg.connect(real_settings.database_url, row_factory=dict_row)
    conn.autocommit = False

    test_settings = real_settings.model_copy(
        update={
            "vapid_public_key": "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
            "vapid_private_key": "fake-private-key-for-tests",
            "vapid_subject": "mailto:test@corvo.local",
            "cron_secret": "test-cron-secret-123",
        }
    )

    def override_get_db() -> Generator[psycopg.Connection, None, None]:
        yield conn

    def override_settings() -> Settings:
        return test_settings

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = override_settings
    app.dependency_overrides[require_authenticated] = lambda: None
    try:
        with TestClient(app) as test_client:
            yield test_client, conn
    finally:
        app.dependency_overrides.clear()
        conn.rollback()
        conn.close()


def test_subscribe_test_and_unsubscribe_flow(
    client: tuple[TestClient, psycopg.Connection],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    test_client, _conn = client
    endpoint = f"https://fcm.googleapis.com/fcm/send/corvo-test-{uuid4().hex}"
    sent_payloads: list[dict[str, Any]] = []

    def fake_webpush(**kwargs: Any) -> None:
        sent_payloads.append(kwargs)

    monkeypatch.setattr("app.services.notifications.webpush", fake_webpush)

    sub_resp = test_client.post(
        "/notifications/subscribe",
        json={
            "endpoint": endpoint,
            "keys": {
                "p256dh": "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
                "auth": "tBHItJI5svbpez7KI4CCXg",
            },
            "device_label": "Linux Chrome Test",
        },
    )
    assert sub_resp.status_code == 200
    assert sub_resp.json()["configured"] is True
    assert sub_resp.json()["active_subscriptions_count"] >= 1

    test_resp = test_client.post("/notifications/test")
    assert test_resp.status_code == 200
    assert test_resp.json()["deliveries_sent"] >= 1
    assert any(p["subscription_info"]["endpoint"] == endpoint for p in sent_payloads)

    unsub_resp = test_client.post("/notifications/unsubscribe", json={"endpoint": endpoint})
    assert unsub_resp.status_code == 204


def test_cron_dispatch_requires_valid_secret(
    client: tuple[TestClient, psycopg.Connection],
) -> None:
    test_client, _conn = client
    bad = test_client.post(
        "/notifications/cron-dispatch",
        headers={"Authorization": "Bearer wrong-secret"},
    )
    assert bad.status_code == 401
