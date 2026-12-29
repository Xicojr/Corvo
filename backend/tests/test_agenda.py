"""Integration tests for /agenda endpoints against PostgreSQL."""

from collections.abc import Iterator
from datetime import datetime
from uuid import uuid4
from zoneinfo import ZoneInfo

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.core.config import get_settings
from app.core.db import get_db
from app.main import create_app


@pytest.fixture
def db_conn() -> Iterator[psycopg.Connection]:
    """Provide an isolated PostgreSQL connection rolled back after each test."""
    settings = get_settings()
    if not settings.is_database_configured or settings.database_url is None:
        pytest.skip("DATABASE_URL não configurada para testes de integração.")

    try:
        conn = psycopg.connect(
            settings.database_url,
            row_factory=dict_row,
            connect_timeout=3,
        )
    except psycopg.Error as exc:
        pytest.skip(f"PostgreSQL indisponível para testes de integração: {exc}")

    try:
        conn.execute("BEGIN")
        yield conn
    finally:
        conn.rollback()
        conn.close()


@pytest.fixture
def client(db_conn: psycopg.Connection) -> TestClient:
    """Provide a FastAPI TestClient wired to the rollback-isolated DB connection."""
    app = create_app()
    app.dependency_overrides[get_db] = lambda: db_conn
    return TestClient(app)


def test_agenda_event_crud_and_google_sync_readiness(client: TestClient) -> None:
    """Verify event creation, validation, filtering, patch, and deletion."""
    # Invalid time range -> 422
    bad_range = client.post(
        "/agenda/events",
        json={
            "title": "Reunião inválida",
            "starts_at": "2026-12-07T15:00:00-03:00",
            "ends_at": "2026-12-07T14:00:00-03:00",
        },
    )
    assert bad_range.status_code == 422

    # Valid creation marked for future Google Calendar sync
    created = client.post(
        "/agenda/events",
        json={
            "title": "  Consulta médica ",
            "location": "Clínica Central",
            "starts_at": "2026-12-07T10:00:00-03:00",
            "ends_at": "2026-12-07T11:00:00-03:00",
            "sync_with_google": True,
        },
    )
    assert created.status_code == 201
    event = created.json()
    event_id = event["id"]
    assert event["title"] == "Consulta médica"
    assert event["location"] == "Clínica Central"
    assert event["status"] == "scheduled"
    assert event["sync_status"] == "pending_sync"
    assert event["google_calendar_id"] == "primary"

    # List filtered by date
    listed = client.get(
        "/agenda/events",
        params={"start_date": "2026-12-07", "end_date": "2026-12-07"},
    )
    assert listed.status_code == 200
    assert event_id in [item["id"] for item in listed.json()]

    # Patch invalid ends_at before existing starts_at -> 422
    bad_patch = client.patch(
        f"/agenda/events/{event_id}",
        json={"ends_at": "2026-12-07T09:00:00-03:00"},
    )
    assert bad_patch.status_code == 422

    # Valid patch clearing location and marking completed
    patched = client.patch(
        f"/agenda/events/{event_id}",
        json={"location": None, "status": "completed"},
    )
    assert patched.status_code == 200
    assert patched.json()["location"] is None
    assert patched.json()["status"] == "completed"

    # Google Calendar status reflects pending_sync event
    gcal_status = client.get("/agenda/google-calendar/status")
    assert gcal_status.status_code == 200
    assert gcal_status.json()["pending_events_count"] >= 1
    assert gcal_status.json()["configured"] is False

    # Delete and verify 404
    assert client.delete(f"/agenda/events/{event_id}").status_code == 204
    assert client.get(f"/agenda/events/{event_id}").status_code == 404
    assert client.get(f"/agenda/events/{uuid4()}").status_code == 404


