"""REST endpoints to inspect application activity and external API audit logs."""

from typing import Annotated

import psycopg
from fastapi import APIRouter, Depends, Query

from app.core.db import get_db
from app.schemas.activity import ActivityLogListResponse, ActivitySource, ActivityStatus
from app.services.activity_log import list_activity_logs

router = APIRouter(prefix="/activity", tags=["activity"])

DbConn = Annotated[psycopg.Connection, Depends(get_db)]


@router.get("/logs", response_model=ActivityLogListResponse)
def get_activity_logs(
    conn: DbConn,
    source: Annotated[ActivitySource | None, Query()] = None,
    module: Annotated[str | None, Query(max_length=40)] = None,
    status: Annotated[ActivityStatus | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=250)] = 100,
) -> ActivityLogListResponse:
    """Return recent user write actions and external API calls with 24h summary."""
    return list_activity_logs(
        conn,
        source=source,
        module=module,
        status=status,
        limit=limit,
    )
