"""Unit and integration tests for OpenTelemetry OTLP configuration (Datadog & Grafana Cloud)."""

from fastapi import FastAPI
from fastapi.testclient import TestClient
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from app.core.config import Settings
from app.core.telemetry import (
    configure_opentelemetry,
    parse_otlp_headers,
    resolve_otlp_target,
)


def test_resolve_otlp_target_noop_when_unconfigured() -> None:
    settings = Settings(
        _env_file=None,
        dd_api_key=None,
        otel_exporter_otlp_endpoint=None,
        otel_exporter_otlp_traces_endpoint=None,
    )
    assert resolve_otlp_target(settings) is None


def test_resolve_otlp_target_datadog_shortcut() -> None:
    settings = Settings(
        _env_file=None,
        dd_api_key="dd-test-key-123",
        dd_site="us5.datadoghq.com",
    )
    target = resolve_otlp_target(settings)
    assert target is not None
    assert target.provider == "datadog"
    assert target.traces_endpoint == "https://otlp.us5.datadoghq.com/v1/traces"
    assert target.headers == {
        "dd-api-key": "dd-test-key-123",
        "dd-otlp-source": "datadog",
    }


def test_resolve_otlp_target_grafana_cloud_standard_otlp() -> None:
    settings = Settings(
        _env_file=None,
        otel_exporter_otlp_endpoint="https://otlp-gateway-prod-sa-east-1.grafana.net/otlp",
        otel_exporter_otlp_headers="Authorization=Basic abc123==",
        dd_api_key="ignored-when-explicit-otlp-is-set",
    )
    target = resolve_otlp_target(settings)
    assert target is not None
    assert target.provider == "otlp"
    assert (
        target.traces_endpoint
        == "https://otlp-gateway-prod-sa-east-1.grafana.net/otlp/v1/traces"
    )
    assert target.headers == {"Authorization": "Basic abc123=="}


def test_parse_otlp_headers_handles_multiple_pairs() -> None:
    headers = parse_otlp_headers("dd-api-key=secret, dd-otlp-source=datadog , invalid")
    assert headers == {
        "dd-api-key": "secret",
        "dd-otlp-source": "datadog",
    }


def test_fastapi_instrumentation_emits_spans() -> None:
    mini_app = FastAPI()

    @mini_app.get("/ping")
    def ping() -> dict[str, bool]:
        return {"ok": True}

    exporter = InMemorySpanExporter()
    settings = Settings(_env_file=None, otel_service_name="corvo-test")
    enabled = configure_opentelemetry(mini_app, settings, custom_exporter=exporter)
    assert enabled is True

    with TestClient(mini_app) as client:
        resp = client.get("/ping")
        assert resp.status_code == 200

    spans = exporter.get_finished_spans()
    assert len(spans) >= 1
    assert any("/ping" in span.name or span.attributes.get("http.route") == "/ping" for span in spans)
