"""Web Push delivery (VAPID) and ADHD-friendly proactive alert engine for Corvo."""

from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from datetime import time as dt_time
from typing import Any
from zoneinfo import ZoneInfo

import psycopg
from psycopg.rows import dict_row
from pywebpush import WebPushException, webpush

from app.core.config import Settings
from app.core.errors import BusinessRuleError
from app.repositories import agenda as agenda_repo
from app.repositories import finance as finance_repo
from app.repositories import jobs as jobs_repo
from app.schemas.agenda import AgendaEventRead
from app.schemas.notifications import (
    NotificationCategory,
    NotificationDispatchResult,
    NotificationPreferencesRead,
    NotificationPreferencesUpdate,
    NotificationStatusRead,
    PushSubscriptionCreate,
    UpcomingNotificationPreview,
)
from app.services.activity_log import record_external_api_call

logger = logging.getLogger(__name__)

_FIXED_LIVE_KEYWORDS: tuple[str, ...] = (
    "AULA AO VIVO",
    "TURMA FIXA",
    "PSICÓLOGO",
    "PSICOLOGO",
    "TERAPIA",
    "WEBINAR",
)


@dataclass(frozen=True)
class ProactiveAlert:
    """Single deduplicated alert candidate evaluated by the proactive agent."""

    dedupe_key: str
    category: NotificationCategory
    title: str
    body: str
    url: str = "/"
    tag: str = "corvo"
    renotify: bool = True


def _parse_hhmm(value: str) -> dt_time:
    parts = value.strip().split(":")
    hh = int(parts[0])
    mm = int(parts[1])
    if not (0 <= hh <= 23 and 0 <= mm <= 59):
        raise BusinessRuleError(f"Horário inválido: {value}. Use o formato HH:MM.")
    return dt_time(hh, mm)


def _format_db_time(val: Any, fallback: str) -> str:
    if isinstance(val, dt_time):
        return val.strftime("%H:%M")
    if isinstance(val, str) and len(val) >= 5:
        return val[:5]
    return fallback


