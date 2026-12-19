"""Pydantic schemas for the personal job application tracker."""

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.common import normalize_optional_text, normalize_required_text

JobStatus = Literal[
    "saved",
    "applied",
    "interviewing",
    "offer",
    "rejected",
    "withdrawn",
]


class JobApplicationCreate(BaseModel):
    """Payload to create a tracked job application."""

    company: str = Field(min_length=1, max_length=160)
    role_title: str = Field(min_length=1, max_length=200)
    url: str | None = Field(default=None, max_length=1000)
    location: str | None = Field(default=None, max_length=160)
    salary_range: str | None = Field(default=None, max_length=120)
    status: JobStatus = "saved"
    applied_on: date | None = None
    next_step_on: date | None = None
    notes: str | None = Field(default=None, max_length=3000)

    @field_validator("company")
    @classmethod
    def validate_company(cls, value: str) -> str:
        return normalize_required_text(value, "Empresa")

    @field_validator("role_title")
    @classmethod
    def validate_role_title(cls, value: str) -> str:
        return normalize_required_text(value, "Cargo / vaga")

    @field_validator("url", "location", "salary_range", "notes")
    @classmethod
    def validate_optional(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)


class JobApplicationUpdate(BaseModel):
    """Payload for partial updates to a job application."""

    model_config = ConfigDict(extra="forbid")

    company: str | None = Field(default=None, min_length=1, max_length=160)
    role_title: str | None = Field(default=None, min_length=1, max_length=200)
    url: str | None = Field(default=None, max_length=1000)
    location: str | None = Field(default=None, max_length=160)
    salary_range: str | None = Field(default=None, max_length=120)
    status: JobStatus | None = None
    applied_on: date | None = None
    next_step_on: date | None = None
    notes: str | None = Field(default=None, max_length=3000)

    @field_validator("company")
    @classmethod
    def validate_company(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Empresa não pode ser nula.")
        return normalize_required_text(value, "Empresa")

    @field_validator("role_title")
    @classmethod
    def validate_role_title(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Cargo / vaga não pode ser nulo.")
        return normalize_required_text(value, "Cargo / vaga")

    @field_validator("url", "location", "salary_range", "notes")
    @classmethod
    def validate_optional(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)

    @field_validator("status")
    @classmethod
    def validate_status(cls, value: JobStatus | None) -> JobStatus | None:
        if value is None:
            raise ValueError("Status não pode ser nulo.")
        return value


class JobApplicationRead(BaseModel):
    """Serialized job application returned by the API."""

    id: UUID
    company: str
    role_title: str
    url: str | None
    location: str | None
    salary_range: str | None
    status: JobStatus
    applied_on: date | None
    next_step_on: date | None
    notes: str | None
    created_at: datetime
    updated_at: datetime


class JobImportRequest(BaseModel):
    """Payload to import a job application automatically from its public URL."""

    url: str = Field(min_length=8, max_length=1000)

    @field_validator("url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        cleaned = normalize_required_text(value, "Link da vaga")
        if not cleaned.startswith(("http://", "https://")):
            raise ValueError("O link da vaga deve começar com http:// ou https://.")
        return cleaned


class JobFunnelSummary(BaseModel):
    """Aggregated counts by funnel stage."""

    total: int
    saved: int
    applied: int
    interviewing: int
    offer: int
    rejected: int
    withdrawn: int
    upcoming_followups: int
