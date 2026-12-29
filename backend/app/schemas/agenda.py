"""Pydantic schemas for agenda events, tasks/routines, and Google Calendar readiness."""

import re
from datetime import date, datetime, time
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.common import normalize_optional_text, normalize_required_text

EventStatus = Literal["scheduled", "completed", "not_done", "cancelled"]
AgendaSource = Literal["manual", "natural_language", "google_calendar"]
GoogleSyncStatus = Literal["local_only", "pending_sync", "synced", "sync_error"]
RecurrencePattern = Literal["none", "daily", "weekdays", "weekly", "custom_weekly", "monthly"]
WeekdayKey = Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
TaskPriority = Literal["low", "medium", "high", "urgent"]
TaskStatus = Literal["pending", "done", "not_done"]
MilestoneKind = Literal["training", "study", "project"]
MilestoneStatus = Literal["active", "completed", "archived"]
NotificationMode = Literal["default", "custom", "muted"]
NotificationOffsetUnit = Literal["minutes", "hours", "days", "weeks"]
NotificationAnchor = Literal["before_start", "before_end"]


class CustomNotificationRule(BaseModel):
    """Single customizable notification rule attached to an event, task, or milestone."""

    model_config = ConfigDict(extra="forbid")

    value: int = Field(ge=1, le=365)
    unit: NotificationOffsetUnit
    anchor: NotificationAnchor = "before_start"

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
    recurrence_until: date | None = None
    milestone_id: UUID | None = None
    notification_mode: NotificationMode = "default"
    custom_notifications: list[CustomNotificationRule] = Field(default_factory=list, max_length=10)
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
    recurrence_until: date | None = None
    milestone_id: UUID | None = None
    notification_mode: NotificationMode | None = None
    custom_notifications: list[CustomNotificationRule] | None = Field(default=None, max_length=10)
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


class AgendaEventRead(BaseModel):
    """Serialized agenda event returned by the API."""

    id: UUID
    parent_event_id: UUID | None = None
    original_occurrence_date: date | None = None
    is_skipped: bool = False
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
    recurrence_until: date | None = None
    milestone_id: UUID | None = None
    notification_mode: NotificationMode = "default"
    custom_notifications: list[CustomNotificationRule] = Field(default_factory=list)
    google_calendar_id: str | None
    google_event_id: str | None
    google_etag: str | None
    sync_status: GoogleSyncStatus
    last_synced_at: datetime | None
    created_at: datetime
    updated_at: datetime


class EventOccurrenceUpsert(BaseModel):
    """Payload to materialize or update a single occurrence of a recurring event."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    location: str | None = Field(default=None, max_length=255)
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    all_day: bool | None = None
    status: EventStatus | None = None
    is_skipped: bool | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return normalize_required_text(value, "Título do compromisso")

    @field_validator("description", "location")
    @classmethod
    def validate_optional_fields(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)


class TaskOccurrenceUpsert(BaseModel):
    """Payload to materialize or update a single occurrence of a recurring task."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    notes: str | None = Field(default=None, max_length=2000)
    due_on: date | None = None
    due_time: time | None = None
    priority: TaskPriority | None = None
    status: TaskStatus | None = None
    is_skipped: bool | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return normalize_required_text(value, "Título da tarefa")

    @field_validator("notes")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)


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
    recurrence_until: date | None = None
    milestone_id: UUID | None = None
    notification_mode: NotificationMode = "default"
    custom_notifications: list[CustomNotificationRule] = Field(default_factory=list, max_length=10)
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
    recurrence_until: date | None = None
    milestone_id: UUID | None = None
    notification_mode: NotificationMode | None = None
    custom_notifications: list[CustomNotificationRule] | None = Field(default=None, max_length=10)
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


class TaskRead(BaseModel):
    """Serialized task returned by the API."""

    id: UUID
    parent_task_id: UUID | None = None
    original_occurrence_date: date | None = None
    is_skipped: bool = False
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
    recurrence_until: date | None = None
    milestone_id: UUID | None = None
    notification_mode: NotificationMode = "default"
    custom_notifications: list[CustomNotificationRule] = Field(default_factory=list)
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