def test_task_crud_and_completion_lifecycle(client: TestClient) -> None:
    """Verify task creation, priority filtering, done/pending toggle, and deletion."""
    created = client.post(
        "/agenda/tasks",
        json={
            "title": "Pagar boleto de internet",
            "notes": "Vencimento dia 10",
            "due_on": "2026-12-10",
            "priority": "high",
        },
    )
    assert created.status_code == 201
    task = created.json()
    task_id = task["id"]
    assert task["status"] == "pending"
    assert task["completed_at"] is None
    assert task["sync_status"] == "local_only"

    # Mark as done -> sets completed_at
    done = client.patch(f"/agenda/tasks/{task_id}", json={"status": "done"})
    assert done.status_code == 200
    assert done.json()["status"] == "done"
    assert done.json()["completed_at"] is not None

    # Revert to pending -> clears completed_at
    reopened = client.patch(f"/agenda/tasks/{task_id}", json={"status": "pending"})
    assert reopened.status_code == 200
    assert reopened.json()["status"] == "pending"
    assert reopened.json()["completed_at"] is None

    # Filter by status and priority
    listed = client.get(
        "/agenda/tasks",
        params={"status": "pending", "priority": "high"},
    )
    assert listed.status_code == 200
    assert task_id in [item["id"] for item in listed.json()]

    # Delete
    assert client.delete(f"/agenda/tasks/{task_id}").status_code == 204
    assert client.get(f"/agenda/tasks/{task_id}").status_code == 404


def test_routines_and_rescheduling(client: TestClient) -> None:
    """Verify routine events/tasks, recurrence auto-flagging, and rescheduling."""
    routine_event = client.post(
        "/agenda/events",
        json={
            "title": "Academia",
            "starts_at": "2026-12-07T07:00:00-03:00",
            "ends_at": "2026-12-07T08:00:00-03:00",
            "recurrence_pattern": "weekdays",
        },
    )
    assert routine_event.status_code == 201
    evt_data = routine_event.json()
    assert evt_data["is_routine"] is True
    assert evt_data["recurrence_pattern"] == "weekdays"

    # Recurring routine created on 2026-12-07 must still appear when querying next week
    future_week = client.get(
        "/agenda/events",
        params={
            "start_date": "2026-12-14",
            "end_date": "2026-12-20",
            "is_routine": "true",
        },
    )
    assert future_week.status_code == 200
    assert evt_data["id"] in [item["id"] for item in future_week.json()]

    # Reschedule event to another day
    rescheduled = client.patch(
        f"/agenda/events/{evt_data['id']}",
        json={
            "starts_at": "2026-12-08T07:00:00-03:00",
            "ends_at": "2026-12-08T08:00:00-03:00",
        },
    )
    assert rescheduled.status_code == 200
    assert "2026-12-08" in rescheduled.json()["starts_at"]

    routine_task = client.post(
        "/agenda/tasks",
        json={
            "title": "Revisar caixa",
            "due_on": "2026-12-07",
            "is_routine": True,
            "recurrence_pattern": "weekly",
        },
    )
    assert routine_task.status_code == 201
    task_data = routine_task.json()
    assert task_data["is_routine"] is True
    assert task_data["recurrence_pattern"] == "weekly"

    # Filter tasks by is_routine
    routine_tasks = client.get("/agenda/tasks", params={"is_routine": "true"})
    assert routine_tasks.status_code == 200
    assert task_data["id"] in [item["id"] for item in routine_tasks.json()]


