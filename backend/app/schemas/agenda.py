"""Pydantic schemas for agenda events, tasks/routines, and Google Calendar readiness."""

import re
from datetime import date, datetime, time
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.common import normalize_optional_text, normalize_required_text

EventStatus = Literal["scheduled", "completed", "cancelled"]
AgendaSource = Literal["manual", "natural_language", "google_calendar"]
GoogleSyncStatus = Literal["local_only", "pending_sync", "synced", "sync_error"]
RecurrencePattern = Literal["none", "daily", "weekdays", "weekly", "custom_weekly", "monthly"]
WeekdayKey = Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
TaskPriority = Literal["low", "medium", "high", "urgent"]
TaskStatus = Literal["pending", "done"]

WEEKDAY_ORDER: tuple[WeekdayKey, ...] = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
_WEEKDAY_RANK: dict[str, int] = {day: idx for idx, day in enumerate(WEEKDAY_ORDER)}
_HHMM_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")


def _validate_hhmm(value: str, label: str) -> str:
    cleaned = value.strip()
    if not _HHMM_RE.match(cleaned):
        raise ValueError(f"{label} deve estar no formato HH:MM (ex.: 14:00).")
    return cleaned


def normalize_weekdays(days: list[WeekdayKey]) -> list[WeekdayKey]:
    """Deduplicate and sort weekday keys in canonical Mon..Sun order."""
    unique = set(days)
    return sorted(unique, key=lambda day: _WEEKDAY_RANK[day])


def allowed_exception_weekdays(
    pattern: RecurrencePattern,
    recurrence_weekdays: list[WeekdayKey],
) -> set[WeekdayKey]:
    """Return the weekday keys eligible for schedule exceptions under the given pattern."""
    if pattern == "daily":
        return set(WEEKDAY_ORDER)
    if pattern == "weekdays":
        return {"mon", "tue", "wed", "thu", "fri"}
    if pattern == "custom_weekly":
        return set(recurrence_weekdays)
    return set()


def validate_recurrence_config(
    pattern: RecurrencePattern,
    weekdays: list[WeekdayKey],
    exceptions: dict[WeekdayKey, object],
) -> tuple[list[WeekdayKey], dict[WeekdayKey, object]]:
    """Validate and normalize weekday list and per-weekday exceptions."""
    normalized_days = normalize_weekdays(weekdays) if pattern == "custom_weekly" else []
    if pattern == "custom_weekly" and not normalized_days:
        raise ValueError("Selecione ao menos um dia da semana para a recorrência personalizada.")

    if exceptions:
        allowed = allowed_exception_weekdays(pattern, normalized_days)
        if not allowed:
            raise ValueError(
                "Exceções de horário só podem ser adicionadas em rotinas diárias, seg–sex ou de dias específicos."
            )
        invalid_days = [day for day in exceptions if day not in allowed]
        if invalid_days:
            raise ValueError(
                "Há exceções configuradas para dias fora da recorrência ativa da atividade."
            )
    return normalized_days, exceptions


class EventRecurrenceException(BaseModel):
    """Alternate start/end time for a specific weekday of a recurring event."""

    model_config = ConfigDict(extra="forbid")

    start_time: str
    end_time: str

    @field_validator("start_time")
    @classmethod
    def validate_start_time(cls, value: str) -> str:
        return _validate_hhmm(value, "Horário de início da exceção")

    @field_validator("end_time")
    @classmethod
    def validate_end_time(cls, value: str) -> str:
        return _validate_hhmm(value, "Horário de término da exceção")

    @model_validator(mode="after")
    def validate_order(self) -> "EventRecurrenceException":
        if self.end_time < self.start_time:
            raise ValueError("O término da exceção não pode ser anterior ao início.")
        return self


