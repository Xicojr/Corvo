"""PostgreSQL repository for agenda events, tasks/routines, and Google Calendar status."""

from datetime import date, datetime, time, timedelta
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb

from app.core.errors import BusinessRuleError, NotFoundError
from app.repositories.common import build_update_parts
from app.schemas.agenda import (
    WEEKDAY_ORDER,
    AgendaEventCreate,
    AgendaEventRead,
    AgendaEventUpdate,
    EventOccurrenceUpsert,
    EventStatus,
    GoogleCalendarStatus,
    MilestoneCreate,
    MilestoneDetailRead,
    MilestoneDistributeTopicsRequest,
    MilestoneRescheduleOverdueRequest,
    MilestoneRescheduleOverdueResponse,
    MilestoneStatus,
    MilestoneSummaryRead,
    MilestoneUpdate,
    RecurrencePattern,
    TaskCreate,
    TaskOccurrenceUpsert,
    TaskPriority,
    TaskRead,
    TaskStatus,
    TaskUpdate,
    WeekdayKey,
    validate_recurrence_config,
)
from app.schemas.dashboard import AgendaDashboardSection

_EVENT_UPDATABLE_FIELDS = (
    "title",
    "description",
    "location",
    "starts_at",
    "ends_at",
    "all_day",
    "status",
    "is_routine",
    "recurrence_pattern",
    "recurrence_weekdays",
    "recurrence_exceptions",
    "recurrence_until",
    "milestone_id",
    "notification_mode",
    "custom_notifications",
    "google_calendar_id",
    "sync_status",
)

_TASK_UPDATABLE_FIELDS = (
    "title",
    "notes",
    "due_on",
    "due_time",
    "priority",
    "status",
    "is_routine",
    "recurrence_pattern",
    "recurrence_weekdays",
    "recurrence_exceptions",
    "recurrence_until",
    "milestone_id",
    "notification_mode",
    "custom_notifications",
    "google_calendar_id",
    "sync_status",
)

_EVENT_COLUMNS = """
    id,
    parent_event_id,
    original_occurrence_date,
    is_skipped,
    title,
    description,
    location,
    starts_at,
    ends_at,
    all_day,
    status,
    source,
    is_routine,
    recurrence_pattern,
    recurrence_weekdays,
    recurrence_exceptions,
    recurrence_until,
    milestone_id,
    notification_mode,
    custom_notifications,
    google_calendar_id,
    google_event_id,
    google_etag,
    sync_status,
    last_synced_at,
    created_at,
    updated_at
"""

_TASK_COLUMNS = """
    id,
    parent_task_id,
    original_occurrence_date,
    is_skipped,
    title,
    notes,
    due_on,
    due_time,
    priority,
    status,
    completed_at,
    source,
    is_routine,
    recurrence_pattern,
    recurrence_weekdays,
    recurrence_exceptions,
    recurrence_until,
    milestone_id,
    notification_mode,
    custom_notifications,
    google_calendar_id,
    google_event_id,
    sync_status,
    last_synced_at,
    created_at,
    updated_at
"""


def _serialize_custom_notifications(rules: list[Any] | None) -> list[dict[str, Any]]:
    if not rules:
        return []
    return [
        r.model_dump(mode="json") if hasattr(r, "model_dump") else dict(r)
        for r in rules
    ]


def _weekday_key(target_date: date) -> WeekdayKey:
    return WEEKDAY_ORDER[target_date.weekday()]


def _serialize_exceptions(raw: dict[Any, Any]) -> dict[str, dict[str, Any]]:
    serialized: dict[str, dict[str, Any]] = {}
    for key, value in raw.items():
        if hasattr(value, "model_dump"):
            serialized[str(key)] = value.model_dump(mode="json")
        else:
            serialized[str(key)] = dict(value)
    return serialized


def _recurrence_matches_date(
    anchor_date: date,
    pattern: RecurrencePattern,
    target_date: date,
    recurrence_weekdays: list[WeekdayKey] | tuple[WeekdayKey, ...] = (),
    recurrence_until: date | None = None,
) -> bool:
    """Return True if an item anchored at anchor_date recurs on target_date."""
    if target_date < anchor_date:
        return False
    if recurrence_until is not None and target_date > recurrence_until:
        return False
    if pattern == "none":
        return target_date == anchor_date
    if pattern == "daily":
        return True
    if pattern == "weekdays":
        return target_date.weekday() < 5
    if pattern == "weekly":
        return target_date.weekday() == anchor_date.weekday()
    if pattern == "custom_weekly":
        return _weekday_key(target_date) in recurrence_weekdays
    if pattern == "monthly":
        return target_date.day == anchor_date.day
    return False


def _project_event_for_date(
    event: AgendaEventRead,
    target_date: date,
    tz: ZoneInfo,
) -> AgendaEventRead:
    """Apply weekday exception timing (if any) when projecting a recurring event onto target_date."""
    if event.all_day or event.recurrence_pattern == "none":
        return event
    exc = event.recurrence_exceptions.get(_weekday_key(target_date))
    if exc is None:
        return event
    start_t = time.fromisoformat(exc.start_time)
    end_t = time.fromisoformat(exc.end_time)
    projected_start = datetime.combine(target_date, start_t, tzinfo=tz)
    projected_end = datetime.combine(target_date, end_t, tzinfo=tz)
    return event.model_copy(update={"starts_at": projected_start, "ends_at": projected_end})


def _resolve_initial_sync_fields(
    sync_with_google: bool,
    google_calendar_id: str | None,
) -> tuple[str, str | None]:
    if sync_with_google:
        return "pending_sync", google_calendar_id or "primary"
    return "local_only", google_calendar_id


def create_event(conn: psycopg.Connection, payload: AgendaEventCreate) -> AgendaEventRead:
    """Insert a new agenda event."""
    sync_status, calendar_id = _resolve_initial_sync_fields(
        payload.sync_with_google,
        payload.google_calendar_id,
    )
    query = f"""
        INSERT INTO public.agenda_events (
            title,
            description,
            location,
            starts_at,
            ends_at,
            all_day,
            status,
            source,
            is_routine,
            recurrence_pattern,
            recurrence_weekdays,
            recurrence_exceptions,
            recurrence_until,
            milestone_id,
            notification_mode,
            custom_notifications,
            google_calendar_id,
            sync_status
        )
        VALUES (
            %(title)s,
            %(description)s,
            %(location)s,
            %(starts_at)s,
            %(ends_at)s,
            %(all_day)s,
            %(status)s,
            %(source)s,
            %(is_routine)s,
            %(recurrence_pattern)s,
            %(recurrence_weekdays)s,
            %(recurrence_exceptions)s,
            %(recurrence_until)s,
            %(milestone_id)s,
            %(notification_mode)s,
            %(custom_notifications)s,
            %(google_calendar_id)s,
            %(sync_status)s
        )
        RETURNING {_EVENT_COLUMNS}
    """
    with conn.cursor() as cur:
        cur.execute(
            query,
            {
                "title": payload.title,
                "description": payload.description,
                "location": payload.location,
                "starts_at": payload.starts_at,
                "ends_at": payload.ends_at,
                "all_day": payload.all_day,
                "status": payload.status,
                "source": payload.source,
                "is_routine": payload.is_routine,
                "recurrence_pattern": payload.recurrence_pattern,
                "recurrence_weekdays": list(payload.recurrence_weekdays),
                "recurrence_exceptions": Jsonb(
                    _serialize_exceptions(payload.recurrence_exceptions)
                ),
                "recurrence_until": payload.recurrence_until,
                "milestone_id": payload.milestone_id,
                "notification_mode": payload.notification_mode,
                "custom_notifications": Jsonb(
                    _serialize_custom_notifications(payload.custom_notifications)
                ),
                "google_calendar_id": calendar_id,
                "sync_status": sync_status,
            },
        )
        row = cur.fetchone()
    assert row is not None
    return AgendaEventRead.model_validate(row)


