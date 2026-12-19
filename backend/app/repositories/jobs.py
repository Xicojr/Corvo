"""PostgreSQL repository for job application tracking."""

from datetime import date, timedelta
from typing import Any
from uuid import UUID

import psycopg
from psycopg import sql

from app.core.errors import NotFoundError
from app.repositories.common import build_update_parts
from app.schemas.jobs import (
    JobApplicationCreate,
    JobApplicationRead,
    JobApplicationUpdate,
    JobFunnelSummary,
    JobStatus,
)

_JOB_UPDATABLE_FIELDS = (
    "company",
    "role_title",
    "url",
    "location",
    "salary_range",
    "status",
    "applied_on",
    "next_step_on",
    "notes",
)

_JOB_COLUMNS = """
    id,
    company,
    role_title,
    url,
    location,
    salary_range,
    status,
    applied_on,
    next_step_on,
    notes,
    created_at,
    updated_at
"""


def create_job(conn: psycopg.Connection, payload: JobApplicationCreate) -> JobApplicationRead:
    """Insert a new job application."""
    query = f"""
        INSERT INTO public.job_applications (
            company,
            role_title,
            url,
            location,
            salary_range,
            status,
            applied_on,
            next_step_on,
            notes
        )
        VALUES (
            %(company)s,
            %(role_title)s,
            %(url)s,
            %(location)s,
            %(salary_range)s,
            %(status)s,
            %(applied_on)s,
            %(next_step_on)s,
            %(notes)s
        )
        RETURNING {_JOB_COLUMNS}
    """
    with conn.cursor() as cur:
        cur.execute(query, payload.model_dump())
        row = cur.fetchone()
    assert row is not None
    return JobApplicationRead.model_validate(row)


def list_jobs(
    conn: psycopg.Connection,
    *,
    status: JobStatus | None = None,
    limit: int = 100,
    offset: int = 0,
) -> list[JobApplicationRead]:
    """List job applications ordered by active stage, upcoming follow-up, and recency."""
    conditions: list[sql.Composable] = []
    params: dict[str, Any] = {"limit": limit, "offset": offset}
    if status is not None:
        conditions.append(sql.SQL("status = %(status)s"))
        params["status"] = status

    where_clause = (
        sql.SQL(" WHERE ") + sql.SQL(" AND ").join(conditions)
        if conditions
        else sql.SQL("")
    )
    query = (
        sql.SQL(f"SELECT {_JOB_COLUMNS} FROM public.job_applications")
        + where_clause
        + sql.SQL(
            """
            ORDER BY
                CASE status
                    WHEN 'offer' THEN 0
                    WHEN 'interviewing' THEN 1
                    WHEN 'applied' THEN 2
                    WHEN 'saved' THEN 3
                    WHEN 'rejected' THEN 4
                    ELSE 5
                END,
                next_step_on ASC NULLS LAST,
                updated_at DESC
            LIMIT %(limit)s OFFSET %(offset)s
            """
        )
    )
    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()
    return [JobApplicationRead.model_validate(row) for row in rows]


def get_job(conn: psycopg.Connection, job_id: UUID) -> JobApplicationRead:
    """Fetch a job application by ID or raise NotFoundError."""
    with conn.cursor() as cur:
        cur.execute(
            f"SELECT {_JOB_COLUMNS} FROM public.job_applications WHERE id = %s",
            (job_id,),
        )
        row = cur.fetchone()
    if row is None:
        raise NotFoundError("Vaga não encontrada.")
    return JobApplicationRead.model_validate(row)


def update_job(
    conn: psycopg.Connection,
    job_id: UUID,
    payload: JobApplicationUpdate,
) -> JobApplicationRead:
    """Partially update a job application."""
    existing = get_job(conn, job_id)
    assignments, params = build_update_parts(payload, _JOB_UPDATABLE_FIELDS)
    if not assignments:
        return existing

    assignments.append(sql.SQL("updated_at = now()"))
    params["job_id"] = job_id
    query = (
        sql.SQL("UPDATE public.job_applications SET ")
        + sql.SQL(", ").join(assignments)
        + sql.SQL(f" WHERE id = %(job_id)s RETURNING {_JOB_COLUMNS}")
    )
    with conn.cursor() as cur:
        cur.execute(query, params)
        row = cur.fetchone()
    assert row is not None
    return JobApplicationRead.model_validate(row)


