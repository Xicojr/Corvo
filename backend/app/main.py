"""FastAPI application entrypoint."""

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.agenda import router as agenda_router
from app.api.auth import router as auth_router
from app.api.dashboard import router as dashboard_router
from app.api.finance import router as finance_router
from app.api.health import router as health_router
from app.api.jobs import router as jobs_router
from app.core.auth import require_authenticated
from app.core.config import get_settings
from app.core.errors import DomainError, http_exception_from_domain


def create_app() -> FastAPI:
    """Create and configure the FastAPI application instance."""
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_origin_regex=settings.cors_origin_regex,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(DomainError)
    async def domain_error_handler(_request: Request, exc: DomainError) -> JSONResponse:
        http_exc = http_exception_from_domain(exc)
        return JSONResponse(
            status_code=http_exc.status_code,
            content={"detail": http_exc.detail},
        )

    auth_deps = [Depends(require_authenticated)]
    app.include_router(health_router)
    app.include_router(auth_router)
    app.include_router(finance_router, dependencies=auth_deps)
    app.include_router(agenda_router, dependencies=auth_deps)
    app.include_router(dashboard_router, dependencies=auth_deps)
    app.include_router(jobs_router, dependencies=auth_deps)
    return app


app = create_app()
