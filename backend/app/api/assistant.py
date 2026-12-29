"""REST endpoints for the Corvo personal AI assistant and personal Markdown context vault."""

from typing import Annotated

import psycopg
from fastapi import APIRouter, Depends, Response, status

from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.repositories import assistant_context as context_repo
from app.schemas.assistant import (
    AssistantChatRequest,
    AssistantChatResponse,
    AssistantContextDocRead,
    AssistantContextDocUpsert,
    AssistantStatusRead,
)
from app.services.assistant import run_assistant_chat

router = APIRouter(prefix="/assistant", tags=["assistant"])

DbConn = Annotated[psycopg.Connection, Depends(get_db)]
AppSettings = Annotated[Settings, Depends(get_settings)]


@router.get("/status", response_model=AssistantStatusRead)
def get_assistant_status(
    conn: DbConn,
    settings: AppSettings,
) -> AssistantStatusRead:
    """Return Gemini readiness and number of active personal context documents."""
    active_count = context_repo.count_active_context_docs(conn)
    return AssistantStatusRead(
        configured=settings.is_assistant_configured,
        model=settings.gemini_model,
        active_context_docs_count=active_count,
    )


@router.get("/context-docs", response_model=list[AssistantContextDocRead])
def list_assistant_context_docs(conn: DbConn) -> list[AssistantContextDocRead]:
    """List all personal Markdown context documents (auto-seeding guided templates once)."""
    return context_repo.list_context_docs(conn)


@router.put("/context-docs/{slug}", response_model=AssistantContextDocRead)
def upsert_assistant_context_doc(
    slug: str,
    payload: AssistantContextDocUpsert,
    conn: DbConn,
) -> AssistantContextDocRead:
    """Create or update a personal Markdown context document."""
    return context_repo.upsert_context_doc(conn, slug, payload)


@router.delete(
    "/context-docs/{slug}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_assistant_context_doc(slug: str, conn: DbConn) -> Response:
    """Delete a personal Markdown context document."""
    context_repo.delete_context_doc(conn, slug)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/chat", response_model=AssistantChatResponse)
def post_assistant_chat(
    payload: AssistantChatRequest,
    conn: DbConn,
    settings: AppSettings,
) -> AssistantChatResponse:
    """Send a natural-language prompt to the Corvo strategist assistant with tool-calling."""
    return run_assistant_chat(conn, settings, payload)