DateExceptionAction = Literal["skip", "reschedule"]
_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _validate_iso_date_str(value: str, label: str) -> str:
    cleaned = value.strip()
    if not _ISO_DATE_RE.match(cleaned):
        raise ValueError(f"{label} deve estar no formato AAAA-MM-DD.")
    try:
        date.fromisoformat(cleaned)
    except ValueError as exc:
        raise ValueError(f"{label} não é uma data válida.") from exc
    return cleaned


def validate_date_exception_keys(
    pattern: RecurrencePattern,
    date_exceptions: dict[str, object],
) -> dict[str, object]:
    """Validate YYYY-MM-DD keys and ensure date exceptions are only set on recurring items."""
    if not date_exceptions:
        return {}
    if pattern == "none":
        raise ValueError(
            "Exceções pontuais por data só podem ser configuradas em rotinas recorrentes."
        )
    for raw_key in date_exceptions:
        _validate_iso_date_str(raw_key, "Data original da exceção")
    return date_exceptions


class EventDateException(BaseModel):
    """Skip or reschedule a single occurrence of a recurring event."""

    model_config = ConfigDict(extra="forbid")

    action: DateExceptionAction
    target_date: str | None = None
    start_time: str | None = None
    end_time: str | None = None

    @field_validator("target_date")
    @classmethod
    def validate_target_date(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _validate_iso_date_str(value, "Nova data da exceção")

    @field_validator("start_time")
    @classmethod
    def validate_start_time(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        return _validate_hhmm(value, "Horário de início da exceção")

    @field_validator("end_time")
    @classmethod
    def validate_end_time(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        return _validate_hhmm(value, "Horário de término da exceção")

    @model_validator(mode="after")
    def validate_action_fields(self) -> "EventDateException":
        if self.action == "skip":
            self.target_date = None
            self.start_time = None
            self.end_time = None
            return self
        if not self.target_date:
            raise ValueError("Informe a nova data ao remarcar uma ocorrência.")
        if self.start_time and self.end_time and self.end_time < self.start_time:
            raise ValueError("O término da exceção não pode ser anterior ao início.")
        return self


class TaskDateException(BaseModel):
    """Skip or reschedule a single occurrence of a recurring task."""

    model_config = ConfigDict(extra="forbid")

    action: DateExceptionAction
    target_date: str | None = None
    due_time: str | None = None

    @field_validator("target_date")
    @classmethod
    def validate_target_date(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _validate_iso_date_str(value, "Nova data da exceção")

    @field_validator("due_time")
    @classmethod
    def validate_due_time(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        return _validate_hhmm(value, "Horário da exceção")

    @model_validator(mode="after")
    def validate_action_fields(self) -> "TaskDateException":
        if self.action == "skip":
            self.target_date = None
            self.due_time = None
            return self
        if not self.target_date:
            raise ValueError("Informe a nova data ao remarcar uma ocorrência.")
        return self


class TaskRecurrenceException(BaseModel):
    """Alternate due time for a specific weekday of a recurring task."""

    model_config = ConfigDict(extra="forbid")

    due_time: str

    @field_validator("due_time")
    @classmethod
    def validate_due_time(cls, value: str) -> str:
        return _validate_hhmm(value, "Horário da exceção")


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
    recurrence_weekdays: list[WeekdayKey] = Field(default_factory=list)
    recurrence_exceptions: dict[WeekdayKey, EventRecurrenceException] = Field(default_factory=dict)
    recurrence_date_exceptions: dict[str, EventDateException] = Field(default_factory=dict)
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
        normalized_days, _ = validate_recurrence_config(
            self.recurrence_pattern,
            self.recurrence_weekdays,
            self.recurrence_exceptions,
        )
        self.recurrence_weekdays = normalized_days
        validate_date_exception_keys(self.recurrence_pattern, self.recurrence_date_exceptions)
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
    recurrence_weekdays: list[WeekdayKey] | None = None
    recurrence_exceptions: dict[WeekdayKey, EventRecurrenceException] | None = None
    recurrence_date_exceptions: dict[str, EventDateException] | None = None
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

    @field_validator("recurrence_weekdays")
    @classmethod
    def validate_recurrence_weekdays(
        cls, value: list[WeekdayKey] | None
    ) -> list[WeekdayKey] | None:
        if value is None:
            raise ValueError("Dias da semana da recorrência não podem ser nulos.")
        return normalize_weekdays(value)

    @field_validator("recurrence_exceptions")
    @classmethod
    def validate_recurrence_exceptions(
        cls, value: dict[WeekdayKey, EventRecurrenceException] | None
    ) -> dict[WeekdayKey, EventRecurrenceException] | None:
        if value is None:
            raise ValueError("Exceções de recorrência não podem ser nulas.")
        return value

    @field_validator("recurrence_date_exceptions")
    @classmethod
    def validate_recurrence_date_exceptions(
        cls, value: dict[str, EventDateException] | None
    ) -> dict[str, EventDateException] | None:
        if value is None:
            raise ValueError("Exceções por data não podem ser nulas.")
        for raw_key in value:
            _validate_iso_date_str(raw_key, "Data original da exceção")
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
    recurrence_weekdays: list[WeekdayKey] = Field(default_factory=list)
    recurrence_exceptions: dict[WeekdayKey, EventRecurrenceException] = Field(default_factory=dict)
    recurrence_date_exceptions: dict[str, EventDateException] = Field(default_factory=dict)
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
    recurrence_weekdays: list[WeekdayKey] = Field(default_factory=list)
    recurrence_exceptions: dict[WeekdayKey, TaskRecurrenceException] = Field(default_factory=dict)
    recurrence_date_exceptions: dict[str, TaskDateException] = Field(default_factory=dict)
    google_calendar_id: str | None = Field(default=None, max_length=255)
    sync_with_google: bool = False

    @model_validator(mode="after")
    def sync_routine_flag(self) -> "TaskCreate":
        if self.recurrence_pattern != "none":
            self.is_routine = True
        normalized_days, _ = validate_recurrence_config(
            self.recurrence_pattern,
            self.recurrence_weekdays,
            self.recurrence_exceptions,
        )
        self.recurrence_weekdays = normalized_days
        validate_date_exception_keys(self.recurrence_pattern, self.recurrence_date_exceptions)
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
    recurrence_weekdays: list[WeekdayKey] | None = None
    recurrence_exceptions: dict[WeekdayKey, TaskRecurrenceException] | None = None
    recurrence_date_exceptions: dict[str, TaskDateException] | None = None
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

    @field_validator("recurrence_weekdays")
    @classmethod
    def validate_recurrence_weekdays(
        cls, value: list[WeekdayKey] | None
    ) -> list[WeekdayKey] | None:
        if value is None:
            raise ValueError("Dias da semana da recorrência não podem ser nulos.")
        return normalize_weekdays(value)

    @field_validator("recurrence_exceptions")
    @classmethod
    def validate_recurrence_exceptions(
        cls, value: dict[WeekdayKey, TaskRecurrenceException] | None
    ) -> dict[WeekdayKey, TaskRecurrenceException] | None:
        if value is None:
            raise ValueError("Exceções de recorrência não podem ser nulas.")
        return value

    @field_validator("recurrence_date_exceptions")
    @classmethod
    def validate_recurrence_date_exceptions(
        cls, value: dict[str, TaskDateException] | None
    ) -> dict[str, TaskDateException] | None:
        if value is None:
            raise ValueError("Exceções por data não podem ser nulas.")
        for raw_key in value:
            _validate_iso_date_str(raw_key, "Data original da exceção")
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
    recurrence_weekdays: list[WeekdayKey] = Field(default_factory=list)
    recurrence_exceptions: dict[WeekdayKey, TaskRecurrenceException] = Field(default_factory=dict)
    recurrence_date_exceptions: dict[str, TaskDateException] = Field(default_factory=dict)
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