class MilestoneCreate(BaseModel):
    """Payload to create a key date / milestone with a countdown and preparation plan."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=160)
    target_date: date
    kind: MilestoneKind = "project"
    pinned_on_today: bool = True
    notes: str | None = Field(default=None, max_length=2000)
    notification_mode: NotificationMode = "default"
    custom_notifications: list[CustomNotificationRule] = Field(default_factory=list, max_length=10)

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        return normalize_required_text(value, "Título da data-chave")

    @field_validator("notes")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)


class MilestoneUpdate(BaseModel):
    """Payload for partial updates to a key date / milestone."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=160)
    target_date: date | None = None
    kind: MilestoneKind | None = None
    status: MilestoneStatus | None = None
    pinned_on_today: bool | None = None
    notes: str | None = Field(default=None, max_length=2000)
    notification_mode: NotificationMode | None = None
    custom_notifications: list[CustomNotificationRule] | None = Field(default=None, max_length=10)

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Título da data-chave não pode ser nulo.")
        return normalize_required_text(value, "Título da data-chave")

    @field_validator("target_date")
    @classmethod
    def validate_target_date(cls, value: date | None) -> date | None:
        if value is None:
            raise ValueError("Data-alvo não pode ser nula.")
        return value

    @field_validator("kind")
    @classmethod
    def validate_kind(cls, value: MilestoneKind | None) -> MilestoneKind | None:
        if value is None:
            raise ValueError("Tipo do marco não pode ser nulo.")
        return value

    @field_validator("status")
    @classmethod
    def validate_status(cls, value: MilestoneStatus | None) -> MilestoneStatus | None:
        if value is None:
            raise ValueError("Status do marco não pode ser nulo.")
        return value

    @field_validator("pinned_on_today")
    @classmethod
    def validate_pinned(cls, value: bool | None) -> bool | None:
        if value is None:
            raise ValueError("Destaque no Hoje não pode ser nulo.")
        return value

    @field_validator("notes")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)


class MilestoneDistributeTopicsRequest(BaseModel):
    """Payload to distribute a list of study/training topics across weekdays up to target_date."""

    model_config = ConfigDict(extra="forbid")

    titles: list[str] = Field(min_length=1, max_length=120)
    start_date: date | None = None
    weekdays: list[WeekdayKey] = Field(
        default_factory=lambda: ["mon", "tue", "wed", "thu", "fri"]
    )
    priority: TaskPriority = "medium"

    @field_validator("titles")
    @classmethod
    def validate_titles(cls, values: list[str]) -> list[str]:
        cleaned = [v.strip() for v in values if v and v.strip()]
        if not cleaned:
            raise ValueError("Informe ao menos um tópico para distribuir no plano.")
        return [v[:200] for v in cleaned]

    @field_validator("weekdays")
    @classmethod
    def validate_weekdays(cls, values: list[WeekdayKey]) -> list[WeekdayKey]:
        normalized = normalize_weekdays(values)
        if not normalized:
            raise ValueError("Selecione ao menos um dia da semana.")
        return normalized


class MilestoneSummaryRead(BaseModel):
    """Serialized key date / milestone with countdown and aggregated plan progress."""

    id: UUID
    title: str
    target_date: date
    kind: MilestoneKind
    status: MilestoneStatus
    pinned_on_today: bool
    notes: str | None
    notification_mode: NotificationMode = "default"
    custom_notifications: list[CustomNotificationRule] = Field(default_factory=list)
    days_remaining: int
    total_items: int = 0
    completed_items: int = 0
    progress_percent: int = 0
    next_item_title: str | None = None
    next_item_date: date | None = None
    created_at: datetime
    updated_at: datetime


class MilestoneDetailRead(MilestoneSummaryRead):
    """Full key date view including all linked tasks and events."""

    tasks: list[TaskRead] = Field(default_factory=list)
    events: list[AgendaEventRead] = Field(default_factory=list)


class MilestoneRescheduleOverdueRequest(BaseModel):
    """Payload to reschedule overdue pending tasks of a milestone onto upcoming days."""

    model_config = ConfigDict(extra="forbid")

    start_date: date | None = None
    weekdays: list[WeekdayKey] = Field(
        default_factory=lambda: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
    )

    @field_validator("weekdays")
    @classmethod
    def validate_weekdays(cls, values: list[WeekdayKey]) -> list[WeekdayKey]:
        normalized = normalize_weekdays(values)
        if not normalized:
            raise ValueError("Selecione ao menos um dia da semana.")
        return normalized


class MilestoneRescheduleOverdueResponse(BaseModel):
    """Result of rescheduling overdue tasks of a milestone."""

    rescheduled_count: int
    tasks: list[TaskRead] = Field(default_factory=list)