def test_custom_weekdays_and_schedule_exceptions(client: TestClient) -> None:
    """Verify custom weekday selection, per-weekday time exceptions, and dashboard projection."""
    # Invalid: custom_weekly without weekdays
    empty_days = client.post(
        "/agenda/events",
        json={
            "title": "Sem dias",
            "starts_at": "2026-12-07T16:00:00-03:00",
            "ends_at": "2026-12-07T17:00:00-03:00",
            "recurrence_pattern": "custom_weekly",
            "recurrence_weekdays": [],
        },
    )
    assert empty_days.status_code == 422

    # Invalid: exception for a weekday outside recurrence_weekdays
    invalid_exc = client.post(
        "/agenda/events",
        json={
            "title": "Exceção inválida",
            "starts_at": "2026-12-07T16:00:00-03:00",
            "ends_at": "2026-12-07T17:00:00-03:00",
            "recurrence_pattern": "custom_weekly",
            "recurrence_weekdays": ["mon", "wed", "fri"],
            "recurrence_exceptions": {
                "tue": {"start_time": "14:00", "end_time": "15:00"},
            },
        },
    )
    assert invalid_exc.status_code == 422

    # Valid: Mon/Wed/Fri at 16:00, with Monday exception at 14:00
    created = client.post(
        "/agenda/events",
        json={
            "title": "Estudo Dirigido",
            "starts_at": "2026-12-07T16:00:00-03:00",
            "ends_at": "2026-12-07T17:00:00-03:00",
            "recurrence_pattern": "custom_weekly",
            "recurrence_weekdays": ["fri", "mon", "wed"],
            "recurrence_exceptions": {
                "mon": {"start_time": "14:00", "end_time": "15:00"},
            },
        },
    )
    assert created.status_code == 201
    event_data = created.json()
    event_id = event_data["id"]
    assert event_data["is_routine"] is True
    assert event_data["recurrence_weekdays"] == ["mon", "wed", "fri"]
    assert event_data["recurrence_exceptions"] == {
        "mon": {"start_time": "14:00", "end_time": "15:00"},
    }

    tz = ZoneInfo("America/Sao_Paulo")

    # Dashboard on Monday (2026-12-14) should project 14:00-15:00
    mon_dash = client.get("/dashboard/overview", params={"reference_date": "2026-12-14"})
    assert mon_dash.status_code == 200
    mon_matches = [
        e for e in mon_dash.json()["agenda"]["today_events"] if e["id"] == event_id
    ]
    assert len(mon_matches) == 1
    assert (
        datetime.fromisoformat(mon_matches[0]["starts_at"]).astimezone(tz).strftime("%H:%M")
        == "14:00"
    )
    assert (
        datetime.fromisoformat(mon_matches[0]["ends_at"]).astimezone(tz).strftime("%H:%M")
        == "15:00"
    )

    # Dashboard on Tuesday (2026-12-15) should NOT include the event
    tue_dash = client.get("/dashboard/overview", params={"reference_date": "2026-12-15"})
    assert tue_dash.status_code == 200
    assert all(e["id"] != event_id for e in tue_dash.json()["agenda"]["today_events"])

    # Dashboard on Wednesday (2026-12-16) should keep default 16:00-17:00
    wed_dash = client.get("/dashboard/overview", params={"reference_date": "2026-12-16"})
    assert wed_dash.status_code == 200
    wed_matches = [
        e for e in wed_dash.json()["agenda"]["today_events"] if e["id"] == event_id
    ]
    assert len(wed_matches) == 1
    assert (
        datetime.fromisoformat(wed_matches[0]["starts_at"]).astimezone(tz).strftime("%H:%M")
        == "16:00"
    )

    # PATCH removing 'mon' while keeping 'mon' exception must be rejected
    bad_patch = client.patch(
        f"/agenda/events/{event_id}",
        json={"recurrence_weekdays": ["wed", "fri"]},
    )
    assert bad_patch.status_code == 422

    # Valid task with custom_weekly and exception
    created_task = client.post(
        "/agenda/tasks",
        json={
            "title": "Revisão de Inglês",
            "due_on": "2026-12-07",
            "due_time": "18:00:00",
            "recurrence_pattern": "custom_weekly",
            "recurrence_weekdays": ["mon", "wed", "fri"],
            "recurrence_exceptions": {"mon": {"due_time": "14:00"}},
        },
    )
    assert created_task.status_code == 201
    task_data = created_task.json()
    assert task_data["recurrence_weekdays"] == ["mon", "wed", "fri"]
    assert task_data["recurrence_exceptions"] == {"mon": {"due_time": "14:00"}}

    # Cleanup
    assert client.delete(f"/agenda/events/{event_id}").status_code == 204
    assert client.delete(f"/agenda/tasks/{task_data['id']}").status_code == 204


