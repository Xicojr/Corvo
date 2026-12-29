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


def test_assistant_personal_context_vault_and_strategist_tools(
    client: tuple[TestClient, psycopg.Connection],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    test_client, _conn = client

    # 1. Auto-seeds the 5 guided Markdown personal context documents
    docs_resp = test_client.get("/assistant/context-docs")
    assert docs_resp.status_code == 200
    docs = docs_resp.json()
    slugs = {d["slug"] for d in docs}
    assert "05-estado-atual.md" in slugs
    assert "01-quem-sou-e-ritmo.md" in slugs
    assert "02-funciona-vs-armadilhas.md" in slugs

    # 2. Upsert a personal context document via REST API
    put_resp = test_client.put(
        "/assistant/context-docs/05-estado-atual.md",
        json={
            "title": "Estado Atual (Físico & Emocional)",
            "content": "# Hoje\n- Energia 6/10, treino de tiro prescrito pelo treinador às 18h30.",
            "is_active": True,
            "sort_order": 1,
        },
    )
    assert put_resp.status_code == 200
    assert "Energia 6/10" in put_resp.json()["content"]

    # 3. Create a task that the strategist will reschedule
    tsk = test_client.post(
        "/agenda/tasks",
        json={"title": "Revisar arquitetura", "due_on": "2026-12-29", "priority": "medium"},
    ).json()

    captured_system_prompts: list[str] = []
    round_num = 0

    def fake_strategist_gemini(
        *,
        api_key: str,
        model: str,
        payload: dict[str, Any],
    ) -> dict[str, Any]:
        nonlocal round_num
        round_num += 1
        sys_text = payload["systemInstruction"]["parts"][0]["text"]
        captured_system_prompts.append(sys_text)

        if round_num == 1:
            return {
                "candidates": [
                    {
                        "content": {
                            "role": "model",
                            "parts": [
                                {
                                    "functionCall": {
                                        "name": "analyze_week_load",
                                        "args": {"days": 3},
                                    }
                                },
                                {
                                    "functionCall": {
                                        "name": "update_or_reschedule_task",
                                        "args": {
                                            "task_id": tsk["id"],
                                            "due_on": "2026-12-30",
                                            "priority": "high",
                                        },
                                    }
                                },
                                {
                                    "functionCall": {
                                        "name": "update_personal_context_doc",
                                        "args": {
                                            "slug": "05-estado-atual.md",
                                            "content": "- Ajuste feito p/ proteger o treino das 18h30.",
                                            "mode": "append",
                                        },
                                    }
                                },
                            ],
                        }
                    }
                ],
                "usageMetadata": {"totalTokenCount": 420},
            }

        return {
            "candidates": [
                {
                    "content": {
                        "role": "model",
                        "parts": [
                            {
                                "text": "Protegi sua janela do treino das 18h30 prescrito pelo seu treinador e movi a revisão para amanhã."
                            }
                        ],
                    }
                }
            ],
            "usageMetadata": {"totalTokenCount": 480},
        }

    monkeypatch.setattr(
        "app.services.assistant.call_gemini_generate_content",
        fake_strategist_gemini,
    )

    chat_resp = test_client.post(
        "/assistant/chat",
        json={"message": "Organize meu dia protegendo o treino das 18h30."},
    )
    assert chat_resp.status_code == 200
    chat_body = chat_resp.json()
    assert "18h30" in chat_body["reply"]
    assert set(chat_body["mutated_modules"]) == {"agenda", "context"}

    # Verify personal context + trainer rule were injected in system prompt
    assert "<personal_context_files>" in captured_system_prompts[0]
    assert "Energia 6/10" in captured_system_prompts[0]
    assert "prescritos pelo treinador" in captured_system_prompts[0]

    # Verify task due_on was rescheduled and context doc was appended
    updated_task = test_client.get(f"/agenda/tasks/{tsk['id']}").json()
    assert updated_task["due_on"] == "2026-12-30"
    assert updated_task["priority"] == "high"

    docs_after = test_client.get("/assistant/context-docs").json()
    estado_doc = next(d for d in docs_after if d["slug"] == "05-estado-atual.md")
    assert "Ajuste feito p/ proteger o treino" in estado_doc["content"]
