"""Pydantic schemas for the unified overview dashboard."""

from datetime import date

from pydantic import BaseModel, Field

from app.schemas.agenda import (
    AgendaEventRead,
    GoogleCalendarStatus,
    MilestoneSummaryRead,
    TaskRead,
)
from app.schemas.finance import FinancialSummary, TransactionRead
from app.schemas.jobs import JobApplicationRead, JobFunnelSummary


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
    milestones: list[MilestoneSummaryRead] = Field(default_factory=list)
    google_calendar: GoogleCalendarStatus


class JobsDashboardSection(BaseModel):
    """Job application funnel summary and upcoming follow-ups for the overview."""

    summary: JobFunnelSummary
    upcoming_followups: list[JobApplicationRead] = []
    recent_active: list[JobApplicationRead] = []


class DashboardOverview(BaseModel):
    """Unified overview combining Finance, Agenda, and Job Tracker highlights."""

    reference_date: date
    finance: FinanceDashboardSection
    agenda: AgendaDashboardSection
    jobs: JobsDashboardSection