def test_urgent_priority_and_unscheduled_task_creation(client: TestClient) -> None:
    """Verify 'urgent' importance level and unscheduled task creation (due_on=None)."""
    created = client.post(
        "/agenda/tasks",
        json={
            "title": "Organizar documentos do imposto",
            "due_on": None,
            "priority": "urgent",
        },
    )
    assert created.status_code == 201
    data = created.json()
    assert data["priority"] == "urgent"
    assert data["due_on"] is None

    # Appears at the top of pending tasks ordered by priority
    listed = client.get("/agenda/tasks", params={"priority": "urgent"})
    assert listed.status_code == 200
    assert data["id"] in [item["id"] for item in listed.json()]

    # Overview exposes stale_unscheduled_tasks_count cleanly
    overview = client.get("/dashboard/overview")
    assert overview.status_code == 200
    assert "stale_unscheduled_tasks_count" in overview.json()["agenda"]
    assert "stale_unscheduled_tasks" in overview.json()["agenda"]

    assert client.delete(f"/agenda/tasks/{data['id']}").status_code == 204


def test_hybrid_routine_occurrences_notes_completion_skip_and_reschedule(
    client: TestClient,
) -> None:
    """Verify per-day notes, independent completion, skip, and reschedule via materialized children."""
    tz = ZoneInfo("America/Sao_Paulo")

    # Create a Mon/Wed/Fri study routine
    created = client.post(
        "/agenda/events",
        json={
            "title": "Estudar ML",
            "starts_at": "2026-12-07T08:30:00-03:00",
            "ends_at": "2026-12-07T10:30:00-03:00",
            "recurrence_pattern": "custom_weekly",
            "recurrence_weekdays": ["mon", "wed", "fri"],
        },
    )
    assert created.status_code == 201
    master_id = created.json()["id"]

    # 1. Materialize Wednesday (2026-12-16) with per-day notes + completed status
    wed_override = client.put(
        f"/agenda/events/{master_id}/occurrences/2026-12-16",
        json={
            "description": "Estudei Regressão Logística e validação cruzada",
            "status": "completed",
        },
    )
    assert wed_override.status_code == 200
    wed_data = wed_override.json()
    assert wed_data["parent_event_id"] == master_id
    assert wed_data["original_occurrence_date"] == "2026-12-16"
    assert wed_data["status"] == "completed"
    assert wed_data["description"] == "Estudei Regressão Logística e validação cruzada"

    # Dashboard on Wed shows the materialized completed child with notes (not the master!)
    wed_dash = client.get("/dashboard/overview", params={"reference_date": "2026-12-16"})
    assert wed_dash.status_code == 200
    wed_items = [
        e for e in wed_dash.json()["agenda"]["today_events"] if e["title"] == "Estudar ML"
    ]
    assert len(wed_items) == 1
    assert wed_items[0]["id"] == wed_data["id"]
    assert wed_items[0]["status"] == "completed"
    assert wed_items[0]["description"] == "Estudei Regressão Logística e validação cruzada"

    # 2. Friday (2026-12-18) remains untouched and still scheduled without Wed's notes
    fri_dash = client.get("/dashboard/overview", params={"reference_date": "2026-12-18"})
    assert fri_dash.status_code == 200
    fri_items = [
        e for e in fri_dash.json()["agenda"]["today_events"] if e["title"] == "Estudar ML"
    ]
    assert len(fri_items) == 1
    assert fri_items[0]["id"] == master_id
    assert fri_items[0]["status"] == "scheduled"
    assert fri_items[0]["description"] is None

    # 3. Skip Friday (2026-12-18) -> disappears from Friday dashboard
    skip_fri = client.put(
        f"/agenda/events/{master_id}/occurrences/2026-12-18",
        json={"is_skipped": True},
    )
    assert skip_fri.status_code == 200
    assert skip_fri.json()["is_skipped"] is True

    fri_after = client.get("/dashboard/overview", params={"reference_date": "2026-12-18"})
    assert all(
        e["title"] != "Estudar ML" for e in fri_after.json()["agenda"]["today_events"]
    )

    # 4. Reschedule Monday (2026-12-21) to Tuesday (2026-12-22) at 14:00-16:00
    resched = client.put(
        f"/agenda/events/{master_id}/occurrences/2026-12-21",
        json={
            "starts_at": "2026-12-22T14:00:00-03:00",
            "ends_at": "2026-12-22T16:00:00-03:00",
            "description": "Movido para terça por causa de reunião",
        },
    )
    assert resched.status_code == 200

    mon_dash = client.get("/dashboard/overview", params={"reference_date": "2026-12-21"})
    assert all(
        e["title"] != "Estudar ML" for e in mon_dash.json()["agenda"]["today_events"]
    )
    tue_dash = client.get("/dashboard/overview", params={"reference_date": "2026-12-22"})
    tue_items = [
        e for e in tue_dash.json()["agenda"]["today_events"] if e["title"] == "Estudar ML"
    ]
    assert len(tue_items) == 1
    assert (
        datetime.fromisoformat(tue_items[0]["starts_at"]).astimezone(tz).strftime("%H:%M")
        == "14:00"
    )

    # Deleting master cascades and cleans up all materialized child occurrences
    assert client.delete(f"/agenda/events/{master_id}").status_code == 204
    assert client.get(f"/agenda/events/{wed_data['id']}").status_code == 404


