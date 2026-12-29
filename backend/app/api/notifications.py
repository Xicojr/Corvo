"""REST endpoints for PWA Web Push subscriptions, strategy preferences, and proactive dispatches."""

import secrets
from typing import Annotated

import psycopg
from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status

from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.schemas.notifications import (
    NotificationDispatchResult,
    NotificationPreferencesRead,
    NotificationPreferencesUpdate,
    NotificationStatusRead,
    PushSubscriptionCreate,
    PushUnsubscribeRequest,
    UpcomingNotificationPreview,
)
from app.services.notifications import (
    deactivate_push_subscription,
    dispatch_due_notifications,
    get_notification_preferences,
    get_notification_status,
    preview_upcoming_notifications,
    send_web_push_to_all,
    update_notification_preferences,
    upsert_push_subscription,
)

router = APIRouter(prefix="/notifications", tags=["notifications"])
cron_router = APIRouter(prefix="/notifications", tags=["notifications"])

DbConn = Annotated[psycopg.Connection, Depends(get_db)]
AppSettings = Annotated[Settings, Depends(get_settings)]


@router.get("/status", response_model=NotificationStatusRead)
def notifications_status(conn: DbConn, settings: AppSettings) -> NotificationStatusRead:
    """Return Web Push VAPID readiness, active subscribed device count, and preferences."""
    return get_notification_status(conn, settings)


@router.get("/preferences", response_model=NotificationPreferencesRead)
def read_notification_preferences(
    conn: DbConn,
    settings: AppSettings,
) -> NotificationPreferencesRead:
    """Read mobile notification strategy preferences."""
    return get_notification_preferences(conn, settings)


@router.patch("/preferences", response_model=NotificationPreferencesRead)
def patch_notification_preferences(
    payload: NotificationPreferencesUpdate,
    conn: DbConn,
    settings: AppSettings,
) -> NotificationPreferencesRead:
    """Update mobile notification strategy preferences (anti-fatigue toggles, quiet hours, 1-day pause)."""
    return update_notification_preferences(conn, settings, payload)


@router.get("/preview", response_model=list[UpcomingNotificationPreview])
def list_upcoming_notification_previews(
    conn: DbConn,
    settings: AppSettings,
) -> list[UpcomingNotificationPreview]:
    """Return a live preview of the next scheduled routine transitions and deadline alerts."""
    return preview_upcoming_notifications(conn, settings)


@router.post("/subscribe", response_model=NotificationStatusRead)
def subscribe_push(
    payload: PushSubscriptionCreate,
    request: Request,
    conn: DbConn,
    settings: AppSettings,
) -> NotificationStatusRead:
    """Register or reactivate a browser Web Push subscription."""
    upsert_push_subscription(
        conn,
        payload,
        user_agent=request.headers.get("user-agent"),
    )
    return get_notification_status(conn, settings)


@router.post("/unsubscribe", status_code=status.HTTP_204_NO_CONTENT)
def unsubscribe_push(payload: PushUnsubscribeRequest, conn: DbConn) -> Response:
    """Deactivate a browser Web Push subscription."""
    deactivate_push_subscription(conn, payload.endpoint)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/test", response_model=NotificationDispatchResult)
def test_push_notification(conn: DbConn, settings: AppSettings) -> NotificationDispatchResult:
    """Send an immediate test push notification to all active subscribed devices."""
    sent, deactivated = send_web_push_to_all(
        conn,
        settings,
        title="Corvo · Alertas ativos neste celular",
        body="Rotina (-10m/-5m) sem empilhar e escada de prazos (D-30 → D-0) prontas!",
        url="/",
        tag="corvo-test",
        renotify=True,
    )
    return NotificationDispatchResult(
        alerts_evaluated=1,
        alerts_dispatched=1 if sent > 0 else 0,
        deliveries_sent=sent,
        deactivated_subscriptions=deactivated,
    )


@router.post("/dispatch-due", response_model=NotificationDispatchResult)
def dispatch_due_authenticated(
    conn: DbConn,
    settings: AppSettings,
) -> NotificationDispatchResult:
    """Run proactive alert evaluation and send due push notifications."""
    return dispatch_due_notifications(conn, settings)


@cron_router.post("/cron-dispatch", response_model=NotificationDispatchResult)
def dispatch_due_cron(
    conn: DbConn,
    settings: AppSettings,
    authorization: Annotated[str | None, Header()] = None,
) -> NotificationDispatchResult:
    """Trigger proactive notifications from Supabase pg_cron / scheduler via CRON_SECRET."""
    expected = (settings.cron_secret or "").strip()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="CRON_SECRET não configurado no servidor.",
        )
    token = (authorization or "").removeprefix("Bearer ").strip()
    if not token or not secrets.compare_digest(token, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token de cron inválido.",
        )
    return dispatch_due_notifications(conn, settings)
