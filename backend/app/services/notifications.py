"""Web Push delivery (VAPID) and proactive alert evaluation engine for Corvo."""

from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import psycopg
from psycopg.rows import dict_row
from pywebpush import WebPushException, webpush

from app.core.config import Settings
from app.core.errors import BusinessRuleError
from app.repositories import agenda as agenda_repo
from app.repositories import finance as finance_repo
from app.repositories import jobs as jobs_repo
from app.schemas.notifications import (
    NotificationCategory,
    NotificationDispatchResult,
    NotificationStatusRead,
    PushSubscriptionCreate,
)
from app.services.activity_log import record_external_api_call

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class ProactiveAlert:
    """Single deduplicated alert candidate evaluated by the proactive agent."""

    dedupe_key: str
    category: NotificationCategory
    title: str
    body: str
    url: str = "/"


def get_notification_status(
    conn: psycopg.Connection,
    settings: Settings,
) -> NotificationStatusRead:
    """Return VAPID readiness, public key, and active device count."""
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            "select count(*)::int as cnt from public.push_subscriptions where is_active = true"
        )
        row = cur.fetchone()
    count = int(row["cnt"]) if row else 0
    return NotificationStatusRead(
        configured=settings.is_web_push_configured,
        vapid_public_key=settings.vapid_public_key.strip()
        if settings.vapid_public_key
        else None,
        active_subscriptions_count=count,
    )


def upsert_push_subscription(
    conn: psycopg.Connection,
    payload: PushSubscriptionCreate,
    *,
    user_agent: str | None = None,
) -> NotificationStatusRead:
    """Store or reactivate a browser Web Push subscription."""
    with conn.cursor() as cur:
        cur.execute(
            """
            insert into public.push_subscriptions (
                endpoint, p256dh, auth_key, device_label, user_agent, is_active
            )
            values (%s, %s, %s, %s, %s, true)
            on conflict (endpoint) do update set
                p256dh = excluded.p256dh,
                auth_key = excluded.auth_key,
                device_label = coalesce(excluded.device_label, public.push_subscriptions.device_label),
                user_agent = coalesce(excluded.user_agent, public.push_subscriptions.user_agent),
                is_active = true,
                updated_at = now()
            """,
            (
                payload.endpoint.strip(),
                payload.keys.p256dh.strip(),
                payload.keys.auth.strip(),
                (payload.device_label or "").strip() or None,
                (user_agent or "")[:300] or None,
            ),
        )
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            "select count(*)::int as cnt from public.push_subscriptions where is_active = true"
        )
        row = cur.fetchone()
    return NotificationStatusRead(
        configured=True,
        vapid_public_key=None,
        active_subscriptions_count=int(row["cnt"]) if row else 0,
    )


def deactivate_push_subscription(conn: psycopg.Connection, endpoint: str) -> None:
    """Deactivate a device subscription by its PushManager endpoint."""
    with conn.cursor() as cur:
        cur.execute(
            """
            update public.push_subscriptions
            set is_active = false, updated_at = now()
            where endpoint = %s
            """,
            (endpoint.strip(),),
        )