def test_not_done_status_hides_from_overview_but_keeps_in_agenda(
    client: TestClient,
) -> None:
    """Verify 'not_done' items disappear from Overview (Hoje) while staying in Agenda."""
    # 1. Single event & single task on 2026-12-21
    evt = client.post(
        "/agenda/events",
        json={
            "title": "Corrida no parque",
            "starts_at": "2026-12-21T07:00:00-03:00",
            "ends_at": "2026-12-21T08:00:00-03:00",
        },
    ).json()
    task = client.post(
        "/agenda/tasks",
        json={
            "title": "Ler capítulo 4",
            "due_on": "2026-12-21",
            "due_time": "20:00:00",
            "priority": "high",
        },
    ).json()

    # 2. Recurring routine task anchored earlier (2026-12-15)
    rec_task = client.post(
        "/agenda/tasks",
        json={
            "title": "Revisar flashcards",
            "due_on": "2026-12-15",
            "is_routine": True,
            "recurrence_pattern": "daily",
        },
    ).json()

    # Mark all three as 'not_done' on 2026-12-21
    evt_patch = client.patch(f"/agenda/events/{evt['id']}", json={"status": "not_done"})
    assert evt_patch.status_code == 200
    assert evt_patch.json()["status"] == "not_done"

    task_patch = client.patch(f"/agenda/tasks/{task['id']}", json={"status": "not_done"})
    assert task_patch.status_code == 200
    assert task_patch.json()["status"] == "not_done"
    assert task_patch.json()["completed_at"] is None

    rec_occ = client.put(
        f"/agenda/tasks/{rec_task['id']}/occurrences/2026-12-21",
        json={"status": "not_done"},
    )
    assert rec_occ.status_code == 200
    assert rec_occ.json()["status"] == "not_done"

    # Overview on 2026-12-21 must NOT show any of the 'not_done' items
    dash = client.get("/dashboard/overview", params={"reference_date": "2026-12-21"})
    assert dash.status_code == 200
    dash_agenda = dash.json()["agenda"]
    assert evt["id"] not in [e["id"] for e in dash_agenda["today_events"]]
    pending_ids = [t["id"] for t in dash_agenda["pending_tasks"]]
    assert task["id"] not in pending_ids
    assert rec_task["id"] not in pending_ids
    assert rec_occ.json()["id"] not in pending_ids

    # Next day (2026-12-22), recurring task reappears normally as pending
    dash_next = client.get("/dashboard/overview", params={"reference_date": "2026-12-22"})
    assert rec_task["id"] in [
        t["id"] for t in dash_next.json()["agenda"]["pending_tasks"]
    ]

    # Agenda list endpoints still return the 'not_done' records for that day's history
    agenda_events = client.get(
        "/agenda/events",
        params={"start_date": "2026-12-21", "end_date": "2026-12-21"},
    ).json()
    found_evt = next((e for e in agenda_events if e["id"] == evt["id"]), None)
    assert found_evt is not None
    assert found_evt["status"] == "not_done"

    agenda_tasks = client.get("/agenda/tasks", params={"status": "not_done"}).json()
    not_done_task_ids = {t["id"] for t in agenda_tasks}
    assert task["id"] in not_done_task_ids
    assert rec_occ.json()["id"] in not_done_task_ids


