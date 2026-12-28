"""Pydantic schemas for application activity and external API audit logs."""

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

ActivitySource = Literal["user_action", "external_api"]
ActivityStatus = Literal["success", "error"]


class ActivityLogRead(BaseModel):
    """Single activity or external API audit log entry."""

    id: UUID
    source: ActivitySource
    module: str
    action: str
    method: str | None = None
    path: str | None = None
    provider: str | None = None
    status: ActivityStatus
    status_code: int | None = None
    duration_ms: int | None = None
    summary: str
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class ActivityLogSummary(BaseModel):
    """24-hour rolling counters for quick observability."""

    total_24h: int
    user_actions_24h: int
    external_apis_24h: int
    errors_24h: int


class ActivityLogListResponse(BaseModel):
    """Response payload for GET /activity/logs."""

    items: list[ActivityLogRead]
    summary: ActivityLogSummary
