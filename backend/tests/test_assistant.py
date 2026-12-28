"""Integration tests for the Corvo personal AI assistant (Gemini tool-calling)."""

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
            "gemini_api_key": "fake-gemini-key-for-tests",
            "gemini_model": "gemini-2.5-flash",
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


def test_assistant_status_endpoint(
    client: tuple[TestClient, psycopg.Connection],
) -> None:
    test_client, _ = client
    resp = test_client.get("/assistant/status")
    assert resp.status_code == 200
    body = resp.json()
    assert body["configured"] is True
    assert body["model"] == "gemini-2.5-flash"


def test_assistant_tool_calling_creates_transaction_and_queries_overview(
    client: tuple[TestClient, psycopg.Connection],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    test_client, _conn = client
    unique_desc = f"Café teste IA {uuid4().hex[:8]}"
    calls: list[dict[str, Any]] = []

    def fake_gemini_call(
        *,
        api_key: str,
        model: str,
        payload: dict[str, Any],
    ) -> dict[str, Any]:
        assert api_key == "fake-gemini-key-for-tests"
        assert model == "gemini-2.5-flash"
        calls.append(payload)
        if len(calls) == 1:
            return {
                "candidates": [
                    {
                        "content": {
                            "role": "model",
                            "parts": [
                                {
                                    "functionCall": {
                                        "name": "create_financial_transaction",
                                        "args": {
                                            "kind": "expense",
                                            "amount": 32.5,
                                            "description": unique_desc,
                                            "payment_method": "pix",
                                        },
                                    }
                                },
                                {
                                    "functionCall": {
                                        "name": "get_day_overview",
                                        "args": {},
                                    }
                                },
                            ],
                        }
                    }
                ],
                "usageMetadata": {"totalTokenCount": 240},
            }

        # Verify functionResponses were appended cleanly on round 2
        last_turn = payload["contents"][-1]
        assert last_turn["role"] == "user"
        assert len(last_turn["parts"]) == 2
        assert last_turn["parts"][0]["functionResponse"]["name"] == "create_financial_transaction"
        return {
            "candidates": [
                {
                    "content": {
                        "role": "model",
                        "parts": [
                            {
                                "text": f"Registrei a despesa '{unique_desc}' de R$ 32,50 no Pix e consultei seu dia."
                            }
                        ],
                    }
                }
            ],
            "usageMetadata": {"totalTokenCount": 310},
        }

    monkeypatch.setattr(
        "app.services.assistant.call_gemini_generate_content",
        fake_gemini_call,
    )

    resp = test_client.post(
        "/assistant/chat",
        json={"message": f"Gastei 32,50 em {unique_desc} no Pix e resuma meu dia"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert unique_desc in data["reply"]
    assert data["mutated_modules"] == ["finance"]
    assert len(data["actions_executed"]) == 2
    assert data["actions_executed"][0]["tool"] == "create_financial_transaction"

    # Confirm transaction was persisted inside the DB session
    tx_list = test_client.get("/finance/transactions", params={"limit": 10}).json()
    assert any(tx["description"] == unique_desc for tx in tx_list)
