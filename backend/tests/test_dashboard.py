"""Integration tests for /dashboard/overview endpoint against PostgreSQL."""

from collections.abc import Iterator
from decimal import Decimal

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.core.config import get_settings
from app.core.db import get_db
from app.main import create_app


@pytest.fixture
def db_conn() -> Iterator[psycopg.Connection]:
    """Provide an isolated PostgreSQL connection rolled back after each test."""
    settings = get_settings()
    if not settings.is_database_configured or settings.database_url is None:
        pytest.skip("DATABASE_URL não configurada para testes de integração.")

    try:
        conn = psycopg.connect(
            settings.database_url,
            row_factory=dict_row,
            connect_timeout=3,
        )
    except psycopg.Error as exc:
        pytest.skip(f"PostgreSQL indisponível para testes de integração: {exc}")

    try:
        conn.execute("BEGIN")
        yield conn
    finally:
        conn.rollback()
        conn.close()


@pytest.fixture
def client(db_conn: psycopg.Connection) -> TestClient:
    """Provide a FastAPI TestClient wired to the rollback-isolated DB connection."""
    app = create_app()
    app.dependency_overrides[get_db] = lambda: db_conn
    return TestClient(app)


def test_dashboard_overview_aggregates_finance_and_agenda(client: TestClient) -> None:
    """Verify /dashboard/overview returns monthly finance and today/upcoming agenda."""
    before = client.get("/dashboard/overview", params={"reference_date": "2026-12-07"})
    assert before.status_code == 200
    baseline = before.json()
    base_income = Decimal(baseline["finance"]["month_summary"]["total_income"])
    base_expense = Decimal(baseline["finance"]["month_summary"]["total_expense"])

    tx_in = client.post(
        "/finance/transactions",
        json={
            "kind": "income",
            "amount": "1000.00",
            "description": "Freela Dashboard",
            "occurred_on": "2026-12-07",
        },
    ).json()
    tx_out = client.post(
        "/finance/transactions",
        json={
            "kind": "expense",
            "amount": "150.00",
            "description": "Almoço Equipe",
            "occurred_on": "2026-12-07",
        },
    ).json()
    today_evt = client.post(
        "/agenda/events",
        json={
            "title": "Daily Sync",
            "starts_at": "2026-12-07T09:30:00-03:00",
            "ends_at": "2026-12-07T10:00:00-03:00",
        },
    ).json()
    upcoming_evt = client.post(
        "/agenda/events",
        json={
            "title": "Dentista",
            "starts_at": "2026-12-08T00:30:00-03:00",
            "ends_at": "2026-12-08T01:30:00-03:00",
        },
    ).json()
    overdue_task = client.post(
        "/agenda/tasks",
        json={
            "title": "Enviar relatório atrasado",
            "due_on": "2026-12-05",
            "priority": "high",
        },
    ).json()
    job_followup = client.post(
        "/jobs",
        json={
            "company": "Corvo Labs",
            "role_title": "Principal Engineer",
            "status": "interviewing",
            "next_step_on": "2026-12-07",
        },
    ).json()

    overview_res = client.get(
        "/dashboard/overview",
        params={"reference_date": "2026-12-07"},
    )
    assert overview_res.status_code == 200
    data = overview_res.json()

    assert data["reference_date"] == "2026-12-07"
    assert data["finance"]["month_start"] == "2026-12-01"
    assert data["finance"]["month_end"] == "2026-12-31"
    assert Decimal(data["finance"]["month_summary"]["total_income"]) == base_income + Decimal("1000.00")
    assert Decimal(data["finance"]["month_summary"]["total_expense"]) == base_expense + Decimal("150.00")

    recent_ids = [item["id"] for item in data["finance"]["recent_transactions"]]
    assert tx_in["id"] in recent_ids
    assert tx_out["id"] in recent_ids

    today_ids = [item["id"] for item in data["agenda"]["today_events"]]
    upcoming_ids = [item["id"] for item in data["agenda"]["upcoming_events"]]
    task_ids = [item["id"] for item in data["agenda"]["pending_tasks"]]

    assert today_evt["id"] in today_ids
    assert upcoming_evt["id"] in upcoming_ids
    assert overdue_task["id"] in task_ids
    assert data["agenda"]["events_today_count"] >= 1
    assert data["agenda"]["pending_tasks_count"] >= 1
    assert data["agenda"]["overdue_tasks_count"] >= 1

    assert data["jobs"]["summary"]["interviewing"] >= 1
    assert data["jobs"]["summary"]["upcoming_followups"] >= 1
    followup_ids = [item["id"] for item in data["jobs"]["upcoming_followups"]]
    assert job_followup["id"] in followup_ids
