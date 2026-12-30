"""Integration tests for PWA Web Push subscriptions, anti-fatigue routine alerts, and deadline escalations."""

import json
from collections.abc import Generator
from datetime import datetime, timedelta
from typing import Any
from uuid import uuid4
from zoneinfo import ZoneInfo

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.rows import dict_row
from py_vapid import Vapid

from app.core.auth import require_authenticated
from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.main import app
from app.repositories import agenda as agenda_repo
from app.schemas.agenda import AgendaEventCreate, CustomNotificationRule, TaskCreate
from app.services.notifications import (
    _normalize_vapid_private_key,
    collect_due_alerts,
    dispatch_due_notifications,
)


@pytest.fixture()
def client() -> Generator[tuple[TestClient, psycopg.Connection, Settings], None, None]:
    real_settings = get_settings()
    conn = psycopg.connect(real_settings.database_url, row_factory=dict_row)
    conn.autocommit = False

    test_settings = real_settings.model_copy(
        update={
            "vapid_public_key": "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
            "vapid_private_key": "fake-private-key-for-tests",
            "vapid_subject": "mailto:test@corvo.local",
            "cron_secret": "test-cron-secret-123",
            "google_calendar_enabled": False,
        }
    )

    def override_get_db() -> Generator[psycopg.Connection, None, None]:
        yield conn

    def override_settings() -> Settings:
        return test_settings

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = override_settings
    app.dependency_overrides[require_authenticated] = lambda: None
    try:
        with TestClient(app) as test_client:
            yield test_client, conn, test_settings
    finally:
        app.dependency_overrides.clear()
        conn.rollback()
        conn.close()