def list_events(
    conn: psycopg.Connection,
    *,
    status: EventStatus | None = None,
    is_routine: bool | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    timezone_name: str = "America/Sao_Paulo",
    limit: int = 100,
    offset: int = 0,
) -> list[AgendaEventRead]:
    """List agenda events ordered chronologically, including active recurring routines."""
    if start_date is not None and end_date is not None and start_date > end_date:
        raise BusinessRuleError("A data inicial não pode ser posterior à data final.")

    conditions: list[sql.Composable] = []
    params: dict[str, Any] = {
        "tz": timezone_name,
        "limit": limit,
        "offset": offset,
    }

    if status is not None:
        conditions.append(sql.SQL("status = %(status)s"))
        params["status"] = status
    if is_routine is not None:
        conditions.append(sql.SQL("is_routine = %(is_routine)s"))
        params["is_routine"] = is_routine
    if start_date is not None:
        conditions.append(
            sql.SQL(
                "(recurrence_pattern != 'none' OR (ends_at AT TIME ZONE %(tz)s)::date >= %(start_date)s OR (parent_event_id IS NOT NULL AND original_occurrence_date >= %(start_date)s))"
            )
        )
        params["start_date"] = start_date
    if end_date is not None:
        conditions.append(
            sql.SQL(
                "((starts_at AT TIME ZONE %(tz)s)::date <= %(end_date)s OR (parent_event_id IS NOT NULL AND original_occurrence_date <= %(end_date)s))"
            )
        )
        params["end_date"] = end_date

    where_clause = (
        sql.SQL(" WHERE ") + sql.SQL(" AND ").join(conditions)
        if conditions
        else sql.SQL("")
    )
    query = (
        sql.SQL(f"SELECT {_EVENT_COLUMNS} FROM public.agenda_events")
        + where_clause
        + sql.SQL(" ORDER BY starts_at ASC, created_at ASC LIMIT %(limit)s OFFSET %(offset)s")
    )

    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()
    return [AgendaEventRead.model_validate(row) for row in rows]


def get_event(conn: psycopg.Connection, event_id: UUID) -> AgendaEventRead:
    """Fetch an agenda event by ID or raise NotFoundError."""
    with conn.cursor() as cur:
        cur.execute(
            f"SELECT {_EVENT_COLUMNS} FROM public.agenda_events WHERE id = %s",
            (event_id,),
        )
        row = cur.fetchone()
    if row is None:
        raise NotFoundError("Compromisso não encontrado.")
    return AgendaEventRead.model_validate(row)


def update_event(
    conn: psycopg.Connection,
    event_id: UUID,
    payload: AgendaEventUpdate,
) -> AgendaEventRead:
    """Partially update an agenda event and validate resulting time range."""
    existing = get_event(conn, event_id)
    assignments, params = build_update_parts(payload, _EVENT_UPDATABLE_FIELDS)
    if not assignments:
        return existing

    new_starts_at = params.get("starts_at", existing.starts_at)
    new_ends_at = params.get("ends_at", existing.ends_at)
    if new_ends_at < new_starts_at:
        raise BusinessRuleError("O término do compromisso não pode ser anterior ao início.")

    if (
        "recurrence_pattern" in params
        and params["recurrence_pattern"] != "none"
        and "is_routine" not in params
    ):
        assignments.append(sql.SQL("is_routine = TRUE"))

    final_pattern: RecurrencePattern = params.get(
        "recurrence_pattern", existing.recurrence_pattern
    )
    final_weekdays: list[WeekdayKey] = (
        params["recurrence_weekdays"]
        if "recurrence_weekdays" in params
        else ([] if final_pattern != "custom_weekly" else list(existing.recurrence_weekdays))
    )
    final_exceptions: dict[WeekdayKey, Any] = (
        params["recurrence_exceptions"]
        if "recurrence_exceptions" in params
        else ({} if final_pattern == "none" else dict(existing.recurrence_exceptions))
    )

    try:
        normalized_days, _ = validate_recurrence_config(
            final_pattern,
            final_weekdays,
            final_exceptions,
        )
    except ValueError as exc:
        raise BusinessRuleError(str(exc)) from exc

    if "recurrence_weekdays" in params:
        params["recurrence_weekdays"] = normalized_days
    elif final_pattern != "custom_weekly" and existing.recurrence_weekdays:
        assignments.append(sql.SQL("recurrence_weekdays = %(recurrence_weekdays)s"))
        params["recurrence_weekdays"] = []

    if "recurrence_exceptions" in params:
        params["recurrence_exceptions"] = Jsonb(
            _serialize_exceptions(params["recurrence_exceptions"])
        )
    elif final_pattern == "none" and existing.recurrence_exceptions:
        assignments.append(sql.SQL("recurrence_exceptions = %(recurrence_exceptions)s"))
        params["recurrence_exceptions"] = Jsonb({})

    if "custom_notifications" in params:
        params["custom_notifications"] = Jsonb(
            _serialize_custom_notifications(params["custom_notifications"])
        )

    # Mark previously synced events as pending_sync when core fields change.
    if (
        existing.google_event_id is not None
        and "sync_status" not in params
        and any(
            field in params
            for field in ("title", "description", "location", "starts_at", "ends_at", "all_day", "status")
        )
    ):
        assignments.append(sql.SQL("sync_status = 'pending_sync'"))

    params["event_id"] = event_id
    query = (
        sql.SQL("UPDATE public.agenda_events SET ")
        + sql.SQL(", ").join(assignments)
        + sql.SQL(f" WHERE id = %(event_id)s RETURNING {_EVENT_COLUMNS}")
    )

    with conn.cursor() as cur:
        cur.execute(query, params)
        row = cur.fetchone()
    assert row is not None
    return AgendaEventRead.model_validate(row)


