"""Pydantic schemas for agenda events, tasks/routines, and Google Calendar readiness."""

from datetime import date, datetime, time
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.common import normalize_optional_text, normalize_required_text

EventStatus = Literal["scheduled", "completed", "cancelled"]
AgendaSource = Literal["manual", "natural_language", "google_calendar"]
GoogleSyncStatus = Literal["local_only", "pending_sync", "synced", "sync_error"]
RecurrencePattern = Literal["none", "daily", "weekdays", "weekly", "monthly"]
TaskPriority = Literal["low", "medium", "high"]
TaskStatus = Literal["pending", "done"]


class AgendaEventCreate(BaseModel):
    """Payload to create a calendar appointment/event."""

    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    location: str | None = Field(default=None, max_length=255)
    starts_at: datetime
    ends_at: datetime
    all_day: bool = False
    status: EventStatus = "scheduled"
    source: AgendaSource = "manual"
    is_routine: bool = False
    recurrence_pattern: RecurrencePattern = "none"
    google_calendar_id: str | None = Field(default=None, max_length=255)
    sync_with_google: bool = False

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        return normalize_required_text(value, "Título do compromisso")

    @field_validator("description", "location", "google_calendar_id")
    @classmethod
    def validate_optional_fields(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)

    @model_validator(mode="after")
    def validate_time_range_and_routine(self) -> "AgendaEventCreate":
        if self.ends_at < self.starts_at:
            raise ValueError("O término do compromisso não pode ser anterior ao início.")
        if self.recurrence_pattern != "none":
            self.is_routine = True
        return self


class AgendaEventUpdate(BaseModel):
    """Payload for partial updates to an agenda event."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    location: str | None = Field(default=None, max_length=255)
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    all_day: bool | None = None
    status: EventStatus | None = None
    is_routine: bool | None = None
    recurrence_pattern: RecurrencePattern | None = None
    google_calendar_id: str | None = Field(default=None, max_length=255)
    sync_status: GoogleSyncStatus | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Título do compromisso não pode ser nulo.")
        return normalize_required_text(value, "Título do compromisso")

    @field_validator("description", "location", "google_calendar_id")
    @classmethod
    def validate_optional_fields(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)

    @field_validator("starts_at", "ends_at")
    @classmethod
    def validate_required_datetimes(cls, value: datetime | None) -> datetime | None:
        if value is None:
            raise ValueError("Data/hora do compromisso não pode ser nula.")
        return value

    @field_validator("all_day")
    @classmethod
    def validate_all_day(cls, value: bool | None) -> bool | None:
        if value is None:
            raise ValueError("Campo 'all_day' não pode ser nulo.")
        return value

    @field_validator("status")
    @classmethod
    def validate_status(cls, value: EventStatus | None) -> EventStatus | None:
        if value is None:
            raise ValueError("Status do compromisso não pode ser nulo.")
        return value

    @field_validator("is_routine")
    @classmethod
    def validate_is_routine(cls, value: bool | None) -> bool | None:
        if value is None:
            raise ValueError("Campo 'is_routine' não pode ser nulo.")
        return value

    @field_validator("recurrence_pattern")
    @classmethod
    def validate_recurrence_pattern(
        cls, value: RecurrencePattern | None
    ) -> RecurrencePattern | None:
        if value is None:
            raise ValueError("Recorrência não pode ser nula.")
        return value


class AgendaEventRead(BaseModel):
    """Serialized agenda event returned by the API."""

    id: UUID
    title: str
    description: str | None
    location: str | None
    starts_at: datetime
    ends_at: datetime
    all_day: bool
    status: EventStatus
    source: AgendaSource
    is_routine: bool
    recurrence_pattern: RecurrencePattern
    google_calendar_id: str | None
    google_event_id: str | None
    google_etag: str | None
    sync_status: GoogleSyncStatus
    last_synced_at: datetime | None
    created_at: datetime
    updated_at: datetime


class TaskCreate(BaseModel):
    """Payload to create a task or routine item."""

    title: str = Field(min_length=1, max_length=200)
    notes: str | None = Field(default=None, max_length=2000)
    due_on: date | None = None
    due_time: time | None = None
    priority: TaskPriority = "medium"
    source: AgendaSource = "manual"
    is_routine: bool = False
    recurrence_pattern: RecurrencePattern = "none"
    google_calendar_id: str | None = Field(default=None, max_length=255)
    sync_with_google: bool = False

    @model_validator(mode="after")
    def sync_routine_flag(self) -> "TaskCreate":
        if self.recurrence_pattern != "none":
            self.is_routine = True
        return self

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        return normalize_required_text(value, "Título da tarefa")

    @field_validator("notes", "google_calendar_id")
    @classmethod
    def validate_optional_fields(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)


class TaskUpdate(BaseModel):
    """Payload for partial updates to a task."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    notes: str | None = Field(default=None, max_length=2000)
    due_on: date | None = None
    due_time: time | None = None
    priority: TaskPriority | None = None
    status: TaskStatus | None = None
    is_routine: bool | None = None
    recurrence_pattern: RecurrencePattern | None = None
    google_calendar_id: str | None = Field(default=None, max_length=255)
    sync_status: GoogleSyncStatus | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Título da tarefa não pode ser nulo.")
        return normalize_required_text(value, "Título da tarefa")

    @field_validator("notes", "google_calendar_id")
    @classmethod
    def validate_optional_fields(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)

    @field_validator("priority")
    @classmethod
    def validate_priority(cls, value: TaskPriority | None) -> TaskPriority | None:
        if value is None:
            raise ValueError("Prioridade da tarefa não pode ser nula.")
        return value

    @field_validator("status")
    @classmethod
    def validate_status(cls, value: TaskStatus | None) -> TaskStatus | None:
        if value is None:
            raise ValueError("Status da tarefa não pode ser nulo.")
        return value

    @field_validator("is_routine")
    @classmethod
    def validate_is_routine(cls, value: bool | None) -> bool | None:
        if value is None:
            raise ValueError("Campo 'is_routine' não pode ser nulo.")
        return value

    @field_validator("recurrence_pattern")
    @classmethod
    def validate_recurrence_pattern(
        cls, value: RecurrencePattern | None
    ) -> RecurrencePattern | None:
        if value is None:
            raise ValueError("Recorrência não pode ser nula.")
        return value


class TaskRead(BaseModel):
    """Serialized task returned by the API."""

    id: UUID
    title: str
    notes: str | None
    due_on: date | None
    due_time: time | None
    priority: TaskPriority
    status: TaskStatus
    completed_at: datetime | None
    source: AgendaSource
    is_routine: bool
    recurrence_pattern: RecurrencePattern
    google_calendar_id: str | None
    google_event_id: str | None
    sync_status: GoogleSyncStatus
    last_synced_at: datetime | None
    created_at: datetime
    updated_at: datetime


class GoogleCalendarStatus(BaseModel):
    """Readiness status for future Google Calendar two-way integration."""

    enabled: bool
    configured: bool
    pending_events_count: int
    pending_tasks_count: int
    synced_events_count: int
