"""Unit and integration tests for automatic job import from URL."""

from collections.abc import Iterator

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.core.config import get_settings
from app.core.db import get_db
from app.core.errors import BusinessRuleError
from app.main import create_app
from app.services.job_import import fetch_html, parse_job_html

JSON_LD_FIXTURE = """
<!doctype html>
<html lang="pt-BR">
<head>
  <title>Vaga Backend | Portal</title>
  <script type="application/ld+json">
  {
    "@context": "https://schema.org/",
    "@type": "JobPosting",
    "title": "Staff Python Backend Engineer",
    "description": "<p>Construir APIs resilientes com <strong>FastAPI</strong> e PostgreSQL.</p><ul><li>Python 3.12+</li><li>Arquitetura limpa</li></ul>",
    "jobLocationType": "TELECOMMUTE",
    "hiringOrganization": {
      "@type": "Organization",
      "name": "Corvo Tech"
    },
    "jobLocation": {
      "@type": "Place",
      "address": {
        "@type": "PostalAddress",
        "addressLocality": "São Paulo",
        "addressRegion": "SP"
      }
    },
    "baseSalary": {
      "@type": "MonetaryAmount",
      "currency": "BRL",
      "value": {
        "@type": "QuantitativeValue",
        "minValue": 16000,
        "maxValue": 20000,
        "unitText": "MONTH"
      }
    }
  }
  </script>
</head>
<body><h1>Staff Python Backend Engineer</h1></body>
</html>
"""

OG_GUPY_FIXTURE = """
<!doctype html>
<html>
<head>
  <meta property="og:title" content="Pessoa Desenvolvedora Full Stack Sênior | Gupy" />
  <meta property="og:site_name" content="Gupy" />
  <meta property="og:description" content="Atuação remota no time de produto financeiro." />
</head>
<body></body>
</html>
"""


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


def test_parse_job_html_extracts_json_ld_job_posting() -> None:
    """Extract structured JobPosting fields including remote location and salary."""
    parsed = parse_job_html(JSON_LD_FIXTURE, "https://carreiras.corvotech.example/vagas/42")
    assert parsed["company"] == "Corvo Tech"
    assert parsed["role_title"] == "Staff Python Backend Engineer"
    assert parsed["location"] == "Remoto · São Paulo, SP"
    assert parsed["salary_range"] == "R$ 16.000 - 20.000"
    assert parsed["notes"] is not None
    assert "FastAPI" in parsed["notes"]


def test_parse_job_html_falls_back_to_opengraph_and_ats_subdomain() -> None:
    """Extract role from og:title and infer company from Gupy subdomain."""
    parsed = parse_job_html(OG_GUPY_FIXTURE, "https://nubank.gupy.io/jobs/99999")
    assert parsed["role_title"] == "Pessoa Desenvolvedora Full Stack Sênior"
    assert parsed["company"] == "Nubank"
    assert parsed["notes"] == "Atuação remota no time de produto financeiro."


def test_parse_job_html_rejects_empty_page() -> None:
    """Raise BusinessRuleError when no job title can be extracted."""
    with pytest.raises(BusinessRuleError, match="Não encontrei os dados da vaga"):
        parse_job_html("<html><head></head><body></body></html>", "https://example.com/vaga")


@pytest.mark.parametrize(
    "blocked_url",
    [
        "http://127.0.0.1:8000/secret",
        "http://localhost/admin",
        "ftp://example.com/job",
    ],
)
def test_fetch_html_blocks_ssrf_and_invalid_schemes(blocked_url: str) -> None:
    """Reject local/loopback addresses and non-HTTP schemes."""
    with pytest.raises(BusinessRuleError):
        fetch_html(blocked_url)


def test_import_job_endpoint_creates_saved_job(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """POST /jobs/import parses HTML and persists a saved job application."""
    target_url = "https://carreiras.corvotech.example/vagas/42"
    monkeypatch.setattr("app.api.jobs.fetch_html", lambda _url: JSON_LD_FIXTURE)

    res = client.post("/jobs/import", json={"url": target_url})
    assert res.status_code == 201
    created = res.json()
    assert created["status"] == "saved"
    assert created["url"] == target_url
    assert created["company"] == "Corvo Tech"
    assert created["role_title"] == "Staff Python Backend Engineer"
    assert created["location"] == "Remoto · São Paulo, SP"
    assert created["salary_range"] == "R$ 16.000 - 20.000"