def delete_event(conn: psycopg.Connection, event_id: UUID) -> None:
    """Delete an agenda event by ID or raise NotFoundError."""
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.agenda_events WHERE id = %s RETURNING id",
            (event_id,),
        )
        deleted = cur.fetchone()
    if deleted is None:
        raise NotFoundError("Compromisso não encontrado.")


def upsert_event_occurrence(
    conn: psycopg.Connection,
    *,
    parent_event_id: UUID,
    occurrence_date: date,
    payload: EventOccurrenceUpsert,
    timezone_name: str = "America/Sao_Paulo",
) -> AgendaEventRead:
    """Materialize or update a single dated occurrence of a recurring event."""
    master = get_event(conn, parent_event_id)
    if master.parent_event_id is not None:
        master = get_event(conn, master.parent_event_id)
    if master.recurrence_pattern == "none":
        raise BusinessRuleError(
            "Somente rotinas recorrentes suportam instâncias individuais por data."
        )

    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT {_EVENT_COLUMNS}
            FROM public.agenda_events
            WHERE parent_event_id = %(parent_id)s
              AND original_occurrence_date = %(occ_date)s
            """,
            {"parent_id": master.id, "occ_date": occurrence_date},
        )
        existing_row = cur.fetchone()

    fields_set = payload.model_fields_set

    if existing_row is not None:
        existing = AgendaEventRead.model_validate(existing_row)
        next_title = payload.title if "title" in fields_set and payload.title else existing.title
        next_desc = payload.description if "description" in fields_set else existing.description
        next_loc = payload.location if "location" in fields_set else existing.location
        next_starts = (
            payload.starts_at
            if "starts_at" in fields_set and payload.starts_at is not None
            else existing.starts_at
        )
        next_ends = (
            payload.ends_at
            if "ends_at" in fields_set and payload.ends_at is not None
            else existing.ends_at
        )
        next_all_day = (
            payload.all_day
            if "all_day" in fields_set and payload.all_day is not None
            else existing.all_day
        )
        next_status = (
            payload.status
            if "status" in fields_set and payload.status is not None
            else existing.status
        )
        next_skipped = (
            payload.is_skipped
            if "is_skipped" in fields_set and payload.is_skipped is not None
            else existing.is_skipped
        )
        if next_ends < next_starts:
            raise BusinessRuleError("O término do compromisso não pode ser anterior ao início.")

        with conn.cursor() as cur:
            cur.execute(
                f"""
                UPDATE public.agenda_events
                SET title = %(title)s,
                    description = %(description)s,
                    location = %(location)s,
                    starts_at = %(starts_at)s,
                    ends_at = %(ends_at)s,
                    all_day = %(all_day)s,
                    status = %(status)s,
                    is_skipped = %(is_skipped)s
                WHERE id = %(id)s
                RETURNING {_EVENT_COLUMNS}
                """,
                {
                    "id": existing.id,
                    "title": next_title,
                    "description": next_desc,
                    "location": next_loc,
                    "starts_at": next_starts,
                    "ends_at": next_ends,
                    "all_day": next_all_day,
                    "status": next_status,
                    "is_skipped": next_skipped,
                },
            )
            row = cur.fetchone()
        assert row is not None
        return AgendaEventRead.model_validate(row)

    tz = ZoneInfo(timezone_name)
    projected = _project_event_for_date(master, occurrence_date, tz)
    if projected.starts_at.astimezone(tz).date() != occurrence_date:
        start_t = projected.starts_at.astimezone(tz).time()
        end_t = projected.ends_at.astimezone(tz).time()
        default_starts = datetime.combine(occurrence_date, start_t, tzinfo=tz)
        default_ends = datetime.combine(occurrence_date, end_t, tzinfo=tz)
    else:
        default_starts = projected.starts_at
        default_ends = projected.ends_at

    next_title = payload.title if "title" in fields_set and payload.title else master.title
    next_desc = payload.description if "description" in fields_set else master.description
    next_loc = payload.location if "location" in fields_set else master.location
    next_starts = (
        payload.starts_at
        if "starts_at" in fields_set and payload.starts_at is not None
        else default_starts
    )
    next_ends = (
        payload.ends_at
        if "ends_at" in fields_set and payload.ends_at is not None
        else default_ends
    )
    next_all_day = (
        payload.all_day
        if "all_day" in fields_set and payload.all_day is not None
        else master.all_day
    )
    next_status = (
        payload.status
        if "status" in fields_set and payload.status is not None
        else "scheduled"
    )
    next_skipped = (
        payload.is_skipped
        if "is_skipped" in fields_set and payload.is_skipped is not None
        else False
    )
    if next_ends < next_starts:
        raise BusinessRuleError("O término do compromisso não pode ser anterior ao início.")

    with conn.cursor() as cur:
        cur.execute(
            f"""
            INSERT INTO public.agenda_events (
                parent_event_id,
                original_occurrence_date,
                is_skipped,
                title,
                description,
                location,
                starts_at,
                ends_at,
                all_day,
                status,
                source,
                is_routine,
                recurrence_pattern,
                recurrence_weekdays,
                recurrence_exceptions,
                milestone_id,
                google_calendar_id,
                sync_status
            )
            VALUES (
                %(parent_event_id)s,
                %(original_occurrence_date)s,
                %(is_skipped)s,
                %(title)s,
                %(description)s,
                %(location)s,
                %(starts_at)s,
                %(ends_at)s,
                %(all_day)s,
                %(status)s,
                %(source)s,
                TRUE,
                'none',
                '{{}}'::text[],
                '{{}}'::jsonb,
                %(milestone_id)s,
                %(google_calendar_id)s,
                'local_only'
            )
            RETURNING {_EVENT_COLUMNS}
            """,
            {
                "parent_event_id": master.id,
                "original_occurrence_date": occurrence_date,
                "is_skipped": next_skipped,
                "title": next_title,
                "description": next_desc,
                "location": next_loc,
                "starts_at": next_starts,
                "ends_at": next_ends,
                "all_day": next_all_day,
                "status": next_status,
                "source": master.source,
                "milestone_id": master.milestone_id,
                "google_calendar_id": master.google_calendar_id,
            },
        )
        row = cur.fetchone()
    assert row is not None
    return AgendaEventRead.model_validate(row)


def create_task(conn: psycopg.Connection, payload: TaskCreate) -> TaskRead:
    """Insert a new task or routine item."""
    sync_status, calendar_id = _resolve_initial_sync_fields(
        payload.sync_with_google,
        payload.google_calendar_id,
    )
    query = f"""
        INSERT INTO public.tasks (
            title,
            notes,
            due_on,
            due_time,
            priority,
            source,
            is_routine,
            recurrence_pattern,
            recurrence_weekdays,
            recurrence_exceptions,
            recurrence_until,
            milestone_id,
            notification_mode,
            custom_notifications,
            google_calendar_id,
            sync_status
        )
        VALUES (
            %(title)s,
            %(notes)s,
            %(due_on)s,
            %(due_time)s,
            %(priority)s,
            %(source)s,
            %(is_routine)s,
            %(recurrence_pattern)s,
            %(recurrence_weekdays)s,
            %(recurrence_exceptions)s,
            %(recurrence_until)s,
            %(milestone_id)s,
            %(notification_mode)s,
            %(custom_notifications)s,
            %(google_calendar_id)s,
            %(sync_status)s
        )
        RETURNING {_TASK_COLUMNS}
    """
    with conn.cursor() as cur:
        cur.execute(
            query,
            {
                "title": payload.title,
                "notes": payload.notes,
                "due_on": payload.due_on,
                "due_time": payload.due_time,
                "priority": payload.priority,
                "source": payload.source,
                "is_routine": payload.is_routine,
                "recurrence_pattern": payload.recurrence_pattern,
                "recurrence_weekdays": list(payload.recurrence_weekdays),
                "recurrence_exceptions": Jsonb(
                    _serialize_exceptions(payload.recurrence_exceptions)
                ),
                "recurrence_until": payload.recurrence_until,
                "milestone_id": payload.milestone_id,
                "notification_mode": payload.notification_mode,
                "custom_notifications": Jsonb(
                    _serialize_custom_notifications(payload.custom_notifications)
                ),
                "google_calendar_id": calendar_id,
                "sync_status": sync_status,
            },
        )
        row = cur.fetchone()
    assert row is not None
    return TaskRead.model_validate(row)


def list_tasks(
    conn: psycopg.Connection,
    *,
    status: TaskStatus | None = None,
    priority: TaskPriority | None = None,
    is_routine: bool | None = None,
    due_before: date | None = None,
    limit: int = 100,
    offset: int = 0,
) -> list[TaskRead]:
    """List tasks ordered by status, due date, and priority."""
    conditions: list[sql.Composable] = []
    params: dict[str, Any] = {"limit": limit, "offset": offset}

    if status is not None:
        conditions.append(sql.SQL("status = %(status)s"))
        params["status"] = status
    if priority is not None:
        conditions.append(sql.SQL("priority = %(priority)s"))
        params["priority"] = priority
    if is_routine is not None:
        conditions.append(sql.SQL("is_routine = %(is_routine)s"))
        params["is_routine"] = is_routine
    if due_before is not None:
        conditions.append(sql.SQL("due_on IS NOT NULL AND due_on <= %(due_before)s"))
        params["due_before"] = due_before

    where_clause = (
        sql.SQL(" WHERE ") + sql.SQL(" AND ").join(conditions)
        if conditions
        else sql.SQL("")
    )
    query = (
        sql.SQL(f"SELECT {_TASK_COLUMNS} FROM public.tasks")
        + where_clause
        + sql.SQL(
            """
            ORDER BY
                CASE status WHEN 'pending' THEN 0 ELSE 1 END,
                due_on ASC NULLS LAST,
                due_time ASC NULLS LAST,
                CASE priority
                    WHEN 'urgent' THEN 0
                    WHEN 'high' THEN 1
                    WHEN 'medium' THEN 2
                    ELSE 3
                END,
                created_at DESC
            LIMIT %(limit)s OFFSET %(offset)s
            """
        )
    )

    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()
    return [TaskRead.model_validate(row) for row in rows]


def get_task(conn: psycopg.Connection, task_id: UUID) -> TaskRead:
    """Fetch a task by ID or raise NotFoundError."""
    with conn.cursor() as cur:
        cur.execute(
            f"SELECT {_TASK_COLUMNS} FROM public.tasks WHERE id = %s",
            (task_id,),
        )
        row = cur.fetchone()
    if row is None:
        raise NotFoundError("Tarefa não encontrada.")
    return TaskRead.model_validate(row)


def update_task(
    conn: psycopg.Connection,
    task_id: UUID,
    payload: TaskUpdate,
) -> TaskRead:
    """Partially update a task, maintaining completed_at when status changes."""
    existing = get_task(conn, task_id)
    assignments, params = build_update_parts(payload, _TASK_UPDATABLE_FIELDS)
    if not assignments:
        return existing

    if (
        "recurrence_pattern" in params
        and params["recurrence_pattern"] != "none"
        and "is_routine" not in params
    ):
        assignments.append(sql.SQL("is_routine = TRUE"))

    final_pattern: RecurrencePattern = params.get(
        "recurrence_pattern", existing.recurrence_pattern
    )
    final_weekdays: list[WeekdayKey] = (
        params["recurrence_weekdays"]
        if "recurrence_weekdays" in params
        else ([] if final_pattern != "custom_weekly" else list(existing.recurrence_weekdays))
    )
    final_exceptions: dict[WeekdayKey, Any] = (
        params["recurrence_exceptions"]
        if "recurrence_exceptions" in params
        else ({} if final_pattern == "none" else dict(existing.recurrence_exceptions))
    )

    try:
        normalized_days, _ = validate_recurrence_config(
            final_pattern,
            final_weekdays,
            final_exceptions,
        )
    except ValueError as exc:
        raise BusinessRuleError(str(exc)) from exc

    if "recurrence_weekdays" in params:
        params["recurrence_weekdays"] = normalized_days
    elif final_pattern != "custom_weekly" and existing.recurrence_weekdays:
        assignments.append(sql.SQL("recurrence_weekdays = %(recurrence_weekdays)s"))
        params["recurrence_weekdays"] = []

    if "recurrence_exceptions" in params:
        params["recurrence_exceptions"] = Jsonb(
            _serialize_exceptions(params["recurrence_exceptions"])
        )
    elif final_pattern == "none" and existing.recurrence_exceptions:
        assignments.append(sql.SQL("recurrence_exceptions = %(recurrence_exceptions)s"))
        params["recurrence_exceptions"] = Jsonb({})

    if "custom_notifications" in params:
        params["custom_notifications"] = Jsonb(
            _serialize_custom_notifications(params["custom_notifications"])
        )

    if "status" in params:
        if params["status"] == "done":
            assignments.append(sql.SQL("completed_at = COALESCE(completed_at, now())"))
        else:
            assignments.append(sql.SQL("completed_at = NULL"))

    params["task_id"] = task_id
    query = (
        sql.SQL("UPDATE public.tasks SET ")
        + sql.SQL(", ").join(assignments)
        + sql.SQL(f" WHERE id = %(task_id)s RETURNING {_TASK_COLUMNS}")
    )

    with conn.cursor() as cur:
        cur.execute(query, params)
        row = cur.fetchone()
    assert row is not None
    return TaskRead.model_validate(row)


def delete_task(conn: psycopg.Connection, task_id: UUID) -> None:
    """Delete a task by ID or raise NotFoundError."""
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.tasks WHERE id = %s RETURNING id",
            (task_id,),
        )
        deleted = cur.fetchone()
    if deleted is None:
        raise NotFoundError("Tarefa não encontrada.")


def upsert_task_occurrence(
    conn: psycopg.Connection,
    *,
    parent_task_id: UUID,
    occurrence_date: date,
    payload: TaskOccurrenceUpsert,
) -> TaskRead:
    """Materialize or update a single dated occurrence of a recurring task."""
    master = get_task(conn, parent_task_id)
    if master.parent_task_id is not None:
        master = get_task(conn, master.parent_task_id)
    if master.recurrence_pattern == "none":
        raise BusinessRuleError(
            "Somente tarefas recorrentes suportam instâncias individuais por data."
        )

    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT {_TASK_COLUMNS}
            FROM public.tasks
            WHERE parent_task_id = %(parent_id)s
              AND original_occurrence_date = %(occ_date)s
            """,
            {"parent_id": master.id, "occ_date": occurrence_date},
        )
        existing_row = cur.fetchone()

    fields_set = payload.model_fields_set

    if existing_row is not None:
        existing = TaskRead.model_validate(existing_row)
        next_title = payload.title if "title" in fields_set and payload.title else existing.title
        next_notes = payload.notes if "notes" in fields_set else existing.notes
        next_due_on = payload.due_on if "due_on" in fields_set else existing.due_on
        next_due_time = payload.due_time if "due_time" in fields_set else existing.due_time
        next_priority = (
            payload.priority
            if "priority" in fields_set and payload.priority is not None
            else existing.priority
        )
        next_status = (
            payload.status
            if "status" in fields_set and payload.status is not None
            else existing.status
        )
        next_skipped = (
            payload.is_skipped
            if "is_skipped" in fields_set and payload.is_skipped is not None
            else existing.is_skipped
        )
        completed_sql = (
            "COALESCE(completed_at, now())" if next_status == "done" else "NULL"
        )
        with conn.cursor() as cur:
            cur.execute(
                f"""
                UPDATE public.tasks
                SET title = %(title)s,
                    notes = %(notes)s,
                    due_on = %(due_on)s,
                    due_time = %(due_time)s,
                    priority = %(priority)s,
                    status = %(status)s,
                    completed_at = {completed_sql},
                    is_skipped = %(is_skipped)s
                WHERE id = %(id)s
                RETURNING {_TASK_COLUMNS}
                """,
                {
                    "id": existing.id,
                    "title": next_title,
                    "notes": next_notes,
                    "due_on": next_due_on,
                    "due_time": next_due_time,
                    "priority": next_priority,
                    "status": next_status,
                    "is_skipped": next_skipped,
                },
            )
            row = cur.fetchone()
        assert row is not None
        return TaskRead.model_validate(row)

    weekday_exc = master.recurrence_exceptions.get(_weekday_key(occurrence_date))
    default_due_time = (
        time.fromisoformat(weekday_exc.due_time)
        if weekday_exc is not None
        else master.due_time
    )

    next_title = payload.title if "title" in fields_set and payload.title else master.title
    next_notes = payload.notes if "notes" in fields_set else master.notes
    next_due_on = (
        payload.due_on
        if "due_on" in fields_set and payload.due_on is not None
        else occurrence_date
    )
    next_due_time = payload.due_time if "due_time" in fields_set else default_due_time
    next_priority = (
        payload.priority
        if "priority" in fields_set and payload.priority is not None
        else master.priority
    )
    next_status = (
        payload.status
        if "status" in fields_set and payload.status is not None
        else "pending"
    )
    next_skipped = (
        payload.is_skipped
        if "is_skipped" in fields_set and payload.is_skipped is not None
        else False
    )
    completed_expr = "now()" if next_status == "done" else "NULL"

    with conn.cursor() as cur:
        cur.execute(
            f"""
            INSERT INTO public.tasks (
                parent_task_id,
                original_occurrence_date,
                is_skipped,
                title,
                notes,
                due_on,
                due_time,
                priority,
                status,
                completed_at,
                source,
                is_routine,
                recurrence_pattern,
                recurrence_weekdays,
                recurrence_exceptions,
                milestone_id,
                google_calendar_id,
                sync_status
            )
            VALUES (
                %(parent_task_id)s,
                %(original_occurrence_date)s,
                %(is_skipped)s,
                %(title)s,
                %(notes)s,
                %(due_on)s,
                %(due_time)s,
                %(priority)s,
                %(status)s,
                {completed_expr},
                %(source)s,
                TRUE,
                'none',
                '{{}}'::text[],
                '{{}}'::jsonb,
                %(milestone_id)s,
                %(google_calendar_id)s,
                'local_only'
            )
            RETURNING {_TASK_COLUMNS}
            """,
            {
                "parent_task_id": master.id,
                "original_occurrence_date": occurrence_date,
                "is_skipped": next_skipped,
                "title": next_title,
                "notes": next_notes,
                "due_on": next_due_on,
                "due_time": next_due_time,
                "priority": next_priority,
                "status": next_status,
                "source": master.source,
                "milestone_id": master.milestone_id,
                "google_calendar_id": master.google_calendar_id,
            },
        )
        row = cur.fetchone()
    assert row is not None
    return TaskRead.model_validate(row)


