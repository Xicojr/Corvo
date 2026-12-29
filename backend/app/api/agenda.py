"""REST endpoints for agenda events, tasks/routines, and Google Calendar status."""

from datetime import date
from typing import Annotated
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, Query, Response, status

from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.repositories import agenda as agenda_repo
from app.schemas.agenda import (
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
    TaskCreate,
    TaskOccurrenceUpsert,
    TaskPriority,
    TaskRead,
    TaskStatus,
    TaskUpdate,
)

router = APIRouter(prefix="/agenda", tags=["agenda"])

DbConn = Annotated[psycopg.Connection, Depends(get_db)]
AppSettings = Annotated[Settings, Depends(get_settings)]


@router.post(
    "/events",
    response_model=AgendaEventRead,
    status_code=status.HTTP_201_CREATED,
    summary="Cria um compromisso na agenda",
)
def create_event(payload: AgendaEventCreate, conn: DbConn) -> AgendaEventRead:
    """Create a new agenda event."""
    return agenda_repo.create_event(conn, payload)


@router.get(
    "/events",
    response_model=list[AgendaEventRead],
    summary="Lista compromissos da agenda",
)
def list_events(
    conn: DbConn,
    settings: AppSettings,
    event_status: Annotated[EventStatus | None, Query(alias="status")] = None,
    is_routine: bool | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> list[AgendaEventRead]:
    """List agenda events filtered by status, routine flag, and date range."""
    return agenda_repo.list_events(
        conn,
        status=event_status,
        is_routine=is_routine,
        start_date=start_date,
        end_date=end_date,
        timezone_name=settings.default_timezone,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/events/{event_id}",
    response_model=AgendaEventRead,
    summary="Obtém um compromisso",
)
def get_event(event_id: UUID, conn: DbConn) -> AgendaEventRead:
    """Return an agenda event by ID."""
    return agenda_repo.get_event(conn, event_id)


@router.patch(
    "/events/{event_id}",
    response_model=AgendaEventRead,
    summary="Atualiza um compromisso",
)
def update_event(
    event_id: UUID,
    payload: AgendaEventUpdate,
    conn: DbConn,
) -> AgendaEventRead:
    """Partially update an agenda event."""
    return agenda_repo.update_event(conn, event_id, payload)


@router.put(
    "/events/{event_id}/occurrences/{occurrence_date}",
    response_model=AgendaEventRead,
    summary="Materializa ou atualiza uma ocorrência pontual de uma rotina",
)
def upsert_event_occurrence(
    event_id: UUID,
    occurrence_date: date,
    payload: EventOccurrenceUpsert,
    conn: DbConn,
    settings: AppSettings,
) -> AgendaEventRead:
    """Create or update a single dated occurrence of a recurring event."""
    return agenda_repo.upsert_event_occurrence(
        conn,
        parent_event_id=event_id,
        occurrence_date=occurrence_date,
        payload=payload,
        timezone_name=settings.default_timezone,
    )


@router.delete(
    "/events/{event_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove um compromisso",
)
def delete_event(event_id: UUID, conn: DbConn) -> Response:
    """Delete an agenda event by ID."""
    agenda_repo.delete_event(conn, event_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/tasks",
    response_model=TaskRead,
    status_code=status.HTTP_201_CREATED,
    summary="Cria uma tarefa ou rotina",
)
def create_task(payload: TaskCreate, conn: DbConn) -> TaskRead:
    """Create a new task or routine item."""
    return agenda_repo.create_task(conn, payload)


@router.get(
    "/tasks",
    response_model=list[TaskRead],
    summary="Lista tarefas e rotinas",
)
def list_tasks(
    conn: DbConn,
    task_status: Annotated[TaskStatus | None, Query(alias="status")] = None,
    priority: TaskPriority | None = None,
    is_routine: bool | None = None,
    due_before: date | None = None,
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> list[TaskRead]:
    """List tasks with optional status, priority, routine flag, and due date filters."""
    return agenda_repo.list_tasks(
        conn,
        status=task_status,
        priority=priority,
        is_routine=is_routine,
        due_before=due_before,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/tasks/{task_id}",
    response_model=TaskRead,
    summary="Obtém uma tarefa",
)
def get_task(task_id: UUID, conn: DbConn) -> TaskRead:
    """Return a task by ID."""
    return agenda_repo.get_task(conn, task_id)


@router.patch(
    "/tasks/{task_id}",
    response_model=TaskRead,
    summary="Atualiza uma tarefa",
)
def update_task(
    task_id: UUID,
    payload: TaskUpdate,
    conn: DbConn,
) -> TaskRead:
    """Partially update a task."""
    return agenda_repo.update_task(conn, task_id, payload)


@router.put(
    "/tasks/{task_id}/occurrences/{occurrence_date}",
    response_model=TaskRead,
    summary="Materializa ou atualiza uma ocorrência pontual de uma tarefa recorrente",
)
def upsert_task_occurrence(
    task_id: UUID,
    occurrence_date: date,
    payload: TaskOccurrenceUpsert,
    conn: DbConn,
) -> TaskRead:
    """Create or update a single dated occurrence of a recurring task."""
    return agenda_repo.upsert_task_occurrence(
        conn,
        parent_task_id=task_id,
        occurrence_date=occurrence_date,
        payload=payload,
    )


@router.delete(
    "/tasks/{task_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove uma tarefa",
)
def delete_task(task_id: UUID, conn: DbConn) -> Response:
    """Delete a task by ID."""
    agenda_repo.delete_task(conn, task_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/google-calendar/status",
    response_model=GoogleCalendarStatus,
    summary="Status de prontidão da integração Google Calendar",
)
def get_google_calendar_status(
    conn: DbConn,
    settings: AppSettings,
) -> GoogleCalendarStatus:
    """Return Google Calendar integration readiness and pending sync counters."""
    return agenda_repo.get_google_calendar_status(
        conn,
        google_calendar_enabled=settings.google_calendar_enabled,
    )


@router.post(
    "/milestones",
    response_model=MilestoneSummaryRead,
    status_code=status.HTTP_201_CREATED,
    summary="Cria uma data-chave (marco) com contador regressivo e plano",
)
def create_milestone(
    payload: MilestoneCreate,
    conn: DbConn,
    reference_date: date | None = None,
) -> MilestoneSummaryRead:
    """Create a new key date / milestone."""
    return agenda_repo.create_milestone(conn, payload, reference_date=reference_date)


@router.get(
    "/milestones",
    response_model=list[MilestoneSummaryRead],
    summary="Lista datas-chave (marcos) com progresso e contagem regressiva",
)
def list_milestones(
    conn: DbConn,
    milestone_status: Annotated[MilestoneStatus | None, Query(alias="status")] = None,
    pinned_only: bool = False,
    reference_date: date | None = None,
) -> list[MilestoneSummaryRead]:
    """List key dates with countdown and aggregated progress."""
    return agenda_repo.list_milestones(
        conn,
        status=milestone_status,
        pinned_only=pinned_only,
        reference_date=reference_date,
    )


@router.get(
    "/milestones/{milestone_id}",
    response_model=MilestoneDetailRead,
    summary="Obtém detalhes e plano completo de uma data-chave",
)
def get_milestone_detail(
    milestone_id: UUID,
    conn: DbConn,
    reference_date: date | None = None,
) -> MilestoneDetailRead:
    """Return a milestone along with all linked tasks and events."""
    return agenda_repo.get_milestone_detail(
        conn, milestone_id, reference_date=reference_date
    )


@router.patch(
    "/milestones/{milestone_id}",
    response_model=MilestoneSummaryRead,
    summary="Atualiza uma data-chave (marco)",
)
def update_milestone(
    milestone_id: UUID,
    payload: MilestoneUpdate,
    conn: DbConn,
    reference_date: date | None = None,
) -> MilestoneSummaryRead:
    """Partially update a key date / milestone."""
    return agenda_repo.update_milestone(
        conn, milestone_id, payload, reference_date=reference_date
    )


@router.delete(
    "/milestones/{milestone_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove uma data-chave (mantém atividades já registradas sem vínculo)",
)
def delete_milestone(milestone_id: UUID, conn: DbConn) -> Response:
    """Delete a milestone."""
    agenda_repo.delete_milestone(conn, milestone_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/milestones/{milestone_id}/distribute-topics",
    response_model=list[TaskRead],
    status_code=status.HTTP_201_CREATED,
    summary="Distribui uma lista de tópicos/etapas pelos dias até a data-chave",
)
def distribute_milestone_topics(
    milestone_id: UUID,
    payload: MilestoneDistributeTopicsRequest,
    conn: DbConn,
    reference_date: date | None = None,
) -> list[TaskRead]:
    """Distribute study/training topics chronologically across selected weekdays up to target_date."""
    return agenda_repo.distribute_milestone_topics(
        conn, milestone_id, payload, reference_date=reference_date
    )


@router.post(
    "/milestones/{milestone_id}/reschedule-overdue",
    response_model=MilestoneRescheduleOverdueResponse,
    summary="Reencaixa etapas atrasadas da data-chave nas próximas datas livres",
)
def reschedule_overdue_milestone_tasks(
    milestone_id: UUID,
    conn: DbConn,
    payload: MilestoneRescheduleOverdueRequest | None = None,
    reference_date: date | None = None,
) -> MilestoneRescheduleOverdueResponse:
    """Reschedule overdue pending tasks of a milestone onto upcoming days up to target_date."""
    return agenda_repo.reschedule_overdue_milestone_tasks(
        conn,
        milestone_id,
        payload or MilestoneRescheduleOverdueRequest(),
        reference_date=reference_date,
    )