def test_subscribe_test_and_unsubscribe_flow(
    client: tuple[TestClient, psycopg.Connection, Settings],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    test_client, _conn, _settings = client
    endpoint = f"https://fcm.googleapis.com/fcm/send/corvo-test-{uuid4().hex}"
    sent_payloads: list[dict[str, Any]] = []

    def fake_webpush(**kwargs: Any) -> None:
        sent_payloads.append(kwargs)

    monkeypatch.setattr("app.services.notifications.webpush", fake_webpush)

    sub_resp = test_client.post(
        "/notifications/subscribe",
        json={
            "endpoint": endpoint,
            "keys": {
                "p256dh": "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
                "auth": "tBHItJI5svbpez7KI4CCXg",
            },
            "device_label": "Android Chrome Test",
        },
    )
    assert sub_resp.status_code == 200
    body = sub_resp.json()
    assert body["configured"] is True
    assert body["active_subscriptions_count"] >= 1
    assert body["preferences"]["routine_wrapup_enabled"] is True

    test_resp = test_client.post("/notifications/test")
    assert test_resp.status_code == 200
    assert test_resp.json()["deliveries_sent"] >= 1
    matching = [p for p in sent_payloads if p["subscription_info"]["endpoint"] == endpoint]
    assert matching
    parsed = json.loads(matching[0]["data"])
    assert parsed["renotify"] is True

    unsub_resp = test_client.post("/notifications/unsubscribe", json={"endpoint": endpoint})
    assert unsub_resp.status_code == 204


def test_cron_dispatch_requires_valid_secret(
    client: tuple[TestClient, psycopg.Connection, Settings],
) -> None:
    test_client, _conn, _settings = client
    bad = test_client.post(
        "/notifications/cron-dispatch",
        headers={"Authorization": "Bearer wrong-secret"},
    )
    assert bad.status_code == 401


def test_routine_transitions_live_prep_and_pause_today(
    client: tuple[TestClient, psycopg.Connection, Settings],
) -> None:
    test_client, conn, test_settings = client
    tz = ZoneInfo("America/Sao_Paulo")
    # Pick a far future date so test events are isolated from current schedule
    ref_day = datetime(2029, 5, 16, 0, 0, tzinfo=tz)

    block_1 = agenda_repo.create_event(
        conn,
        AgendaEventCreate(
            title="Bloco Estudo A",
            starts_at=ref_day.replace(hour=8, minute=30),
            ends_at=ref_day.replace(hour=9, minute=50),
            is_routine=True,
        ),
    )
    block_2 = agenda_repo.create_event(
        conn,
        AgendaEventCreate(
            title="Inglês — Aula ao Vivo (Turma Fixa)",
            description="[HORÁRIO FIXO INALTERÁVEL] Turma ao vivo",
            starts_at=ref_day.replace(hour=10, minute=15),
            ends_at=ref_day.replace(hour=11, minute=15),
            is_routine=True,
        ),
    )
    isolated_webinar = agenda_repo.create_event(
        conn,
        AgendaEventCreate(
            title="Webinar: Carreira Internacional",
            starts_at=ref_day.replace(hour=20, minute=30),
            ends_at=ref_day.replace(hour=21, minute=30),
            is_routine=False,
        ),
    )
    short_sleep = agenda_repo.create_event(
        conn,
        AgendaEventCreate(
            title="Desligar telas & Dormir",
            starts_at=ref_day.replace(hour=21, minute=50),
            ends_at=ref_day.replace(hour=22, minute=0),
            is_routine=True,
        ),
    )

    # 1. At 09:42 (8 min before block_1 ends): wrap-up alert previews block_2 with [FIXO] and 25m gap
    alerts_wrapup = collect_due_alerts(
        conn,
        test_settings,
        now_local=ref_day.replace(hour=9, minute=42),
    )
    wrap = next(a for a in alerts_wrapup if f"event_wrapup10:{block_1.id}" in a.dedupe_key)
    assert wrap.tag == "corvo-routine-live"
    assert "25 min de respiro" in wrap.body
    assert "[FIXO] Inglês — Aula ao Vivo" in wrap.body

    # 2. At 10:11 (4 min before block_2 starts): -5m start alert fires with same replacement tag
    alerts_start = collect_due_alerts(
        conn,
        test_settings,
        now_local=ref_day.replace(hour=10, minute=11),
    )
    start_b2 = next(a for a in alerts_start if f"event_start5:{block_2.id}" in a.dedupe_key)
    assert start_b2.tag == "corvo-routine-live"

    # 3. At 20:18 (12 min before isolated Webinar after >35m gap): -15m live pre-alert fires
    alerts_prep15 = collect_due_alerts(
        conn,
        test_settings,
        now_local=ref_day.replace(hour=20, minute=18),
    )
    assert any(f"event_live15:{isolated_webinar.id}" in a.dedupe_key for a in alerts_prep15)

    # 4. Short 10-min block (< 30m) gets -5m start alert at 21:46, NEVER a -10m wrap-up at 21:52
    alerts_short_start = collect_due_alerts(
        conn,
        test_settings,
        now_local=ref_day.replace(hour=21, minute=46),
    )
    assert any(f"event_start5:{short_sleep.id}" in a.dedupe_key for a in alerts_short_start)

    alerts_short_end = collect_due_alerts(
        conn,
        test_settings,
        now_local=ref_day.replace(hour=21, minute=52),
    )
    assert not any(f"event_wrapup10:{short_sleep.id}" in a.dedupe_key for a in alerts_short_end)

    # 5. Quiet hours (22:15): zero alerts emitted
    alerts_quiet = collect_due_alerts(
        conn,
        test_settings,
        now_local=ref_day.replace(hour=22, minute=15),
    )
    assert alerts_quiet == []

    # 6. Preferences endpoint + pause_routine_today suppresses routine transitions
    patch_resp = test_client.patch(
        "/notifications/preferences",
        json={"pause_routine_today": True},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["pause_routine_today"] is True

    preview_resp = test_client.get("/notifications/preview")
    assert preview_resp.status_code == 200
    assert all(
        item["kind"] == "deadline_escalation" for item in preview_resp.json()
    )


def test_critical_deadline_escalation_and_unsubscribed_dedupe_safety(
    client: tuple[TestClient, psycopg.Connection, Settings],
) -> None:
    _test_client, conn, test_settings = client
    tz = ZoneInfo("America/Sao_Paulo")
    base_day = datetime(2029, 7, 1, 8, 10, tzinfo=tz)

    # Urgent registration deadline 14 days out
    reg_task = agenda_repo.create_task(
        conn,
        TaskCreate(
            title="Inscrição Concurso Teste Cebraspe",
            due_on=(base_day + timedelta(days=14)).date(),
            priority="urgent",
        ),
    )

    # 1. Before 08:05 (e.g. 06:30 during morning workout), deadline alerts hold back
    early_alerts = collect_due_alerts(
        conn,
        test_settings,
        now_local=base_day.replace(hour=6, minute=30),
    )
    assert not any(str(reg_task.id) in a.dedupe_key for a in early_alerts)

    # 2. At 08:10 on D-14: escalation alert fires with persistent task-specific tag
    d14_alerts = collect_due_alerts(
        conn,
        test_settings,
        now_local=base_day,
    )
    d14 = next(
        a for a in d14_alerts if a.dedupe_key == f"critical_task_countdown:{reg_task.id}:d14"
    )
    assert "Faltam 14 dias" in d14.title
    assert d14.tag == f"corvo-task-{reg_task.id}"

    # 3. If 0 devices are subscribed, dispatch_due_notifications must NOT burn dedupe_key!
    with conn.cursor() as cur:
        cur.execute("update public.push_subscriptions set is_active = false")
    res = dispatch_due_notifications(conn, test_settings, now_local=base_day)
    assert res.alerts_dispatched == 0
    with conn.cursor() as cur:
        cur.execute(
            "select 1 from public.notification_dispatches where dedupe_key = %s",
            (d14.dedupe_key,),
        )
        assert cur.fetchone() is None

    # 4. On D-0 at 14:35 while still pending: afternoon safety-net alert fires
    d0_pm = (base_day + timedelta(days=14)).replace(hour=14, minute=35)
    d0_alerts = collect_due_alerts(conn, test_settings, now_local=d0_pm)
    assert any(
        a.dedupe_key == f"critical_task_d0_pm:{reg_task.id}:{d0_pm.date().isoformat()}"
        for a in d0_alerts
    )


def test_per_item_custom_notifications_and_quiet_hours_anticipation(
    client: tuple[TestClient, psycopg.Connection, Settings],
) -> None:
    _test_client, conn, test_settings = client
    tz = ZoneInfo("America/Sao_Paulo")

    # 1. Specific unique event at 08:00 with custom alerts: 3 days, 1 day, and 6 hours before
    #    6 hours before 08:00 = 02:00 AM (inside 22:00-04:35 quiet hours) -> must anticipate to 21:45 previous evening!
    event_day = datetime(2029, 9, 10, 8, 0, tzinfo=tz)
    custom_evt = agenda_repo.create_event(
        conn,
        AgendaEventCreate(
            title="Prova Especial Customizada",
            starts_at=event_day,
            ends_at=event_day + timedelta(hours=3),
            is_routine=False,
            notification_mode="custom",
            custom_notifications=[
                CustomNotificationRule(value=3, unit="days", anchor="before_start"),
                CustomNotificationRule(value=1, unit="days", anchor="before_start"),
                CustomNotificationRule(value=6, unit="hours", anchor="before_start"),
            ],
        ),
    )

    # D-3 at 08:10 -> custom 3-day alert fires
    d3_alerts = collect_due_alerts(
        conn,
        test_settings,
        now_local=(event_day - timedelta(days=3)).replace(hour=8, minute=10),
    )
    assert any(
        f"event_custom:{custom_evt.id}:2029-09-10:before_start:3days" == a.dedupe_key
        for a in d3_alerts
    )

    # Evening before (09/09) at 21:46 -> 6h-before alert anticipated from 02:00 AM to 21:45!
    anticipated_alerts = collect_due_alerts(
        conn,
        test_settings,
        now_local=(event_day - timedelta(days=1)).replace(hour=21, minute=46),
    )
    anticipated = next(
        a
        for a in anticipated_alerts
        if a.dedupe_key == f"event_custom:{custom_evt.id}:2029-09-10:before_start:6hours"
    )
    assert "Antecipado antes do silêncio noturno" in anticipated.body

    # 2. Muted event emits zero alerts
    muted_evt = agenda_repo.create_event(
        conn,
        AgendaEventCreate(
            title="Bloco Silenciado",
            starts_at=event_day.replace(hour=14, minute=0),
            ends_at=event_day.replace(hour=15, minute=0),
            is_routine=True,
            notification_mode="muted",
        ),
    )
    muted_check = collect_due_alerts(
        conn,
        test_settings,
        now_local=event_day.replace(hour=13, minute=56),
    )
    assert not any(str(muted_evt.id) in a.dedupe_key for a in muted_check)


def test_normalize_vapid_pem_key_to_pywebpush_base64url() -> None:
    """PEM-encoded VAPID_PRIVATE_KEY (with escaped \\n) converts cleanly for pywebpush."""
    vapid = Vapid()
    vapid.generate_keys()
    pem_escaped = vapid.private_pem().decode("utf-8").replace("\n", "\\n")

    normalized = _normalize_vapid_private_key(pem_escaped)
    assert "BEGIN" not in normalized
    # Must be accepted directly by Vapid.from_string (used internally by pywebpush)
    reloaded = Vapid.from_string(normalized)
    assert reloaded.private_key.private_numbers().private_value == (
        vapid.private_key.private_numbers().private_value
    )