def test_agenda_milestones_plans_and_recurrence_until(client: TestClient) -> None:
    """Verify key dates (milestones), topic distribution, recurrence_until, and Today integration."""
    # 1. Create a milestone (Concurso Público) 20 days ahead of 2027-01-01
    created = client.post(
        "/agenda/milestones",
        params={"reference_date": "2027-01-01"},
        json={
            "title": "Concurso Analista Teste",
            "target_date": "2027-01-21",
            "kind": "study",
            "pinned_on_today": True,
            "notes": "Foco em Direito e RLM",
        },
    )
    assert created.status_code == 201
    ms = created.json()
    assert ms["days_remaining"] == 20
    assert ms["total_items"] == 0
    assert ms["progress_percent"] == 0

    # 2. Distribute 3 study topics on Mon/Wed/Fri starting 2027-01-04 (Monday)
    dist = client.post(
        f"/agenda/milestones/{ms['id']}/distribute-topics",
        params={"reference_date": "2027-01-01"},
        json={
            "titles": ["Constitucional", "Administrativo", "RLM"],
            "start_date": "2027-01-04",
            "weekdays": ["mon", "wed", "fri"],
            "priority": "high",
        },
    )
    assert dist.status_code == 201
    topics = dist.json()
    assert len(topics) == 3
    assert [t["due_on"] for t in topics] == ["2027-01-04", "2027-01-06", "2027-01-08"]
    assert all(t["milestone_id"] == ms["id"] for t in topics)

    # 3. Create a recurring training task with recurrence_until = 2027-01-10
    routine = client.post(
        "/agenda/tasks",
        json={
            "title": "Simulado Diário",
            "due_on": "2027-01-04",
            "is_routine": True,
            "recurrence_pattern": "daily",
            "recurrence_until": "2027-01-10",
            "milestone_id": ms["id"],
        },
    )
    assert routine.status_code == 201
    routine_id = routine.json()["id"]

    # 4. Complete first topic -> progress updates automatically
    done_resp = client.patch(f"/agenda/tasks/{topics[0]['id']}", json={"status": "done"})
    assert done_resp.status_code == 200

    detail = client.get(
        f"/agenda/milestones/{ms['id']}",
        params={"reference_date": "2027-01-05"},
    ).json()
    assert detail["days_remaining"] == 16
    assert detail["total_items"] == 4
    assert detail["completed_items"] == 1
    assert detail["progress_percent"] == 25
    assert len(detail["tasks"]) == 4

    # 5. Dashboard on 2027-01-06 includes pinned milestone and recurring task
    dash_active = client.get("/dashboard/overview", params={"reference_date": "2027-01-06"}).json()
    ms_ids = [m["id"] for m in dash_active["agenda"]["milestones"]]
    assert ms["id"] in ms_ids
    assert routine_id in [t["id"] for t in dash_active["agenda"]["pending_tasks"]]

    # 6. Dashboard AFTER recurrence_until (2027-01-12) does NOT show the ended routine
    dash_after = client.get("/dashboard/overview", params={"reference_date": "2027-01-12"}).json()
    assert routine_id not in [t["id"] for t in dash_after["agenda"]["pending_tasks"]]

    # 6b. Reschedule overdue pending topics on 2027-01-10 -> moves 2027-01-06 & 2027-01-08 forward
    resched = client.post(
        f"/agenda/milestones/{ms['id']}/reschedule-overdue",
        params={"reference_date": "2027-01-10"},
        json={"weekdays": ["mon", "tue", "wed", "thu", "fri"]},
    )
    assert resched.status_code == 200
    resched_data = resched.json()
    assert resched_data["rescheduled_count"] == 2
    assert all(t["due_on"] >= "2027-01-10" for t in resched_data["tasks"])

    # 7. Cleanup milestone (DELETE returns 204)
    assert client.delete(f"/agenda/milestones/{ms['id']}").status_code == 204
    assert client.get(f"/agenda/milestones/{ms['id']}").status_code == 404
