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
    EventStatus,
    GoogleCalendarStatus,
    RecurrencePattern,
    TaskCreate,
    TaskPriority,
    TaskRead,
    TaskStatus,
    TaskUpdate,
    WeekdayKey,
    validate_date_exception_keys,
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
    "recurrence_date_exceptions",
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
    "recurrence_date_exceptions",
    "google_calendar_id",
    "sync_status",
)

_EVENT_COLUMNS = """
    id,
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
    recurrence_date_exceptions,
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
    recurrence_date_exceptions,
    google_calendar_id,
    google_event_id,
    sync_status,
    last_synced_at,
    created_at,
    updated_at
"""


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
) -> bool:
    """Return True if an item anchored at anchor_date recurs on target_date."""
    if target_date < anchor_date:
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
) -> AgendaEventRead | None:
    """Resolve whether a recurring event occurs on target_date, applying date and weekday exceptions."""
    target_iso = target_date.isoformat()
    start_local = event.starts_at.astimezone(tz).date()

    # 1. Check if another occurrence was rescheduled onto target_date
    for date_exc in event.recurrence_date_exceptions.values():
        if date_exc.action == "reschedule" and date_exc.target_date == target_iso:
            if event.all_day:
                return event
            start_t = (
                time.fromisoformat(date_exc.start_time)
                if date_exc.start_time
                else event.starts_at.astimezone(tz).time()
            )
            end_t = (
                time.fromisoformat(date_exc.end_time)
                if date_exc.end_time
                else event.ends_at.astimezone(tz).time()
            )
            return event.model_copy(
                update={
                    "starts_at": datetime.combine(target_date, start_t, tzinfo=tz),
                    "ends_at": datetime.combine(target_date, end_t, tzinfo=tz),
                }
            )

    # 2. Otherwise check standard recurrence rule for target_date
    if not _recurrence_matches_date(
        start_local,
        event.recurrence_pattern,
        target_date,
        event.recurrence_weekdays,
    ):
        return None

    # 3. Check if target_date itself was skipped or moved away
    own_exc = event.recurrence_date_exceptions.get(target_iso)
    if own_exc is not None:
        if own_exc.action == "skip":
            return None
        if own_exc.action == "reschedule" and own_exc.target_date != target_iso:
            return None

    # 4. Apply recurring weekday timing exception if configured
    if event.all_day:
        return event
    weekday_exc = event.recurrence_exceptions.get(_weekday_key(target_date))
    if weekday_exc is None:
        return event
    start_t = time.fromisoformat(weekday_exc.start_time)
    end_t = time.fromisoformat(weekday_exc.end_time)
    return event.model_copy(
        update={
            "starts_at": datetime.combine(target_date, start_t, tzinfo=tz),
            "ends_at": datetime.combine(target_date, end_t, tzinfo=tz),
        }
    )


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
            recurrence_date_exceptions,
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
            %(recurrence_date_exceptions)s,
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
                "recurrence_date_exceptions": Jsonb(
                    _serialize_exceptions(payload.recurrence_date_exceptions)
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
                "(recurrence_pattern != 'none' OR (ends_at AT TIME ZONE %(tz)s)::date >= %(start_date)s)"
            )
        )
        params["start_date"] = start_date
    if end_date is not None:
        conditions.append(sql.SQL("(starts_at AT TIME ZONE %(tz)s)::date <= %(end_date)s"))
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
    final_date_exceptions: dict[str, Any] = (
        params["recurrence_date_exceptions"]
        if "recurrence_date_exceptions" in params
        else ({} if final_pattern == "none" else dict(existing.recurrence_date_exceptions))
    )

    try:
        normalized_days, _ = validate_recurrence_config(
            final_pattern,
            final_weekdays,
            final_exceptions,
        )
        validate_date_exception_keys(final_pattern, final_date_exceptions)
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

    if "recurrence_date_exceptions" in params:
        params["recurrence_date_exceptions"] = Jsonb(
            _serialize_exceptions(params["recurrence_date_exceptions"])
        )
    elif final_pattern == "none" and existing.recurrence_date_exceptions:
        assignments.append(
            sql.SQL("recurrence_date_exceptions = %(recurrence_date_exceptions)s")
        )
        params["recurrence_date_exceptions"] = Jsonb({})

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
            recurrence_date_exceptions,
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
            %(recurrence_date_exceptions)s,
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
                "recurrence_date_exceptions": Jsonb(
                    _serialize_exceptions(payload.recurrence_date_exceptions)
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
    final_date_exceptions: dict[str, Any] = (
        params["recurrence_date_exceptions"]
        if "recurrence_date_exceptions" in params
        else ({} if final_pattern == "none" else dict(existing.recurrence_date_exceptions))
    )

    try:
        normalized_days, _ = validate_recurrence_config(
            final_pattern,
            final_weekdays,
            final_exceptions,
        )
        validate_date_exception_keys(final_pattern, final_date_exceptions)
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

    if "recurrence_date_exceptions" in params:
        params["recurrence_date_exceptions"] = Jsonb(
            _serialize_exceptions(params["recurrence_date_exceptions"])
        )
    elif final_pattern == "none" and existing.recurrence_date_exceptions:
        assignments.append(
            sql.SQL("recurrence_date_exceptions = %(recurrence_date_exceptions)s")
        )
        params["recurrence_date_exceptions"] = Jsonb({})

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
            WHERE status != 'cancelled'
              AND (starts_at AT TIME ZONE %(tz)s)::date <= %(upcoming_end)s
              AND (
                  recurrence_pattern != 'none'
                  OR (ends_at AT TIME ZONE %(tz)s)::date >= %(ref_date)s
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
            WHERE status = 'pending'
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
            LIMIT 8
            """
        )
        pending_task_rows = cur.fetchall()

        cur.execute(
            f"""
            SELECT {_TASK_COLUMNS}
            FROM public.tasks
            WHERE status = 'pending'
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
                COUNT(*) FILTER (WHERE status = 'pending') AS pending_tasks_count,
                COUNT(*) FILTER (
                    WHERE status = 'pending' AND due_on IS NOT NULL AND due_on < %(ref_date)s
                ) AS overdue_tasks_count,
                COUNT(*) FILTER (
                    WHERE status = 'pending'
                      AND due_on IS NULL
                      AND created_at <= now() - interval '7 days'
                ) AS stale_unscheduled_tasks_count
            FROM public.tasks
            """,
            {"ref_date": reference_date},
        )
        task_counts = cur.fetchone() or {}

    candidate_events = [AgendaEventRead.model_validate(row) for row in candidate_rows]
    today_events: list[AgendaEventRead] = []
    upcoming_events: list[AgendaEventRead] = []
    for event in candidate_events:
        start_local = event.starts_at.astimezone(tz).date()
        end_local = event.ends_at.astimezone(tz).date()
        if event.recurrence_pattern == "none":
            if start_local <= reference_date <= end_local:
                today_events.append(event)
            elif event.status == "scheduled" and start_local > reference_date:
                upcoming_events.append(event)
        else:
            projected_today = _project_event_for_date(event, reference_date, tz)
            if projected_today is not None:
                today_events.append(projected_today)
            elif event.status == "scheduled":
                for offset in range(1, 8):
                    projected_upcoming = _project_event_for_date(
                        event, reference_date + timedelta(days=offset), tz
                    )
                    if projected_upcoming is not None:
                        upcoming_events.append(projected_upcoming)
                        break

    today_events.sort(key=lambda item: item.starts_at.astimezone(tz).time())
    upcoming_events = upcoming_events[:5]
    pending_tasks = [TaskRead.model_validate(row) for row in pending_task_rows]
    stale_unscheduled_tasks = [TaskRead.model_validate(row) for row in stale_unscheduled_rows]
    events_today_count = sum(1 for item in today_events if item.status == "scheduled")
    google_status = get_google_calendar_status(
        conn,
        google_calendar_enabled=google_calendar_enabled,
    )

    return AgendaDashboardSection(
        today_events=today_events,
        upcoming_events=upcoming_events,
        pending_tasks=pending_tasks,
        stale_unscheduled_tasks=stale_unscheduled_tasks,
        events_today_count=events_today_count,
        pending_tasks_count=int(task_counts.get("pending_tasks_count") or 0),
        overdue_tasks_count=int(task_counts.get("overdue_tasks_count") or 0),
        stale_unscheduled_tasks_count=int(task_counts.get("stale_unscheduled_tasks_count") or 0),
        google_calendar=google_status,
    )
