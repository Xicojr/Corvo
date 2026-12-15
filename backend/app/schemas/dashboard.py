"""Pydantic schemas for the unified overview dashboard."""

from datetime import date

from pydantic import BaseModel

from app.schemas.agenda import AgendaEventRead, GoogleCalendarStatus, TaskRead
from app.schemas.finance import FinancialSummary, TransactionRead


class FinanceDashboardSection(BaseModel):
    """Relevant monthly financial highlights for the overview dashboard."""

    month_start: date
    month_end: date
    month_summary: FinancialSummary
    recent_transactions: list[TransactionRead]


class AgendaDashboardSection(BaseModel):
    """Relevant agenda and task highlights for the overview dashboard."""

    today_events: list[AgendaEventRead]
    upcoming_events: list[AgendaEventRead]
    pending_tasks: list[TaskRead]
    stale_unscheduled_tasks: list[TaskRead] = []
    events_today_count: int
    pending_tasks_count: int
    overdue_tasks_count: int
    stale_unscheduled_tasks_count: int = 0
    google_calendar: GoogleCalendarStatus


class DashboardOverview(BaseModel):
    """Unified overview combining Finance and Agenda highlights."""

    reference_date: date
    finance: FinanceDashboardSection
    agenda: AgendaDashboardSection