def get_google_calendar_status(
    conn: psycopg.Connection,
    *,
    google_calendar_enabled: bool = False,
) -> GoogleCalendarStatus:
    """Return Google Calendar readiness and pending sync item counts."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                COUNT(*) FILTER (WHERE sync_status IN ('pending_sync', 'sync_error')) AS pending_events_count,
                COUNT(*) FILTER (WHERE sync_status = 'synced') AS synced_events_count
            FROM public.agenda_events
            """
        )
        event_counts = cur.fetchone() or {}
        cur.execute(
            """
            SELECT
                COUNT(*) FILTER (WHERE sync_status IN ('pending_sync', 'sync_error')) AS pending_tasks_count
            FROM public.tasks
            """
        )
        task_counts = cur.fetchone() or {}

    return GoogleCalendarStatus(
        enabled=google_calendar_enabled,
        configured=False,
        pending_events_count=int(event_counts.get("pending_events_count") or 0),
        pending_tasks_count=int(task_counts.get("pending_tasks_count") or 0),
        synced_events_count=int(event_counts.get("synced_events_count") or 0),
    )


def get_agenda_dashboard_section(
    conn: psycopg.Connection,
    *,
    reference_date: date,
    timezone_name: str = "America/Sao_Paulo",
    google_calendar_enabled: bool = False,
) -> AgendaDashboardSection:
    """Return today's events, upcoming 7-day events, pending tasks, and counts for the overview."""
    upcoming_end = reference_date + timedelta(days=7)
    tz = ZoneInfo(timezone_name)

    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT {_EVENT_COLUMNS}
            FROM public.agenda_events
            WHERE (
                  recurrence_pattern != 'none'
                  OR (ends_at AT TIME ZONE %(tz)s)::date >= %(ref_date)s
                  OR (parent_event_id IS NOT NULL AND original_occurrence_date >= %(ref_date)s)
              )
              AND (
                  (starts_at AT TIME ZONE %(tz)s)::date <= %(upcoming_end)s
                  OR (parent_event_id IS NOT NULL AND original_occurrence_date <= %(upcoming_end)s)
              )
            ORDER BY starts_at ASC, created_at ASC
            """,
            {
                "tz": timezone_name,
                "ref_date": reference_date,
                "upcoming_end": upcoming_end,
            },
        )
        candidate_rows = cur.fetchall()

        cur.execute(
            f"""
            SELECT {_TASK_COLUMNS}
            FROM public.tasks
            WHERE (status = 'pending' AND is_skipped = FALSE)
               OR (parent_task_id IS NOT NULL AND original_occurrence_date = %(ref_date)s)
            ORDER BY
                due_on ASC NULLS LAST,
                due_time ASC NULLS LAST,
                CASE priority
                    WHEN 'urgent' THEN 0
                    WHEN 'high' THEN 1
                    WHEN 'medium' THEN 2
                    ELSE 3
                END,
                created_at DESC
            """,
            {"ref_date": reference_date},
        )
        candidate_task_rows = cur.fetchall()

        cur.execute(
            f"""
            SELECT {_TASK_COLUMNS}
            FROM public.tasks
            WHERE status = 'pending'
              AND is_skipped = FALSE
              AND due_on IS NULL
              AND created_at <= now() - interval '7 days'
            ORDER BY
                CASE priority
                    WHEN 'urgent' THEN 0
                    WHEN 'high' THEN 1
                    WHEN 'medium' THEN 2
                    ELSE 3
                END,
                created_at ASC
            LIMIT 10
            """
        )
        stale_unscheduled_rows = cur.fetchall()

        cur.execute(
            """
            SELECT
                COUNT(*) FILTER (
                    WHERE status = 'pending'
                      AND is_skipped = FALSE
                      AND due_on IS NULL
                      AND created_at <= now() - interval '7 days'
                ) AS stale_unscheduled_tasks_count
            FROM public.tasks
            """
        )
        task_counts = cur.fetchone() or {}

    candidate_events = [AgendaEventRead.model_validate(row) for row in candidate_rows]
    override_keys: set[tuple[UUID, date]] = {
        (ev.parent_event_id, ev.original_occurrence_date)
        for ev in candidate_events
        if ev.parent_event_id is not None and ev.original_occurrence_date is not None
    }

    today_events: list[AgendaEventRead] = []
    upcoming_events: list[AgendaEventRead] = []
    for event in candidate_events:
        if event.is_skipped or event.status in ("cancelled", "not_done"):
            continue
        start_local = event.starts_at.astimezone(tz).date()
        end_local = event.ends_at.astimezone(tz).date()
        if event.recurrence_pattern == "none":
            if start_local <= reference_date <= end_local:
                today_events.append(event)
            elif event.status == "scheduled" and start_local > reference_date:
                upcoming_events.append(event)
        else:
            if (
                (event.id, reference_date) not in override_keys
                and _recurrence_matches_date(
                    start_local,
                    event.recurrence_pattern,
                    reference_date,
                    event.recurrence_weekdays,
                    event.recurrence_until,
                )
            ):
                today_events.append(_project_event_for_date(event, reference_date, tz))
            elif event.status == "scheduled" and any(
                (event.id, reference_date + timedelta(days=offset)) not in override_keys
                and _recurrence_matches_date(
                    start_local,
                    event.recurrence_pattern,
                    reference_date + timedelta(days=offset),
                    event.recurrence_weekdays,
                    event.recurrence_until,
                )
                for offset in range(1, 8)
            ):
                upcoming_events.append(event)

    candidate_tasks = [TaskRead.model_validate(row) for row in candidate_task_rows]
    task_override_keys: set[tuple[UUID, date]] = {
        (t.parent_task_id, t.original_occurrence_date)
        for t in candidate_tasks
        if t.parent_task_id is not None and t.original_occurrence_date is not None
    }
    priority_rank: dict[str, int] = {"urgent": 0, "high": 1, "medium": 2, "low": 3}

    active_pending_tasks: list[TaskRead] = []
    for task in candidate_tasks:
        if task.status != "pending" or task.is_skipped:
            continue
        if task.recurrence_pattern == "none" or task.due_on is None:
            # Keep far-future or unscheduled milestone checklist items inside the milestone plan
            # so the Today view stays clean on mobile.
            if task.milestone_id is not None and (
                task.due_on is None or task.due_on > upcoming_end
            ):
                continue
            active_pending_tasks.append(task)
        elif (
            (task.id, reference_date) not in task_override_keys
            and _recurrence_matches_date(
                task.due_on,
                task.recurrence_pattern,
                reference_date,
                task.recurrence_weekdays,
                task.recurrence_until,
            )
        ):
            exc = task.recurrence_exceptions.get(_weekday_key(reference_date))
            eff_time = time.fromisoformat(exc.due_time) if exc is not None else task.due_time
            active_pending_tasks.append(
                task.model_copy(update={"due_on": reference_date, "due_time": eff_time})
            )

    active_pending_tasks.sort(
        key=lambda item: (
            item.due_on is None,
            item.due_on or date.max,
            item.due_time is None,
            item.due_time or time.max,
            priority_rank.get(item.priority, 3),
            -item.created_at.timestamp(),
        )
    )

    today_events.sort(key=lambda item: item.starts_at.astimezone(tz).time())
    upcoming_events.sort(key=lambda item: item.starts_at)
    upcoming_events = upcoming_events[:5]
    pending_tasks = active_pending_tasks[:8]
    stale_unscheduled_tasks = [TaskRead.model_validate(row) for row in stale_unscheduled_rows]
    events_today_count = sum(1 for item in today_events if item.status == "scheduled")
    pending_tasks_count = len(active_pending_tasks)
    overdue_tasks_count = sum(
        1
        for item in active_pending_tasks
        if item.due_on is not None and item.due_on < reference_date
    )
    google_status = get_google_calendar_status(
        conn,
        google_calendar_enabled=google_calendar_enabled,
    )
    pinned_milestones = list_milestones(
        conn,
        status="active",
        pinned_only=True,
        reference_date=reference_date,
    )

    return AgendaDashboardSection(
        today_events=today_events,
        upcoming_events=upcoming_events,
        pending_tasks=pending_tasks,
        stale_unscheduled_tasks=stale_unscheduled_tasks,
        events_today_count=events_today_count,
        pending_tasks_count=pending_tasks_count,
        overdue_tasks_count=overdue_tasks_count,
        stale_unscheduled_tasks_count=int(task_counts.get("stale_unscheduled_tasks_count") or 0),
        milestones=pinned_milestones,
        google_calendar=google_status,
    )


_MILESTONE_UPDATABLE_FIELDS = (
    "title",
    "target_date",
    "kind",
    "status",
    "pinned_on_today",
    "notes",
    "notification_mode",
    "custom_notifications",
)

_MILESTONE_COLUMNS = """
    id,
    title,
    target_date,
    kind,
    status,
    pinned_on_today,
    notes,
    notification_mode,
    custom_notifications,
    created_at,
    updated_at
