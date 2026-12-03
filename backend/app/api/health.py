"""Health check endpoint."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.config import Settings, get_settings
from app.core.db import check_database_connection
from app.schemas.health import DatabaseHealthResponse, HealthResponse

router = APIRouter(tags=["health"])


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Verifica a saúde da API",
)
def health_check(
    settings: Annotated[Settings, Depends(get_settings)],
) -> HealthResponse:
    """Return basic service health and environment readiness."""
    return HealthResponse(
        status="ok",
        service=settings.app_name,
        version=settings.app_version,
        environment=settings.app_env,
        database_configured=settings.is_database_configured,
    )


@router.get(
    "/health/db",
    response_model=DatabaseHealthResponse,
    summary="Verifica a conexão com o banco PostgreSQL",
)
def database_health_check(
    settings: Annotated[Settings, Depends(get_settings)],
) -> DatabaseHealthResponse:
    """Verify live PostgreSQL connectivity using DATABASE_URL."""
    if not settings.is_database_configured or settings.database_url is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="DATABASE_URL não configurada.",
        )

    if not check_database_connection(settings.database_url):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Falha ao conectar ao banco PostgreSQL.",
        )

    return DatabaseHealthResponse(status="ok", database="connected")
