"""REST endpoint for the unified Finance + Agenda overview dashboard."""

import calendar
from datetime import date, datetime
from typing import Annotated
from zoneinfo import ZoneInfo

import psycopg
from fastapi import APIRouter, Depends

from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.repositories import agenda as agenda_repo
from app.repositories import finance as finance_repo
from app.repositories import jobs as jobs_repo
from app.schemas.dashboard import (
    DashboardOverview,
    FinanceDashboardSection,
    JobsDashboardSection,
)

router = APIRouter(prefix="/dashboard", tags=["dashboard"])

DbConn = Annotated[psycopg.Connection, Depends(get_db)]
AppSettings = Annotated[Settings, Depends(get_settings)]


def _month_bounds(target_date: date) -> tuple[date, date]:
    last_day = calendar.monthrange(target_date.year, target_date.month)[1]
    return target_date.replace(day=1), target_date.replace(day=last_day)


@router.get(
    "/overview",
    response_model=DashboardOverview,
    summary="Resumo geral de Financeiro e Agenda",
)
def get_dashboard_overview(
    conn: DbConn,
    settings: AppSettings,
    reference_date: date | None = None,
) -> DashboardOverview:
    """Return aggregated monthly financial highlights and today/upcoming agenda items."""
    ref_date = reference_date or datetime.now(ZoneInfo(settings.default_timezone)).date()
    month_start, month_end = _month_bounds(ref_date)

    month_summary = finance_repo.get_financial_summary(
        conn,
        start_date=month_start,
        end_date=month_end,
        reference_date=ref_date,
    )
    recent_transactions = finance_repo.list_transactions(
        conn,
        start_date=month_start,
        end_date=month_end,
        reference_date=ref_date,
        limit=5,
        offset=0,
    )
    agenda_section = agenda_repo.get_agenda_dashboard_section(
        conn,
        reference_date=ref_date,
        timezone_name=settings.default_timezone,
        google_calendar_enabled=settings.google_calendar_enabled,
    )
    job_summary = jobs_repo.get_job_summary(conn, reference_date=ref_date)
    followups, recent_active = jobs_repo.get_jobs_dashboard_lists(
        conn,
        reference_date=ref_date,
    )

    return DashboardOverview(
        reference_date=ref_date,
        finance=FinanceDashboardSection(
            month_start=month_start,
            month_end=month_end,
            month_summary=month_summary,
            recent_transactions=recent_transactions,
        ),
        agenda=agenda_section,
        jobs=JobsDashboardSection(
            summary=job_summary,
            upcoming_followups=followups,
            recent_active=recent_active,
        ),
    )