def get_notification_preferences(
    conn: psycopg.Connection,
    settings: Settings,
    *,
    now_local: datetime | None = None,
) -> NotificationPreferencesRead:
    """Fetch singleton notification strategy preferences (creating defaults if absent)."""
    tz = ZoneInfo(settings.default_timezone)
    today = (now_local or datetime.now(tz)).date()

    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            insert into public.notification_preferences (id)
            values (1)
            on conflict (id) do nothing
            """
        )
        cur.execute(
            """
            select
                routine_wrapup_enabled,
                routine_start_enabled,
                critical_deadlines_enabled,
                finance_and_jobs_enabled,
                quiet_hours_enabled,
                quiet_start_time,
                quiet_end_time,
                pause_routine_on
            from public.notification_preferences
            where id = 1
            """
        )
        row = cur.fetchone()

    if not row:
        return NotificationPreferencesRead()

    pause_on: date | None = row["pause_routine_on"]
    return NotificationPreferencesRead(
        routine_wrapup_enabled=bool(row["routine_wrapup_enabled"]),
        routine_start_enabled=bool(row["routine_start_enabled"]),
        critical_deadlines_enabled=bool(row["critical_deadlines_enabled"]),
        finance_and_jobs_enabled=bool(row["finance_and_jobs_enabled"]),
        quiet_hours_enabled=bool(row["quiet_hours_enabled"]),
        quiet_start_time=_format_db_time(row["quiet_start_time"], "22:00"),
        quiet_end_time=_format_db_time(row["quiet_end_time"], "04:35"),
        pause_routine_today=(pause_on == today),
        pause_routine_on=pause_on,
    )


def update_notification_preferences(
    conn: psycopg.Connection,
    settings: Settings,
    payload: NotificationPreferencesUpdate,
    *,
    now_local: datetime | None = None,
) -> NotificationPreferencesRead:
    """Update notification strategy toggles, quiet hours, or 1-day routine pause."""
    tz = ZoneInfo(settings.default_timezone)
    today = (now_local or datetime.now(tz)).date()
    current = get_notification_preferences(conn, settings, now_local=now_local)

    next_wrapup = (
        payload.routine_wrapup_enabled
        if payload.routine_wrapup_enabled is not None
        else current.routine_wrapup_enabled
    )
    next_start = (
        payload.routine_start_enabled
        if payload.routine_start_enabled is not None
        else current.routine_start_enabled
    )
    next_deadlines = (
        payload.critical_deadlines_enabled
        if payload.critical_deadlines_enabled is not None
        else current.critical_deadlines_enabled
    )
    next_fin_jobs = (
        payload.finance_and_jobs_enabled
        if payload.finance_and_jobs_enabled is not None
        else current.finance_and_jobs_enabled
    )
    next_quiet = (
        payload.quiet_hours_enabled
        if payload.quiet_hours_enabled is not None
        else current.quiet_hours_enabled
    )
    next_quiet_start = (
        _parse_hhmm(payload.quiet_start_time)
        if payload.quiet_start_time is not None
        else _parse_hhmm(current.quiet_start_time)
    )
    next_quiet_end = (
        _parse_hhmm(payload.quiet_end_time)
        if payload.quiet_end_time is not None
        else _parse_hhmm(current.quiet_end_time)
    )

    if payload.pause_routine_today is True:
        next_pause_on: date | None = today
    elif payload.pause_routine_today is False:
        next_pause_on = None
    else:
        next_pause_on = current.pause_routine_on

    with conn.cursor() as cur:
        cur.execute(
            """
            insert into public.notification_preferences (
                id,
                routine_wrapup_enabled,
                routine_start_enabled,
                critical_deadlines_enabled,
                finance_and_jobs_enabled,
                quiet_hours_enabled,
                quiet_start_time,
                quiet_end_time,
                pause_routine_on,
                updated_at
            )
            values (1, %s, %s, %s, %s, %s, %s, %s, %s, now())
            on conflict (id) do update set
                routine_wrapup_enabled = excluded.routine_wrapup_enabled,
                routine_start_enabled = excluded.routine_start_enabled,
                critical_deadlines_enabled = excluded.critical_deadlines_enabled,
                finance_and_jobs_enabled = excluded.finance_and_jobs_enabled,
                quiet_hours_enabled = excluded.quiet_hours_enabled,
                quiet_start_time = excluded.quiet_start_time,
                quiet_end_time = excluded.quiet_end_time,
                pause_routine_on = excluded.pause_routine_on,
                updated_at = now()
            """,
            (
                next_wrapup,
                next_start,
                next_deadlines,
                next_fin_jobs,
                next_quiet,
                next_quiet_start,
                next_quiet_end,
                next_pause_on,
            ),
        )

    return get_notification_preferences(conn, settings, now_local=now_local)


def get_notification_status(
    conn: psycopg.Connection,
    settings: Settings,
    *,
    now_local: datetime | None = None,
) -> NotificationStatusRead:
    """Return VAPID readiness, public key, active device count, and preferences."""
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            "select count(*)::int as cnt from public.push_subscriptions where is_active = true"
        )
        row = cur.fetchone()
    count = int(row["cnt"]) if row else 0
    prefs = get_notification_preferences(conn, settings, now_local=now_local)
    return NotificationStatusRead(
        configured=settings.is_web_push_configured,
        vapid_public_key=settings.vapid_public_key.strip()
        if settings.vapid_public_key
        else None,
        active_subscriptions_count=count,
        preferences=prefs,
    )


def upsert_push_subscription(
    conn: psycopg.Connection,
    payload: PushSubscriptionCreate,
    *,
    user_agent: str | None = None,
) -> int:
    """Store or reactivate a browser Web Push subscription and return active count."""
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
    return int(row["cnt"]) if row else 0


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
    renotify: bool = True,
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
            "renotify": renotify,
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
                summary=f"Push enviado [{tag}]: {title[:70]}",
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


def _is_in_quiet_hours(local_time: dt_time, prefs: NotificationPreferencesRead) -> bool:
    if not prefs.quiet_hours_enabled:
        return False
    start_t = _parse_hhmm(prefs.quiet_start_time)
    end_t = _parse_hhmm(prefs.quiet_end_time)
    if start_t <= end_t:
        return start_t <= local_time < end_t
    return local_time >= start_t or local_time < end_t


def _is_fixed_live_event(evt: AgendaEventRead) -> bool:
    if not evt.is_routine:
        return True
    desc_up = (evt.description or "").upper()
    if "[HORÁRIO FIXO" in desc_up or "[HORARIO FIXO" in desc_up:
        return True
    title_up = evt.title.upper()
    return any(kw in title_up for kw in _FIXED_LIVE_KEYWORDS)


def _resolve_deadline_bucket(days_remaining: int) -> str | None:
    """Map days_remaining to a deduplicated escalation bucket (D-30, D-14, D-7, D-3, D-1, D-0)."""
    if 22 <= days_remaining <= 30:
        return "d30"
    if 8 <= days_remaining <= 14:
        return "d14"
    if 4 <= days_remaining <= 7:
        return "d7"
    if days_remaining == 3:
        return "d3"
    if days_remaining == 1:
        return "d1"
    if days_remaining == 0:
        return "d0"
    return None


def _human_countdown_label(days_remaining: int) -> str:
    if days_remaining == 0:
        return "É hoje"
    if days_remaining == 1:
        return "É amanhã"
    return f"Faltam {days_remaining} dias"


def _build_wrapup_body(
    evt: AgendaEventRead,
    next_evt: AgendaEventRead | None,
    tz: ZoneInfo,
) -> str:
    evt_end = evt.ends_at.astimezone(tz)
    end_hhmm = evt_end.strftime("%H:%M")
    if next_evt is None:
        return f"Encerra às {end_hhmm} — último compromisso programado do dia."
    next_start = next_evt.starts_at.astimezone(tz)
    next_hhmm = next_start.strftime("%H:%M")
    gap_min = max(0, int((next_start - evt_end).total_seconds() // 60))
    fixed_prefix = "[FIXO] " if _is_fixed_live_event(next_evt) else ""
    if gap_min > 0:
        return (
            f"Encerra às {end_hhmm} ({gap_min} min de respiro). "
            f"Próxima às {next_hhmm}: {fixed_prefix}{next_evt.title}."
        )
    return f"Encerra às {end_hhmm}. Em seguida às {next_hhmm}: {fixed_prefix}{next_evt.title}."


def _build_start_body(evt: AgendaEventRead, tz: ZoneInfo) -> str:
    evt_start = evt.starts_at.astimezone(tz)
    evt_end = evt.ends_at.astimezone(tz)
    duration_min = int((evt_end - evt_start).total_seconds() // 60)
    if _is_fixed_live_event(evt):
        return (
            f"Horário fixo às {evt_start.strftime('%H:%M')} "
            f"(até {evt_end.strftime('%H:%M')}) — hora de entrar."
        )
    if duration_min >= 30:
        return f"Janela das {evt_start.strftime('%H:%M')} às {evt_end.strftime('%H:%M')} pronta para iniciar."
    return f"Lembrete programado para {evt_start.strftime('%H:%M')}."


def collect_due_alerts(
    conn: psycopg.Connection,
    settings: Settings,
    *,
    now_local: datetime | None = None,
) -> list[ProactiveAlert]:
    """Evaluate due routine transitions, escalated deadlines, finance, and job alerts."""
    tz = ZoneInfo(settings.default_timezone)
    now = (now_local or datetime.now(tz)).astimezone(tz)
    today = now.date()
    prefs = get_notification_preferences(conn, settings, now_local=now)

    # 0. Strict sleep protection (default 22:00 to 04:35)
    if _is_in_quiet_hours(now.timetz().replace(tzinfo=None), prefs):
        return []

    alerts: list[ProactiveAlert] = []
    agenda_sec = agenda_repo.get_agenda_dashboard_section(
        conn,
        reference_date=today,
        timezone_name=settings.default_timezone,
        google_calendar_enabled=settings.google_calendar_enabled,
    )

    scheduled_today = sorted(
        [e for e in agenda_sec.today_events if e.status == "scheduled" and not e.all_day],
        key=lambda e: e.starts_at,
    )

    # 1. ADHD Routine & Appointment Transitions (-10m wrap-up, -15m isolated fixed live, -5m start)
    #    Uses single replacement tag `corvo-routine-live` so lock-screen cards never stack up.
    if not prefs.pause_routine_today:
        for idx, evt in enumerate(scheduled_today):
            evt_start = evt.starts_at.astimezone(tz)
            evt_end = evt.ends_at.astimezone(tz)
            duration_min = int((evt_end - evt_start).total_seconds() // 60)
            next_evt = next(
                (
                    cand
                    for cand in scheduled_today[idx + 1 :]
                    if cand.starts_at.astimezone(tz) >= evt_end
                ),
                None,
            )
            prev_evt = next(
                (
                    cand
                    for cand in reversed(scheduled_today[:idx])
                    if cand.ends_at.astimezone(tz) <= evt_start
                ),
                None,
            )

            # 1A. Wrap-up alert: 10 min before current block ends (only for blocks >= 30 min)
            if prefs.routine_wrapup_enabled and duration_min >= 30:
                secs_to_end = (evt_end - now).total_seconds()
                if now >= evt_start and 0 < secs_to_end <= 10 * 60:
                    alerts.append(
                        ProactiveAlert(
                            dedupe_key=f"event_wrapup10:{evt.id}:{today.isoformat()}",
                            category="agenda",
                            title=f"Reta final (10 min): {evt.title}",
                            body=_build_wrapup_body(evt, next_evt, tz),
                            url="/",
                            tag="corvo-routine-live",
                            renotify=True,
                        )
                    )

            # 1B. Isolated fixed/live commitment pre-alert: 15 min before start (when after >35m free window)
            if prefs.routine_start_enabled and _is_fixed_live_event(evt):
                gap_from_prev_min = (
                    int((evt_start - prev_evt.ends_at.astimezone(tz)).total_seconds() // 60)
                    if prev_evt is not None
                    else 999
                )
                secs_to_start = (evt_start - now).total_seconds()
                if gap_from_prev_min > 35 and 5 * 60 < secs_to_start <= 15 * 60:
                    alerts.append(
                        ProactiveAlert(
                            dedupe_key=f"event_live15:{evt.id}:{today.isoformat()}",
                            category="agenda",
                            title=f"Em 15 min ({evt_start.strftime('%H:%M')}): {evt.title}",
                            body="Compromisso com horário fixo ao vivo — prepare ambiente e acesso.",
                            url="/",
                            tag="corvo-routine-live",
                            renotify=True,
                        )
                    )

            # 1C. Start-soon alert: 5 min before block starts
            if prefs.routine_start_enabled:
                secs_to_start = (evt_start - now).total_seconds()
                if 0 <= secs_to_start <= 5 * 60:
                    alerts.append(
                        ProactiveAlert(
                            dedupe_key=f"event_start5:{evt.id}:{today.isoformat()}",
                            category="agenda",
                            title=f"Em 5 min ({evt_start.strftime('%H:%M')}): {evt.title}",
                            body=_build_start_body(evt, tz),
                            url="/",
                            tag="corvo-routine-live",
                            renotify=True,
                        )
                    )

    # 2. Critical Deadlines, Contest Registrations, Exams & Unique Events Escalation Ladder
    #    (D-30, D-14, D-7, D-3, D-1, D-0 at 08:05+ morning, plus 14:30+ D-0 afternoon safety net)
    is_morning_ready = (now.hour, now.minute) >= (8, 5)
    is_afternoon_ready = (now.hour, now.minute) >= (14, 30)

    if prefs.critical_deadlines_enabled:
        active_milestones = agenda_repo.list_milestones(
            conn, status="active", reference_date=today
        )
        milestone_dates_by_id = {ms.id: ms.target_date for ms in active_milestones}

        # 2A. Milestones / Datas-Chave (Provas, Certificações, Casamento)
        if is_morning_ready:
            for ms in active_milestones:
                bucket = _resolve_deadline_bucket(ms.days_remaining)
                if bucket is None:
                    continue
                when_msg = _human_countdown_label(ms.days_remaining)
                progress_hint = (
                    f" · Progresso do plano: {ms.progress_percent}%."
                    if ms.total_items > 0
                    else "."
                )
                alerts.append(
                    ProactiveAlert(
                        dedupe_key=f"milestone_countdown:{ms.id}:{bucket}",
                        category="agenda",
                        title=f"Data-chave: {ms.title}",
                        body=f"{when_msg} ({ms.target_date.strftime('%d/%m/%Y')}){progress_hint}",
                        url="/",
                        tag=f"corvo-milestone-{ms.id}",
                        renotify=True,
                    )
                )

            # 2B. Unique Non-Routine Events (Webinars, Vencimento Trial, Eventos Únicos)
            unique_events = agenda_repo.list_events(
                conn,
                status="scheduled",
                is_routine=False,
                start_date=today,
                end_date=today + timedelta(days=30),
                timezone_name=settings.default_timezone,
                limit=100,
            )
            for uevt in unique_events:
                evt_local_start = uevt.starts_at.astimezone(tz)
                evt_date = evt_local_start.date()
                if (
                    uevt.milestone_id is not None
                    and milestone_dates_by_id.get(uevt.milestone_id) == evt_date
                ):
                    # Already covered by the Milestone countdown on the exact same date
                    continue
                days_rem = (evt_date - today).days
                bucket = _resolve_deadline_bucket(days_rem)
                if bucket is None:
                    continue
                when_msg = _human_countdown_label(days_rem)
                time_label = (
                    "" if uevt.all_day else f" às {evt_local_start.strftime('%H:%M')}"
                )
                alerts.append(
                    ProactiveAlert(
                        dedupe_key=f"unique_event_countdown:{uevt.id}:{bucket}",
                        category="agenda",
                        title=f"Evento importante: {uevt.title}",
                        body=f"{when_msg} ({evt_date.strftime('%d/%m/%Y')}{time_label}).",
                        url="/",
                        tag=f"corvo-event-{uevt.id}",
                        renotify=True,
                    )
                )

        # 2C. High / Urgent One-Off Tasks (Inscrições de Concursos, Isenção, GRUs, Certidão)
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                """
                select id, title, due_on, priority
                from public.tasks
                where status = 'pending'
                  and is_routine = false
                  and parent_task_id is null
                  and due_on is not null
                  and priority in ('urgent', 'high')
                  and due_on <= %s
                order by due_on asc
                """,
                (today + timedelta(days=30),),
            )
            critical_tasks = cur.fetchall()

        for task in critical_tasks:
            task_id = task["id"]
            task_title = str(task["title"])
            due_on: date = task["due_on"]
            priority = str(task["priority"])
            days_rem = (due_on - today).days
            prio_label = "Urgente" if priority == "urgent" else "Alta prioridade"

            if is_morning_ready:
                if days_rem >= 0:
                    bucket = _resolve_deadline_bucket(days_rem)
                    if bucket is not None:
                        when_msg = _human_countdown_label(days_rem)
                        alerts.append(
                            ProactiveAlert(
                                dedupe_key=f"critical_task_countdown:{task_id}:{bucket}",
                                category="agenda",
                                title=f"{when_msg}: {task_title}",
                                body=f"Prazo em {due_on.strftime('%d/%m/%Y')} ({prio_label}).",
                                url="/",
                                tag=f"corvo-task-{task_id}",
                                renotify=True,
                            )
                        )
                else:
                    alerts.append(
                        ProactiveAlert(
                            dedupe_key=f"critical_task_overdue:{task_id}:{today.isoformat()}",
                            category="agenda",
                            title=f"Prazo vencido ({abs(days_rem)}d): {task_title}",
                            body=f"Estava previsto para {due_on.strftime('%d/%m/%Y')} e segue pendente.",
                            url="/",
                            tag=f"corvo-task-{task_id}",
                            renotify=True,
                        )
                    )

            # D-0 Afternoon Safety Net (14:30+) if critical deadline is still pending today!
            if days_rem == 0 and is_afternoon_ready:
                alerts.append(
                    ProactiveAlert(
                        dedupe_key=f"critical_task_d0_pm:{task_id}:{today.isoformat()}",
                        category="agenda",
                        title=f"Última chamada hoje: {task_title}",
                        body="O prazo vence hoje e esta tarefa ainda consta como pendente no Corvo.",
                        url="/",
                        tag=f"corvo-task-{task_id}",
                        renotify=True,
                    )
                )

    # 3. Finance, Jobs & Morning Digest
    if prefs.finance_and_jobs_enabled:
        if is_morning_ready:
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
                            dedupe_key=f"invoice_due:{inv.card.id}:{inv.invoice_month}:{today.isoformat() if days_left <= 1 else 'd3'}",
                            category="finance",
                            title=f"Fatura {inv.card.name} {when_label}",
                            body=f"Total de R$ {inv.total_amount:,.2f} · vencimento {inv.due_date.strftime('%d/%m')}.",
                            url="/",
                            tag=f"corvo-invoice-{inv.card.id}",
                        )
                    )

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
                        tag="corvo-finance-vars",
                    )
                )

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
                        tag=f"corvo-recurring-{entry.id}",
                    )
                )

            followups, _ = jobs_repo.get_jobs_dashboard_lists(conn, reference_date=today)
            due_followups = [
                j
                for j in followups
                if j.next_step_on is not None and j.next_step_on <= today
            ]
            for job in due_followups[:3]:
                alerts.append(
                    ProactiveAlert(
                        dedupe_key=f"job_followup:{job.id}:{today.isoformat()}",
                        category="jobs",
                        title=f"Follow-up de vaga: {job.company}",
                        body=f"{job.role_title} ({job.status})",
                        url="/",
                        tag=f"corvo-job-{job.id}",
                    )
                )

        if 7 <= now.hour < 10:
            ev_count = len(scheduled_today)
            task_count = len(agenda_sec.pending_tasks)
            alerts.append(
                ProactiveAlert(
                    dedupe_key=f"morning_digest:{today.isoformat()}",
                    category="digest",
                    title="Resumo matinal do Corvo",
                    body=f"Hoje: {ev_count} compromisso(s) e {task_count} tarefa(s) pendente(s).",
                    url="/",
                    tag="corvo-morning-digest",
                )
            )

    return alerts


def preview_upcoming_notifications(
    conn: psycopg.Connection,
    settings: Settings,
    *,
    now_local: datetime | None = None,
    limit: int = 6,
) -> list[UpcomingNotificationPreview]:
    """Compute a live preview of the next scheduled routine & deadline alerts from real user data."""
    tz = ZoneInfo(settings.default_timezone)
    now = (now_local or datetime.now(tz)).astimezone(tz)
    today = now.date()
    prefs = get_notification_preferences(conn, settings, now_local=now)
    previews: list[UpcomingNotificationPreview] = []

    # 1. Next routine transitions remaining today (or tomorrow if today is finished)
    if not prefs.pause_routine_today and (
        prefs.routine_wrapup_enabled or prefs.routine_start_enabled
    ):
        for day_offset in (0, 1):
            ref_date = today + timedelta(days=day_offset)
            day_label = "Hoje" if day_offset == 0 else "Amanhã"
            sec = agenda_repo.get_agenda_dashboard_section(
                conn,
                reference_date=ref_date,
                timezone_name=settings.default_timezone,
                google_calendar_enabled=settings.google_calendar_enabled,
            )
            day_events = sorted(
                [e for e in sec.today_events if e.status == "scheduled" and not e.all_day],
                key=lambda e: e.starts_at,
            )
            for idx, evt in enumerate(day_events):
                evt_start = evt.starts_at.astimezone(tz)
                evt_end = evt.ends_at.astimezone(tz)
                duration_min = int((evt_end - evt_start).total_seconds() // 60)
                prev_evt = next(
                    (
                        cand
                        for cand in reversed(day_events[:idx])
                        if cand.ends_at.astimezone(tz) <= evt_start
                    ),
                    None,
                )
                next_evt = next(
                    (
                        cand
                        for cand in day_events[idx + 1 :]
                        if cand.starts_at.astimezone(tz) >= evt_end
                    ),
                    None,
                )

                if prefs.routine_start_enabled and _is_fixed_live_event(evt):
                    gap_prev = (
                        int(
                            (
                                evt_start - prev_evt.ends_at.astimezone(tz)
                            ).total_seconds()
                            // 60
                        )
                        if prev_evt is not None
                        else 999
                    )
                    prep_at = evt_start - timedelta(minutes=15)
                    if gap_prev > 35 and prep_at > now:
                        previews.append(
                            UpcomingNotificationPreview(
                                kind="live_prep",
                                scheduled_for=f"{day_label} · {prep_at.strftime('%H:%M')}",
                                title=f"Em 15 min ({evt_start.strftime('%H:%M')}): {evt.title}",
                                body="Compromisso com horário fixo ao vivo — prepare ambiente e acesso.",
                                tag="corvo-routine-live",
                            )
                        )

                if prefs.routine_start_enabled:
                    start_alert_at = evt_start - timedelta(minutes=5)
                    if start_alert_at > now:
                        previews.append(
                            UpcomingNotificationPreview(
                                kind="routine_start",
                                scheduled_for=f"{day_label} · {start_alert_at.strftime('%H:%M')}",
                                title=f"Em 5 min ({evt_start.strftime('%H:%M')}): {evt.title}",
                                body=_build_start_body(evt, tz),
                                tag="corvo-routine-live",
                            )
                        )

                if prefs.routine_wrapup_enabled and duration_min >= 30:
                    wrapup_at = evt_end - timedelta(minutes=10)
                    if wrapup_at > now:
                        previews.append(
                            UpcomingNotificationPreview(
                                kind="routine_wrapup",
                                scheduled_for=f"{day_label} · {wrapup_at.strftime('%H:%M')}",
                                title=f"Reta final (10 min): {evt.title}",
                                body=_build_wrapup_body(evt, next_evt, tz),
                                tag="corvo-routine-live",
                            )
                        )

                if len(previews) >= 3:
                    break
            if len(previews) >= 3:
                break

    # 2. Next critical contest / deadline / milestone alerts
    if prefs.critical_deadlines_enabled:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                """
                select id, title, due_on, priority
                from public.tasks
                where status = 'pending'
                  and is_routine = false
                  and parent_task_id is null
                  and due_on is not null
                  and priority in ('urgent', 'high')
                  and due_on >= %s
                order by due_on asc
                limit 3
                """,
                (today,),
            )
            upcoming_tasks = cur.fetchall()

        for task in upcoming_tasks:
            due_on: date = task["due_on"]
            days_rem = (due_on - today).days
            next_trigger_days = next(
                (t for t in (30, 14, 7, 3, 1, 0) if t <= days_rem),
                0,
            )
            alert_date = due_on - timedelta(days=next_trigger_days)
            if alert_date < today or (
                alert_date == today and (now.hour, now.minute) >= (8, 5)
            ):
                # Current bucket triggers on next 08:05 check (or next stage)
                stage_label = f"D-{days_rem} · 08:05"
            else:
                stage_label = f"{alert_date.strftime('%d/%m')} · 08:05 (D-{next_trigger_days})"
            previews.append(
                UpcomingNotificationPreview(
                    kind="deadline_escalation",
                    scheduled_for=stage_label,
                    title=str(task["title"]),
                    body=f"Escada D-14 → D-0 ativa até {due_on.strftime('%d/%m/%Y')}.",
                    tag=f"corvo-task-{task['id']}",
                )
            )

    return previews[:limit]


def dispatch_due_notifications(
    conn: psycopg.Connection,
    settings: Settings,
    *,
    now_local: datetime | None = None,
) -> NotificationDispatchResult:
    """Evaluate due alerts, skip already-dispatched keys, and push to active devices.

    Deduplication keys are only committed when at least one active device received
    the push (`sent > 0`), preventing alerts from being burned before a phone is subscribed.
    """
    alerts = collect_due_alerts(conn, settings, now_local=now_local)
    if not alerts:
        return NotificationDispatchResult(
            alerts_evaluated=0,
            alerts_dispatched=0,
            deliveries_sent=0,
            deactivated_subscriptions=0,
        )

    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            "select count(*)::int as cnt from public.push_subscriptions where is_active = true"
        )
        sub_row = cur.fetchone()
    if not sub_row or int(sub_row["cnt"]) == 0:
        return NotificationDispatchResult(
            alerts_evaluated=len(alerts),
            alerts_dispatched=0,
            deliveries_sent=0,
            deactivated_subscriptions=0,
        )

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
            tag=alert.tag,
            renotify=alert.renotify,
        )
        total_sent += sent
        total_deactivated += deactivated

        if sent > 0:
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
