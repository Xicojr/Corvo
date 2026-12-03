"""Response schema for the health check endpoint."""

from typing import Literal

from pydantic import BaseModel


class HealthResponse(BaseModel):
    """Service health status payload."""

    status: Literal["ok"]
    service: str
    version: str
    environment: str
    database_configured: bool


class DatabaseHealthResponse(BaseModel):
    """Database connectivity status payload."""

    status: Literal["ok"]
    database: Literal["connected"]