def send_web_push_to_all(
    conn: psycopg.Connection,
    settings: Settings,
    *,
    title: str,
    body: str,
    url: str = "/",
    tag: str = "corvo",
) -> tuple[int, int]:
    """Send a Web Push notification to all active subscriptions.

    Returns (deliveries_sent, deactivated_count).
    """
    if not settings.is_web_push_configured or not settings.vapid_private_key:
        raise BusinessRuleError(
            "Notificações Push ainda não configuradas (chaves VAPID ausentes no servidor)."
        )

    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            select id, endpoint, p256dh, auth_key
            from public.push_subscriptions
            where is_active = true
            order by updated_at desc
            """
        )
        subs = cur.fetchall()

    if not subs:
        return 0, 0

    payload_json = json.dumps(
        {
            "title": title,
            "body": body,
            "url": url,
            "tag": tag,
        },
        ensure_ascii=False,
    )

    sent = 0
    deactivated = 0
    vapid_claims = {"sub": settings.vapid_subject}

    for sub in subs:
        started = time.perf_counter()
        sub_info = {
            "endpoint": sub["endpoint"],
            "keys": {"p256dh": sub["p256dh"], "auth": sub["auth_key"]},
        }
        try:
            webpush(
                subscription_info=sub_info,
                data=payload_json,
                vapid_private_key=settings.vapid_private_key.strip().replace("\\n", "\n"),
                vapid_claims=vapid_claims,
                ttl=3600,
            )
            sent += 1
            duration_ms = int((time.perf_counter() - started) * 1000)
            with conn.cursor() as cur:
                cur.execute(
                    "update public.push_subscriptions set last_sent_at = now() where id = %s",
                    (sub["id"],),
                )
            record_external_api_call(
                provider="web_push",
                module="notifications",
                action="web_push.send",
                method="POST",
                path="push-service",
                status="success",
                status_code=201,
                duration_ms=duration_ms,
                summary=f"Push enviado: {title[:80]}",
            )
        except WebPushException as exc:
            duration_ms = int((time.perf_counter() - started) * 1000)
            resp = getattr(exc, "response", None)
            code = getattr(resp, "status_code", None)
            if code in {404, 410}:
                with conn.cursor() as cur:
                    cur.execute(
                        "update public.push_subscriptions set is_active = false, updated_at = now() where id = %s",
                        (sub["id"],),
                    )
                deactivated += 1
            record_external_api_call(
                provider="web_push",
                module="notifications",
                action="web_push.send",
                method="POST",
                path="push-service",
                status="error",
                status_code=code,
                duration_ms=duration_ms,
                summary=f"Falha ao enviar Push ({code or 'erro'}): {title[:60]}",
            )
            logger.warning("WebPushException (%s) ao enviar push: %s", code, exc)

    return sent, deactivated


def collect_due_alerts(
    conn: psycopg.Connection,
    settings: Settings,
    *,
    now_local: datetime | None = None,
) -> list[ProactiveAlert]:
    """Scan Agenda, Finance (invoices/recurring/scheduled), and Jobs for due alerts."""
    tz = ZoneInfo(settings.default_timezone)
    now = now_local or datetime.now(tz)
    today = now.date()
    alerts: list[ProactiveAlert] = []

    # 1. Upcoming appointments starting in the next 45 minutes
    agenda_sec = agenda_repo.get_agenda_dashboard_section(
        conn,
        reference_date=today,
        timezone_name=settings.default_timezone,
        google_calendar_enabled=settings.google_calendar_enabled,
    )
    window_end = now + timedelta(minutes=45)
    for evt in agenda_sec.today_events:
        if evt.status != "scheduled":
            continue
        evt_start = evt.starts_at.astimezone(tz)
        if now <= evt_start <= window_end:
            hhmm = evt_start.strftime("%H:%M")
            alerts.append(
                ProactiveAlert(
                    dedupe_key=f"event_soon:{evt.id}:{today.isoformat()}",
                    category="agenda",
                    title=f"Compromisso às {hhmm}",
                    body=evt.title,
                    url="/",
                )
            )

    # 1b. Key Dates / Milestones countdown alerts (D-30, D-14, D-7, D-3, D-1, D-0)
    active_milestones = agenda_repo.list_milestones(
        conn, status="active", reference_date=today
    )
    for ms in active_milestones:
        if ms.days_remaining in (30, 14, 7, 3, 1, 0):
            when_msg = (
                "É hoje!"
                if ms.days_remaining == 0
                else "É amanhã!"
                if ms.days_remaining == 1
                else f"Faltam {ms.days_remaining} dias"
            )
            progress_hint = (
                f" · Progresso do plano: {ms.progress_percent}%."
                if ms.total_items > 0
                else "."
            )
            alerts.append(
                ProactiveAlert(
                    dedupe_key=f"milestone_countdown:{ms.id}:d{ms.days_remaining}",
                    category="agenda",
                    title=f"Data-chave: {ms.title}",
                    body=f"{when_msg} ({ms.target_date.strftime('%d/%m')}){progress_hint}",
                    url="/",
                )
            )

    # 2. Credit card invoices due within 3 days (unpaid)
    invoices = finance_repo.get_card_invoices_overview(conn, reference_date=today)
    for inv in invoices.invoices:
        if inv.status == "paid" or inv.total_amount <= 0:
            continue
        days_left = (inv.due_date - today).days
        if days_left <= 3:
            when_label = (
                "vence hoje"
                if days_left == 0
                else "está atrasada"
                if days_left < 0
                else f"vence em {days_left} dia(s)"
            )
            alerts.append(
                ProactiveAlert(
                    dedupe_key=f"invoice_due:{inv.card.id}:{inv.invoice_month}",
                    category="finance",
                    title=f"Fatura {inv.card.name} {when_label}",
                    body=f"Total de R$ {inv.total_amount:,.2f} · vencimento {inv.due_date.strftime('%d/%m')}.",
                    url="/",
                )
            )

    # 3. Variable recurring bills pending value this month
    recurring = finance_repo.get_recurring_overview(conn, reference_date=today)
    pending_vars = [
        item for item in recurring.items if item.month_status == "pending_value"
    ]
    if pending_vars and today.day >= 5:
        names = ", ".join(item.entry.name for item in pending_vars[:3])
        alerts.append(
            ProactiveAlert(
                dedupe_key=f"recurring_vars:{recurring.month}",
                category="finance",
                title=f"{len(pending_vars)} conta(s) variável(is) pendente(s)",
                body=f"Lembre de lançar o valor deste mês: {names}.",
                url="/",
            )
        )

    # 3b. Manual recurring bills (not auto-debit, not credit card) on configured reminder_days
    for item in recurring.items:
        entry = item.entry
        if entry.status != "active":
            continue
        if entry.auto_debit or entry.payment_method == "credit_card":
            continue
        if item.month_status not in ("pending_value", "scheduled"):
            continue
        if today.day not in entry.reminder_days:
            continue
        amount_suffix = (
            f" · R$ {entry.expected_amount:,.2f}"
            if entry.expected_amount is not None
            else ""
        )
        alerts.append(
            ProactiveAlert(
                dedupe_key=f"recurring_reminder:{entry.id}:{today.isoformat()}",
                category="finance",
                title=f"Lembrete de pagamento: {entry.name}",
                body=f"Vencimento dia {entry.billing_day:02d}/{today.month:02d}{amount_suffix}.",
                url="/",
            )
        )

    # 4. Job follow-ups due today or overdue
    followups, _ = jobs_repo.get_jobs_dashboard_lists(conn, reference_date=today)
    due_followups = [
        j for j in followups if j.next_step_on is not None and j.next_step_on <= today
    ]
    for job in due_followups[:3]:
        alerts.append(
            ProactiveAlert(
                dedupe_key=f"job_followup:{job.id}:{today.isoformat()}",
                category="jobs",
                title=f"Follow-up de vaga: {job.company}",
                body=f"{job.role_title} ({job.status})",
                url="/",
            )
        )

    # 5. Morning digest (07:00 to 10:00 local time)
    if 7 <= now.hour < 10:
        ev_count = len([e for e in agenda_sec.today_events if e.status == "scheduled"])
        task_count = len(agenda_sec.pending_tasks)
        alerts.append(
            ProactiveAlert(
                dedupe_key=f"morning_digest:{today.isoformat()}",
                category="digest",
                title="Resumo matinal do Corvo",
                body=f"Hoje: {ev_count} compromisso(s) e {task_count} tarefa(s) pendente(s).",
                url="/",
            )
        )

    return alerts


def dispatch_due_notifications(
    conn: psycopg.Connection,
    settings: Settings,
    *,
    now_local: datetime | None = None,
) -> NotificationDispatchResult:
    """Evaluate due alerts, skip already-dispatched keys, and push the rest."""
    alerts = collect_due_alerts(conn, settings, now_local=now_local)
    dispatched = 0
    total_sent = 0
    total_deactivated = 0

    for alert in alerts:
        with conn.cursor() as cur:
            cur.execute(
                "select 1 from public.notification_dispatches where dedupe_key = %s",
                (alert.dedupe_key,),
            )
            if cur.fetchone() is not None:
                continue

        sent, deactivated = send_web_push_to_all(
            conn,
            settings,
            title=alert.title,
            body=alert.body,
            url=alert.url,
            tag=alert.category,
        )
        total_sent += sent
        total_deactivated += deactivated
        dispatched += 1

        with conn.cursor() as cur:
            cur.execute(
                """
                insert into public.notification_dispatches (
                    dedupe_key, category, title, body, sent_count
                )
                values (%s, %s, %s, %s, %s)
                on conflict (dedupe_key) do nothing
                """,
                (alert.dedupe_key, alert.category, alert.title, alert.body, sent),
            )

    return NotificationDispatchResult(
        alerts_evaluated=len(alerts),
        alerts_dispatched=dispatched,
        deliveries_sent=total_sent,
        deactivated_subscriptions=total_deactivated,
    )
