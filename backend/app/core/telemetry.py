"""Vendor-neutral OpenTelemetry setup (Datadog Agentless OTLP & Grafana Cloud)."""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass

from fastapi import FastAPI
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.instrumentation.psycopg import PsycopgInstrumentor
from opentelemetry.instrumentation.urllib import URLLibInstrumentor
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor, SimpleSpanProcessor, SpanExporter

from app.core.config import Settings

logger = logging.getLogger(__name__)

_GLOBAL_LIBRARIES_INSTRUMENTED = False


@dataclass(frozen=True)
class ResolvedOtlpTarget:
    """Resolved OTLP HTTP traces endpoint and headers from settings."""

    provider: str
    traces_endpoint: str
    headers: dict[str, str]


def parse_otlp_headers(raw_headers: str | None) -> dict[str, str]:
    """Parse W3C/OTel key=value,key2=value2 header string into a dict."""
    if not raw_headers or not raw_headers.strip():
        return {}
    parsed: dict[str, str] = {}
    for pair in raw_headers.split(","):
        item = pair.strip()
        if not item or "=" not in item:
            continue
        key, value = item.split("=", 1)
        cleaned_key = key.strip()
        cleaned_val = value.strip()
        if cleaned_key:
            parsed[cleaned_key] = cleaned_val
    return parsed


def resolve_otlp_target(settings: Settings) -> ResolvedOtlpTarget | None:
    """Resolve OTLP traces endpoint/headers (explicit OTLP first, Datadog shortcut second).

    1. Explicit `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` or `OTEL_EXPORTER_OTLP_ENDPOINT`
       works with Grafana Cloud, Datadog OTLP, Honeycomb, Axiom, or local Jaeger.
    2. Shortcut `DD_API_KEY` (+ optional `DD_SITE`, e.g. `datadoghq.com` or `us5.datadoghq.com`)
       automatically configures Datadog Agentless Direct OTLP HTTP Intake
       (`https://otlp.<DD_SITE>/v1/traces`), ideal for Vercel Serverless Functions.
    """
    explicit_traces = (settings.otel_exporter_otlp_traces_endpoint or "").strip()
    explicit_base = (settings.otel_exporter_otlp_endpoint or "").strip()

    if explicit_traces or explicit_base:
        if explicit_traces:
            endpoint = explicit_traces
        else:
            trimmed = explicit_base.rstrip("/")
            endpoint = trimmed if trimmed.endswith("/v1/traces") else f"{trimmed}/v1/traces"
        headers = parse_otlp_headers(settings.otel_exporter_otlp_headers)
        provider = "datadog" if "datadoghq." in endpoint else "otlp"
        return ResolvedOtlpTarget(
            provider=provider,
            traces_endpoint=endpoint,
            headers=headers,
        )

    dd_key = (settings.dd_api_key or "").strip()
    if dd_key:
        dd_site = (settings.dd_site or "datadoghq.com").strip() or "datadoghq.com"
        return ResolvedOtlpTarget(
            provider="datadog",
            traces_endpoint=f"https://otlp.{dd_site}/v1/traces",
            headers={
                "dd-api-key": dd_key,
                "dd-otlp-source": "datadog",
            },
        )

    return None


def get_current_trace_context() -> dict[str, str]:
    """Return trace_id and span_id hex strings when an active valid span exists."""
    span = trace.get_current_span()
    ctx = span.get_span_context()
    if not ctx or not ctx.is_valid:
        return {}
    return {
        "trace_id": f"{ctx.trace_id:032x}",
        "span_id": f"{ctx.span_id:016x}",
    }


def _should_use_simple_processor(settings: Settings) -> bool:
    """Use synchronous SimpleSpanProcessor on Vercel Serverless so spans flush before freeze."""
    mode = (settings.otel_span_processor or "").strip().lower()
    if mode == "simple":
        return True
    if mode == "batch":
        return False
    return bool(os.environ.get("VERCEL"))


def configure_opentelemetry(
    app: FastAPI,
    settings: Settings,
    *,
    custom_exporter: SpanExporter | None = None,
) -> bool:
    """Instrument FastAPI, psycopg, and urllib when an OTLP target or custom exporter is active."""
    global _GLOBAL_LIBRARIES_INSTRUMENTED

    target = resolve_otlp_target(settings)
    if target is None and custom_exporter is None:
        return False

    resource = Resource.create(
        {
            "service.name": settings.otel_service_name,
            "service.version": settings.app_version,
            "deployment.environment": settings.app_env,
        }
    )
    provider = TracerProvider(resource=resource)

    exporter: SpanExporter = custom_exporter or OTLPSpanExporter(
        endpoint=target.traces_endpoint,  # type: ignore[union-attr]
        headers=target.headers,  # type: ignore[union-attr]
        timeout=2.5,
    )

    if custom_exporter is not None or _should_use_simple_processor(settings):
        provider.add_span_processor(SimpleSpanProcessor(exporter))
    else:
        provider.add_span_processor(
            BatchSpanProcessor(
                exporter,
                schedule_delay_millis=2000,
                export_timeout_millis=2500,
            )
        )

    FastAPIInstrumentor.instrument_app(
        app,
        tracer_provider=provider,
        excluded_urls="health",
    )

    if custom_exporter is None:
        trace.set_tracer_provider(provider)
        if not _GLOBAL_LIBRARIES_INSTRUMENTED:
            PsycopgInstrumentor().instrument()
            URLLibInstrumentor().instrument()
            _GLOBAL_LIBRARIES_INSTRUMENTED = True

    logger.info(
        "OpenTelemetry ativo (provider=%s)",
        target.provider if target else "custom",
    )
    return True
