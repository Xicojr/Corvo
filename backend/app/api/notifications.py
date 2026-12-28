"""REST endpoints for PWA Web Push subscriptions and proactive agent dispatches."""

import secrets
from typing import Annotated

import psycopg
from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status

from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.schemas.notifications import (
    NotificationDispatchResult,
    NotificationStatusRead,
    PushSubscriptionCreate,
    PushUnsubscribeRequest,
)
from app.services.notifications import (
    deactivate_push_subscription,
    dispatch_due_notifications,
    get_notification_status,
    send_web_push_to_all,
    upsert_push_subscription,
)

router = APIRouter(prefix="/notifications", tags=["notifications"])
cron_router = APIRouter(prefix="/notifications", tags=["notifications"])

DbConn = Annotated[psycopg.Connection, Depends(get_db)]
AppSettings = Annotated[Settings, Depends(get_settings)]


@router.get("/status", response_model=NotificationStatusRead)
def notifications_status(conn: DbConn, settings: AppSettings) -> NotificationStatusRead:
    """Return Web Push VAPID readiness and active subscribed device count."""
    return get_notification_status(conn, settings)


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
        title="Corvo · Notificações ativas",
        body="Tudo certo! Você receberá lembretes de compromissos, faturas e vagas neste dispositivo.",
        url="/",
        tag="test",
    )
    return NotificationDispatchResult(
        alerts_evaluated=1,
        alerts_dispatched=1,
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
    """Trigger proactive notifications from Vercel Cron / external scheduler via CRON_SECRET."""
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
