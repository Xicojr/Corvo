"""REST endpoints for the Corvo personal AI assistant."""

from typing import Annotated

import psycopg
from fastapi import APIRouter, Depends

from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.schemas.assistant import (
    AssistantChatRequest,
    AssistantChatResponse,
    AssistantStatusRead,
)
from app.services.assistant import run_assistant_chat

router = APIRouter(prefix="/assistant", tags=["assistant"])

DbConn = Annotated[psycopg.Connection, Depends(get_db)]
AppSettings = Annotated[Settings, Depends(get_settings)]


@router.get("/status", response_model=AssistantStatusRead)
def get_assistant_status(settings: AppSettings) -> AssistantStatusRead:
    """Return whether the AI assistant has a configured Gemini API key."""
    return AssistantStatusRead(
        configured=settings.is_assistant_configured,
        model=settings.gemini_model,
    )


@router.post("/chat", response_model=AssistantChatResponse)
def post_assistant_chat(
    payload: AssistantChatRequest,
    conn: DbConn,
    settings: AppSettings,
) -> AssistantChatResponse:
    """Send a natural-language prompt to the Corvo assistant with tool-calling."""
    return run_assistant_chat(conn, settings, payload)
