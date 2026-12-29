"""Pydantic schemas for the personal AI assistant (chat, tool-calling & personal context .md vault)."""

import re
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.common import normalize_required_text

AssistantRole = Literal["user", "assistant"]
MutatedModule = Literal["finance", "agenda", "jobs", "context"]

_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{1,63}$")


def normalize_doc_slug(raw: str) -> str:
    """Normalize a Markdown filename/slug (e.g. '05-estado-atual.md' -> '05-estado-atual.md')."""
    cleaned = raw.strip().lower()
    if not cleaned.endswith(".md"):
        cleaned = f"{cleaned}.md"
    if not _SLUG_RE.match(cleaned):
        raise ValueError(
            "O nome do arquivo deve conter apenas letras minúsculas, números, '-', '_' ou '.' (ex.: '05-estado-atual.md')."
        )
    return cleaned


class AssistantStatusRead(BaseModel):
    """Configuration readiness of the personal AI assistant."""

    configured: bool
    model: str
    active_context_docs_count: int = 0


class AssistantContextDocUpsert(BaseModel):
    """Payload to create or update a personal Markdown context file."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=140)
    content: str = Field(default="", max_length=16000)
    is_active: bool = True
    sort_order: int = Field(default=10, ge=0, le=999)

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        return normalize_required_text(value, "Título do documento")


class AssistantContextDocRead(BaseModel):
    """Serialized personal Markdown context document."""

    id: UUID
    slug: str
    title: str
    content: str
    is_active: bool
    sort_order: int
    created_at: datetime
    updated_at: datetime


class AssistantHistoryMessage(BaseModel):
    """Single prior message in the conversation history."""

    model_config = ConfigDict(extra="forbid")

    role: AssistantRole
    content: str = Field(min_length=1, max_length=4000)

    @field_validator("content")
    @classmethod
    def validate_content(cls, value: str) -> str:
        return normalize_required_text(value, "Mensagem do histórico")


class AssistantChatRequest(BaseModel):
    """Payload to send a message to the Corvo personal assistant."""

    model_config = ConfigDict(extra="forbid")

    message: str = Field(min_length=1, max_length=4000)
    history: list[AssistantHistoryMessage] = Field(default_factory=list, max_length=16)

    @field_validator("message")
    @classmethod
    def validate_message(cls, value: str) -> str:
        return normalize_required_text(value, "Mensagem")


class AssistantToolExecution(BaseModel):
    """Human-readable summary of a tool call executed during the turn."""

    tool: str
    summary: str


class AssistantChatResponse(BaseModel):
    """Assistant reply along with executed domain actions and mutated modules."""

    reply: str
    actions_executed: list[AssistantToolExecution] = Field(default_factory=list)
    mutated_modules: list[MutatedModule] = Field(default_factory=list)
