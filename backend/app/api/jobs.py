"""REST endpoints for the personal job application tracker."""

from typing import Annotated
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, Query, Response, status

from app.core.db import get_db
from app.repositories import jobs as jobs_repo
from app.schemas.jobs import (
    JobApplicationCreate,
    JobApplicationRead,
    JobApplicationUpdate,
    JobFunnelSummary,
    JobImportRequest,
    JobStatus,
)
from app.services.job_import import fetch_html, parse_job_html

router = APIRouter(prefix="/jobs", tags=["jobs"])

DbConn = Annotated[psycopg.Connection, Depends(get_db)]


@router.get(
    "/summary",
    response_model=JobFunnelSummary,
    summary="Resumo do funil de vagas",
)
def get_job_summary(conn: DbConn) -> JobFunnelSummary:
    """Return aggregated counts across job application funnel stages."""
    return jobs_repo.get_job_summary(conn)


@router.post(
    "/import",
    response_model=JobApplicationRead,
    status_code=status.HTTP_201_CREATED,
    summary="Importa dados da vaga pelo link e salva como 'Salva'",
)
def import_job_from_url(payload: JobImportRequest, conn: DbConn) -> JobApplicationRead:
    """Fetch public job page metadata and create a saved job application."""
    html = fetch_html(payload.url)
    extracted = parse_job_html(html, payload.url)
    create_payload = JobApplicationCreate(
        company=extracted["company"] or "Empresa não identificada",
        role_title=extracted["role_title"] or "",
        url=payload.url,
        location=extracted["location"],
        salary_range=extracted["salary_range"],
        status="saved",
        notes=extracted["notes"],
    )
    return jobs_repo.create_job(conn, create_payload)


@router.post(
    "",
    response_model=JobApplicationRead,
    status_code=status.HTTP_201_CREATED,
    summary="Cria uma vaga acompanhada",
)
def create_job(payload: JobApplicationCreate, conn: DbConn) -> JobApplicationRead:
    """Create a new tracked job application."""
    return jobs_repo.create_job(conn, payload)


@router.get(
    "",
    response_model=list[JobApplicationRead],
    summary="Lista vagas acompanhadas",
)
def list_jobs(
    conn: DbConn,
    status_filter: Annotated[JobStatus | None, Query(alias="status")] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[JobApplicationRead]:
    """List tracked job applications with optional status filtering."""
    return jobs_repo.list_jobs(
        conn,
        status=status_filter,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{job_id}",
    response_model=JobApplicationRead,
    summary="Obtém uma vaga acompanhada",
)
def get_job(job_id: UUID, conn: DbConn) -> JobApplicationRead:
    """Return a single job application by ID."""
    return jobs_repo.get_job(conn, job_id)


@router.patch(
    "/{job_id}",
    response_model=JobApplicationRead,
    summary="Atualiza uma vaga acompanhada",
)
def update_job(
    job_id: UUID,
    payload: JobApplicationUpdate,
    conn: DbConn,
) -> JobApplicationRead:
    """Partially update a tracked job application."""
    return jobs_repo.update_job(conn, job_id, payload)


@router.delete(
    "/{job_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove uma vaga acompanhada",
)
def delete_job(job_id: UUID, conn: DbConn) -> Response:
    """Delete a tracked job application."""
    jobs_repo.delete_job(conn, job_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