def delete_job(conn: psycopg.Connection, job_id: UUID) -> None:
    """Delete a job application by ID or raise NotFoundError."""
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.job_applications WHERE id = %s RETURNING id",
            (job_id,),
        )
        deleted = cur.fetchone()
    if deleted is None:
        raise NotFoundError("Vaga não encontrada.")


def get_job_summary(
    conn: psycopg.Connection,
    *,
    reference_date: date | None = None,
) -> JobFunnelSummary:
    """Return aggregated funnel counts for job applications."""
    cutoff = (reference_date + timedelta(days=7)) if reference_date else None
    with conn.cursor() as cur:
        if cutoff is not None:
            cur.execute(
                """
                SELECT
                    COUNT(*) AS total,
                    COUNT(*) FILTER (WHERE status = 'saved') AS saved,
                    COUNT(*) FILTER (WHERE status = 'applied') AS applied,
                    COUNT(*) FILTER (WHERE status = 'interviewing') AS interviewing,
                    COUNT(*) FILTER (WHERE status = 'offer') AS offer,
                    COUNT(*) FILTER (WHERE status = 'rejected') AS rejected,
                    COUNT(*) FILTER (WHERE status = 'withdrawn') AS withdrawn,
                    COUNT(*) FILTER (
                        WHERE status IN ('saved', 'applied', 'interviewing', 'offer')
                          AND next_step_on IS NOT NULL
                          AND next_step_on <= %(cutoff)s
                    ) AS upcoming_followups
                FROM public.job_applications
                """,
                {"cutoff": cutoff},
            )
        else:
            cur.execute(
                """
                SELECT
                    COUNT(*) AS total,
                    COUNT(*) FILTER (WHERE status = 'saved') AS saved,
                    COUNT(*) FILTER (WHERE status = 'applied') AS applied,
                    COUNT(*) FILTER (WHERE status = 'interviewing') AS interviewing,
                    COUNT(*) FILTER (WHERE status = 'offer') AS offer,
                    COUNT(*) FILTER (WHERE status = 'rejected') AS rejected,
                    COUNT(*) FILTER (WHERE status = 'withdrawn') AS withdrawn,
                    COUNT(*) FILTER (
                        WHERE status IN ('saved', 'applied', 'interviewing', 'offer')
                          AND next_step_on IS NOT NULL
                          AND next_step_on <= CURRENT_DATE + 7
                    ) AS upcoming_followups
                FROM public.job_applications
                """
            )
        row = cur.fetchone() or {}
    return JobFunnelSummary(
        total=int(row.get("total") or 0),
        saved=int(row.get("saved") or 0),
        applied=int(row.get("applied") or 0),
        interviewing=int(row.get("interviewing") or 0),
        offer=int(row.get("offer") or 0),
        rejected=int(row.get("rejected") or 0),
        withdrawn=int(row.get("withdrawn") or 0),
        upcoming_followups=int(row.get("upcoming_followups") or 0),
    )


def get_jobs_dashboard_lists(
    conn: psycopg.Connection,
    *,
    reference_date: date,
) -> tuple[list[JobApplicationRead], list[JobApplicationRead]]:
    """Return upcoming follow-up jobs (<= ref + 7d) and top active jobs."""
    cutoff = reference_date + timedelta(days=7)
    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT {_JOB_COLUMNS}
            FROM public.job_applications
            WHERE status IN ('saved', 'applied', 'interviewing', 'offer')
              AND next_step_on IS NOT NULL
              AND next_step_on <= %(cutoff)s
            ORDER BY next_step_on ASC, updated_at DESC
            LIMIT 6
            """,
            {"cutoff": cutoff},
        )
        followup_rows = cur.fetchall()

        cur.execute(
            f"""
            SELECT {_JOB_COLUMNS}
            FROM public.job_applications
            WHERE status IN ('saved', 'applied', 'interviewing', 'offer')
            ORDER BY
                CASE status
                    WHEN 'offer' THEN 0
                    WHEN 'interviewing' THEN 1
                    WHEN 'applied' THEN 2
                    ELSE 3
                END,
                updated_at DESC
            LIMIT 4
            """
        )
        active_rows = cur.fetchall()

    return (
        [JobApplicationRead.model_validate(r) for r in followup_rows],
        [JobApplicationRead.model_validate(r) for r in active_rows],
    )
