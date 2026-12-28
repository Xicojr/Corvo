"""Centralized audit logging for user write actions and external API calls."""

from __future__ import annotations

import logging
import re
from typing import Any

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from app.core.config import get_settings
from app.core.telemetry import get_current_trace_context
from app.schemas.activity import (
    ActivityLogListResponse,
    ActivityLogRead,
    ActivityLogSummary,
    ActivitySource,
    ActivityStatus,
)

logger = logging.getLogger(__name__)

_UUID_SEGMENT_RE = re.compile(
    r"/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
)

_WRITE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})

_METHOD_LABELS: dict[str, str] = {
    "POST": "Criação / ação",
    "PUT": "Atualização",
    "PATCH": "Edição",
    "DELETE": "Exclusão",
}


def normalize_api_path(path: str) -> str:
    """Replace UUID path segments with :id so logs group cleanly."""
    cleaned = path.removeprefix("/api") or "/"
    return _UUID_SEGMENT_RE.sub("/:id", cleaned)


def infer_module_from_path(path: str) -> str:
    """Infer logical Corvo module from an API path."""
    normalized = path.removeprefix("/api")
    if normalized.startswith("/finance/investments"):
        return "investments"
    if normalized.startswith("/finance"):
        return "finance"
    if normalized.startswith("/agenda"):
        return "agenda"
    if normalized.startswith("/jobs"):
        return "jobs"
    if normalized.startswith("/assistant"):
        return "assistant"
    if normalized.startswith("/auth"):
        return "auth"
    if normalized.startswith("/dashboard"):
        return "dashboard"
    return "system"


def is_monitored_write_request(method: str, path: str) -> bool:
    """Return True for HTTP write requests that should be audited."""
    if method.upper() not in _WRITE_METHODS:
        return False
    normalized = path.removeprefix("/api")
    return not normalized.startswith("/health")


def build_user_action_summary(method: str, normalized_path: str, status_code: int) -> str:
    """Build a concise human-readable summary for a user write action."""
    verb = _METHOD_LABELS.get(method.upper(), method.upper())
    return f"{verb} em {normalized_path} ({status_code})"


def record_activity_log(
    *,
    source: ActivitySource,
    module: str,
    action: str,
    status: ActivityStatus,
    summary: str,
    method: str | None = None,
    path: str | None = None,
    provider: str | None = None,
    status_code: int | None = None,
    duration_ms: int | None = None,
    metadata: dict[str, Any] | None = None,
    conn: psycopg.Connection | None = None,
) -> None:
    """Persist an audit log entry safely without breaking the caller."""
    sql = """
        insert into public.app_activity_logs (
            source, module, action, method, path, provider,
            status, status_code, duration_ms, summary, metadata
        )
        values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
    """
    enriched_metadata = {**get_current_trace_context(), **(metadata or {})}
    params = (
        source,
        module,
        action,
        method,
        path,
        provider,
        status,
        status_code,
        duration_ms,
        summary[:500],
        Jsonb(enriched_metadata),
    )
    try:
        if conn is not None:
            conn.execute(sql, params)
            return
        with psycopg.connect(get_settings().database_url, autocommit=True) as local_conn:
            local_conn.execute(sql, params)
    except (psycopg.Error, OSError) as exc:
        logger.debug("Falha ao gravar log de atividade (%s): %s", action, exc)


def record_external_api_call(
    *,
    provider: str,
    module: str,
    action: str,
    path: str,
    status: ActivityStatus,
    summary: str,
    method: str = "GET",
    status_code: int | None = None,
    duration_ms: int | None = None,
    metadata: dict[str, Any] | None = None,
    conn: psycopg.Connection | None = None,
) -> None:
    """Convenience helper to audit outbound external API requests."""
    record_activity_log(
        source="external_api",
        module=module,
        action=action,
        method=method,
        path=path,
        provider=provider,
        status=status,
        status_code=status_code,
        duration_ms=duration_ms,
        summary=summary,
        metadata=metadata,
        conn=conn,
    )


def list_activity_logs(
    conn: psycopg.Connection,
    *,
    source: ActivitySource | None = None,
    module: str | None = None,
    status: ActivityStatus | None = None,
    limit: int = 100,
) -> ActivityLogListResponse:
    """Return filtered activity logs and 24-hour rolling summary counters."""
    clauses: list[str] = []
    params: list[Any] = []
    if source is not None:
        clauses.append("source = %s")
        params.append(source)
    if module is not None:
        clauses.append("module = %s")
        params.append(module)
    if status is not None:
        clauses.append("status = %s")
        params.append(status)

    where_sql = f"where {' and '.join(clauses)}" if clauses else ""
    safe_limit = max(1, min(limit, 250))

    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            f"""
            select
                id, source, module, action, method, path, provider,
                status, status_code, duration_ms, summary, metadata, created_at
            from public.app_activity_logs
            {where_sql}
            order by created_at desc
            limit %s
            """,
            (*params, safe_limit),
        )
        rows = cur.fetchall()

        cur.execute(
            """
            select
                count(*)::int as total_24h,
                count(*) filter (where source = 'user_action')::int as user_actions_24h,
                count(*) filter (where source = 'external_api')::int as external_apis_24h,
                count(*) filter (where status = 'error')::int as errors_24h
            from public.app_activity_logs
            where created_at >= now() - interval '24 hours'
            """
        )
        counts = cur.fetchone() or {
            "total_24h": 0,
            "user_actions_24h": 0,
            "external_apis_24h": 0,
            "errors_24h": 0,
        }

    return ActivityLogListResponse(
        items=[ActivityLogRead.model_validate(row) for row in rows],
        summary=ActivityLogSummary.model_validate(counts),
    )