"""


def _build_milestone_summary(
    row: dict[str, Any],
    *,
    tasks: list[TaskRead],
    events: list[AgendaEventRead],
    reference_date: date,
) -> MilestoneSummaryRead:
    """Compute countdown, progress percentage, and next scheduled action for a milestone."""
    # Exclude skipped occurrences and count real plan items (masters/non-recurring tasks & events)
    visible_tasks = [t for t in tasks if not t.is_skipped]
    visible_events = [e for e in events if not e.is_skipped and e.status != "cancelled"]

    total_items = len(visible_tasks) + len(visible_events)
    completed_items = sum(1 for t in visible_tasks if t.status == "done") + sum(
        1 for e in visible_events if e.status == "completed"
    )
    progress_percent = (
        round((completed_items / total_items) * 100) if total_items > 0 else 0
    )

    # Find nearest upcoming/pending action for the compact summary line
    candidates: list[tuple[date, str]] = []
    for t in visible_tasks:
        if t.status != "pending":
            continue
        if t.recurrence_pattern != "none" and t.due_on is not None:
            # Find next occurrence date from reference_date up to target_date (or +14d)
            horizon = min(
                t.recurrence_until or row["target_date"],
                reference_date + timedelta(days=14),
            )
            cursor_day = max(reference_date, t.due_on)
            while cursor_day <= horizon:
                if _recurrence_matches_date(
                    t.due_on,
                    t.recurrence_pattern,
                    cursor_day,
                    t.recurrence_weekdays,
                    t.recurrence_until,
                ):
                    candidates.append((cursor_day, t.title))
                    break
                cursor_day += timedelta(days=1)
        elif t.due_on is not None:
            candidates.append((t.due_on, t.title))
        else:
            candidates.append((date.max, t.title))

    for e in visible_events:
        if e.status != "scheduled":
            continue
        candidates.append((e.starts_at.date(), e.title))

    candidates.sort(key=lambda item: item[0])
    next_title = candidates[0][1] if candidates else None
    next_date = (
        candidates[0][0]
        if candidates and candidates[0][0] != date.max
        else None
    )

    target_dt: date = row["target_date"]
    return MilestoneSummaryRead(
        id=row["id"],
        title=row["title"],
        target_date=target_dt,
        kind=row["kind"],
        status=row["status"],
        pinned_on_today=bool(row["pinned_on_today"]),
        notes=row["notes"],
        notification_mode=row.get("notification_mode", "default"),
        custom_notifications=row.get("custom_notifications") or [],
        days_remaining=(target_dt - reference_date).days,
        total_items=total_items,
        completed_items=completed_items,
        progress_percent=progress_percent,
        next_item_title=next_title,
        next_item_date=next_date,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def create_milestone(
    conn: psycopg.Connection,
    payload: MilestoneCreate,
    *,
    reference_date: date | None = None,
) -> MilestoneSummaryRead:
    """Create a new key date / milestone."""
    ref = reference_date or date.today()
    with conn.cursor() as cur:
        cur.execute(
            f"""
            INSERT INTO public.agenda_milestones (
                title, target_date, kind, pinned_on_today, notes,
                notification_mode, custom_notifications
            )
            VALUES (
                %(title)s, %(target_date)s, %(kind)s, %(pinned_on_today)s, %(notes)s,
                %(notification_mode)s, %(custom_notifications)s
            )
            RETURNING {_MILESTONE_COLUMNS}
            """,
            {
                **payload.model_dump(),
                "custom_notifications": Jsonb(
                    _serialize_custom_notifications(payload.custom_notifications)
                ),
            },
        )
        row = cur.fetchone()
    assert row is not None
    return _build_milestone_summary(row, tasks=[], events=[], reference_date=ref)


def list_milestones(
    conn: psycopg.Connection,
    *,
    status: MilestoneStatus | None = None,
    pinned_only: bool = False,
    reference_date: date | None = None,
) -> list[MilestoneSummaryRead]:
    """List key dates with computed countdown and plan progress."""
    ref = reference_date or date.today()
    conditions: list[sql.Composable] = []
    params: dict[str, Any] = {}
    if status is not None:
        conditions.append(sql.SQL("status = %(status)s"))
        params["status"] = status
    if pinned_only:
        conditions.append(sql.SQL("pinned_on_today = TRUE"))

    where_clause = (
        sql.SQL(" WHERE ") + sql.SQL(" AND ").join(conditions)
        if conditions
        else sql.SQL("")
    )
    query = (
        sql.SQL(f"SELECT {_MILESTONE_COLUMNS} FROM public.agenda_milestones")
        + where_clause
        + sql.SQL(
            """
            ORDER BY
                CASE status WHEN 'active' THEN 0 WHEN 'completed' THEN 1 ELSE 2 END,
                target_date ASC,
                created_at DESC
            """
        )
    )
    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()

    if not rows:
        return []

    milestone_ids = [r["id"] for r in rows]
    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT {_TASK_COLUMNS}
            FROM public.tasks
            WHERE milestone_id = ANY(%(ids)s)
            ORDER BY due_on ASC NULLS LAST, created_at ASC
            """,
            {"ids": milestone_ids},
        )
        all_tasks = [TaskRead.model_validate(r) for r in cur.fetchall()]

        cur.execute(
            f"""
            SELECT {_EVENT_COLUMNS}
            FROM public.agenda_events
            WHERE milestone_id = ANY(%(ids)s)
            ORDER BY starts_at ASC, created_at ASC
            """,
            {"ids": milestone_ids},
        )
        all_events = [AgendaEventRead.model_validate(r) for r in cur.fetchall()]

    tasks_by_ms: dict[UUID, list[TaskRead]] = {mid: [] for mid in milestone_ids}
    for t in all_tasks:
        if t.milestone_id is not None and t.milestone_id in tasks_by_ms:
            tasks_by_ms[t.milestone_id].append(t)

    events_by_ms: dict[UUID, list[AgendaEventRead]] = {mid: [] for mid in milestone_ids}
    for e in all_events:
        if e.milestone_id is not None and e.milestone_id in events_by_ms:
            events_by_ms[e.milestone_id].append(e)

    return [
        _build_milestone_summary(
            r,
            tasks=tasks_by_ms.get(r["id"], []),
            events=events_by_ms.get(r["id"], []),
            reference_date=ref,
        )
        for r in rows
    ]


