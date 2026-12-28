"""Pydantic schemas for the personal AI assistant (chat & tool-calling)."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.common import normalize_required_text

AssistantRole = Literal["user", "assistant"]
MutatedModule = Literal["finance", "agenda", "jobs"]


class AssistantStatusRead(BaseModel):
    """Configuration readiness of the personal AI assistant."""

    configured: bool
    model: str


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

    message: str = Field(min_length=1, max_length=2000)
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
