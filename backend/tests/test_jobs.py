"""Integration tests for the /jobs endpoints against PostgreSQL."""

from collections.abc import Iterator
from datetime import date, timedelta
from uuid import uuid4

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


def test_job_crud_lifecycle_and_summary(client: TestClient) -> None:
    """Create, filter, transition stages, summarize, and delete job applications."""
    today = date.today()
    soon = (today + timedelta(days=3)).isoformat()

    res = client.post(
        "/jobs",
        json={
            "company": "  Acme Corp ",
            "role_title": " Senior Backend Engineer ",
            "url": "https://acme.example/jobs/123",
            "location": "Remoto (BR)",
            "salary_range": "R$ 15k - 18k",
            "status": "saved",
            "next_step_on": soon,
            "notes": "Indicação do time de plataforma.",
        },
    )
    assert res.status_code == 201
    created = res.json()
    assert created["company"] == "Acme Corp"
    assert created["role_title"] == "Senior Backend Engineer"
    assert created["status"] == "saved"
    job_id = created["id"]

    # Fetch single
    res_get = client.get(f"/jobs/{job_id}")
    assert res_get.status_code == 200
    assert res_get.json()["url"] == "https://acme.example/jobs/123"

    # Transition saved -> applied -> interviewing
    res_patch = client.patch(
        f"/jobs/{job_id}",
        json={"status": "interviewing", "applied_on": today.isoformat()},
    )
    assert res_patch.status_code == 200
    assert res_patch.json()["status"] == "interviewing"
    assert res_patch.json()["applied_on"] == today.isoformat()

    # Filter by status
    res_list = client.get("/jobs", params={"status": "interviewing"})
    assert res_list.status_code == 200
    ids = [item["id"] for item in res_list.json()]
    assert job_id in ids

    # Summary reflects the interviewing job and upcoming followup
    res_summary = client.get("/jobs/summary")
    assert res_summary.status_code == 200
    summary = res_summary.json()
    assert summary["total"] >= 1
    assert summary["interviewing"] >= 1
    assert summary["upcoming_followups"] >= 1

    # Delete
    res_del = client.delete(f"/jobs/{job_id}")
    assert res_del.status_code == 204

    # Not found after delete
    assert client.get(f"/jobs/{job_id}").status_code == 404
    assert client.delete(f"/jobs/{uuid4()}").status_code == 404
