"""FastAPI application entrypoint."""

import time
from collections.abc import Awaitable, Callable

from fastapi import Depends, FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.activity import router as activity_router
from app.api.agenda import router as agenda_router
from app.api.assistant import router as assistant_router
from app.api.auth import router as auth_router
from app.api.dashboard import router as dashboard_router
from app.api.finance import router as finance_router
from app.api.health import router as health_router
from app.api.jobs import router as jobs_router
from app.api.notifications import cron_router as notifications_cron_router
from app.api.notifications import router as notifications_router
from app.core.auth import require_authenticated
from app.core.config import get_settings
from app.core.errors import DomainError, http_exception_from_domain
from app.core.telemetry import configure_opentelemetry
from app.services.activity_log import (
    build_user_action_summary,
    infer_module_from_path,
    is_monitored_write_request,
    normalize_api_path,
    record_activity_log,
)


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

    @app.middleware("http")
    async def audit_write_requests(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        if not is_monitored_write_request(request.method, request.url.path):
            return await call_next(request)

        started = time.perf_counter()
        normalized_path = normalize_api_path(request.url.path)
        module = infer_module_from_path(request.url.path)
        method = request.method.upper()
        try:
            response = await call_next(request)
        except Exception as exc:
            duration_ms = int((time.perf_counter() - started) * 1000)
            record_activity_log(
                source="user_action",
                module=module,
                action=f"{method} {normalized_path}",
                method=method,
                path=normalized_path,
                status="error",
                status_code=500,
                duration_ms=duration_ms,
                summary=build_user_action_summary(method, normalized_path, 500),
                metadata={"error_type": type(exc).__name__},
            )
            raise

        duration_ms = int((time.perf_counter() - started) * 1000)
        status_code = response.status_code
        record_activity_log(
            source="user_action",
            module=module,
            action=f"{method} {normalized_path}",
            method=method,
            path=normalized_path,
            status="success" if status_code < 400 else "error",
            status_code=status_code,
            duration_ms=duration_ms,
            summary=build_user_action_summary(method, normalized_path, status_code),
        )
        return response

    auth_deps = [Depends(require_authenticated)]
    app.include_router(health_router)
    app.include_router(auth_router)
    app.include_router(finance_router, dependencies=auth_deps)
    app.include_router(agenda_router, dependencies=auth_deps)
    app.include_router(dashboard_router, dependencies=auth_deps)
    app.include_router(jobs_router, dependencies=auth_deps)
    app.include_router(activity_router, dependencies=auth_deps)
    app.include_router(assistant_router, dependencies=auth_deps)
    app.include_router(notifications_router, dependencies=auth_deps)
    app.include_router(notifications_cron_router)
    configure_opentelemetry(app, settings)
    return app


app = create_app()