def get_milestone_detail(
    conn: psycopg.Connection,
    milestone_id: UUID,
    *,
    reference_date: date | None = None,
) -> MilestoneDetailRead:
    """Return a milestone along with all linked tasks and events."""
    ref = reference_date or date.today()
    with conn.cursor() as cur:
        cur.execute(
            f"SELECT {_MILESTONE_COLUMNS} FROM public.agenda_milestones WHERE id = %s",
            (milestone_id,),
        )
        row = cur.fetchone()
    if row is None:
        raise NotFoundError("Data-chave não encontrada.")

    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT {_TASK_COLUMNS}
            FROM public.tasks
            WHERE milestone_id = %s
            ORDER BY
                CASE status WHEN 'pending' THEN 0 WHEN 'done' THEN 1 ELSE 2 END,
                due_on ASC NULLS LAST,
                created_at ASC
            """,
            (milestone_id,),
        )
        tasks = [TaskRead.model_validate(r) for r in cur.fetchall()]

        cur.execute(
            f"""
            SELECT {_EVENT_COLUMNS}
            FROM public.agenda_events
            WHERE milestone_id = %s
            ORDER BY starts_at ASC, created_at ASC
            """,
            (milestone_id,),
        )
        events = [AgendaEventRead.model_validate(r) for r in cur.fetchall()]

    summary = _build_milestone_summary(row, tasks=tasks, events=events, reference_date=ref)
    return MilestoneDetailRead(**summary.model_dump(), tasks=tasks, events=events)


def update_milestone(
    conn: psycopg.Connection,
    milestone_id: UUID,
    payload: MilestoneUpdate,
    *,
    reference_date: date | None = None,
) -> MilestoneSummaryRead:
    """Partially update a key date / milestone."""
    ref = reference_date or date.today()
    detail = get_milestone_detail(conn, milestone_id, reference_date=ref)
    assignments, params = build_update_parts(payload, _MILESTONE_UPDATABLE_FIELDS)
    if not assignments:
        return MilestoneSummaryRead(**detail.model_dump(exclude={"tasks", "events"}))

    if "custom_notifications" in params:
        params["custom_notifications"] = Jsonb(
            _serialize_custom_notifications(params["custom_notifications"])
        )

    params["id"] = milestone_id
    query = (
        sql.SQL("UPDATE public.agenda_milestones SET ")
        + sql.SQL(", ").join(assignments)
        + sql.SQL(f" WHERE id = %(id)s RETURNING {_MILESTONE_COLUMNS}")
    )
    with conn.cursor() as cur:
        cur.execute(query, params)
        row = cur.fetchone()
    assert row is not None
    return _build_milestone_summary(
        row,
        tasks=detail.tasks,
        events=detail.events,
        reference_date=ref,
    )


def delete_milestone(conn: psycopg.Connection, milestone_id: UUID) -> None:
    """Delete a milestone (linked tasks/events remain via ON DELETE SET NULL)."""
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.agenda_milestones WHERE id = %s RETURNING id",
            (milestone_id,),
        )
        deleted = cur.fetchone()
    if deleted is None:
        raise NotFoundError("Data-chave não encontrada.")


def distribute_milestone_topics(
    conn: psycopg.Connection,
    milestone_id: UUID,
    payload: MilestoneDistributeTopicsRequest,
    *,
    reference_date: date | None = None,
) -> list[TaskRead]:
    """Distribute a list of topics chronologically across chosen weekdays up to target_date."""
    ref = reference_date or date.today()
    detail = get_milestone_detail(conn, milestone_id, reference_date=ref)
    start = payload.start_date or ref
    end = detail.target_date
    allowed_days = set(payload.weekdays)

    # Collect eligible dates from start up to target_date (inclusive)
    slots: list[date] = []
    cursor_day = start
    while cursor_day <= end:
        if _weekday_key(cursor_day) in allowed_days:
            slots.append(cursor_day)
        cursor_day += timedelta(days=1)

    if not slots:
        # Fallback to start date (or target_date if start > end)
        slots = [min(start, end)]

    created_tasks: list[TaskRead] = []
    for idx, title in enumerate(payload.titles):
        due_day = slots[idx] if idx < len(slots) else slots[-1]
        task = create_task(
            conn,
            TaskCreate(
                title=title,
                due_on=due_day,
                priority=payload.priority,
                milestone_id=milestone_id,
            ),
        )
        created_tasks.append(task)

    return created_tasks


def reschedule_overdue_milestone_tasks(
    conn: psycopg.Connection,
    milestone_id: UUID,
    payload: MilestoneRescheduleOverdueRequest,
    *,
    reference_date: date | None = None,
) -> MilestoneRescheduleOverdueResponse:
    """Move overdue pending non-recurring tasks of a milestone to upcoming open days up to target_date."""
    ref = reference_date or date.today()
    detail = get_milestone_detail(conn, milestone_id, reference_date=ref)
    start = payload.start_date or ref
    end = detail.target_date
    allowed_days = set(payload.weekdays)

    overdue_tasks = [
        t
        for t in detail.tasks
        if t.status == "pending"
        and not t.is_skipped
        and t.recurrence_pattern == "none"
        and t.due_on is not None
        and t.due_on < start
    ]
    if not overdue_tasks:
        return MilestoneRescheduleOverdueResponse(rescheduled_count=0, tasks=[])

    occupied_dates: set[date] = {
        t.due_on
        for t in detail.tasks
        if t.status == "pending"
        and not t.is_skipped
        and t.due_on is not None
        and t.due_on >= start
    }

    free_slots: list[date] = []
    all_slots: list[date] = []
    cursor_day = start
    while cursor_day <= end:
        if _weekday_key(cursor_day) in allowed_days:
            all_slots.append(cursor_day)
            if cursor_day not in occupied_dates:
                free_slots.append(cursor_day)
        cursor_day += timedelta(days=1)

    if not all_slots:
        all_slots = [max(start, end)]

    # Prefer free days first, then fall back to eligible days before target_date
    slot_pool = free_slots + [d for d in all_slots if d not in free_slots]
    updated_tasks: list[TaskRead] = []
    for idx, task in enumerate(overdue_tasks):
        new_due = slot_pool[idx] if idx < len(slot_pool) else all_slots[-1]
        updated = update_task(conn, task.id, TaskUpdate(due_on=new_due))
        updated_tasks.append(updated)

    return MilestoneRescheduleOverdueResponse(
        rescheduled_count=len(updated_tasks),
        tasks=updated_tasks,
    )
