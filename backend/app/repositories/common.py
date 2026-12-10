"""Shared PostgreSQL repository utilities."""

from typing import Any

from psycopg import sql
from pydantic import BaseModel


def build_update_parts(
    payload: BaseModel,
    allowed_fields: tuple[str, ...],
) -> tuple[list[sql.Composable], dict[str, Any]]:
    """Build parameterized SQL SET assignments from fields explicitly sent in payload."""
    data = payload.model_dump(include=payload.model_fields_set)
    assignments: list[sql.Composable] = []
    params: dict[str, Any] = {}

    for field in allowed_fields:
        if field in data:
            assignments.append(
                sql.SQL("{} = {}").format(sql.Identifier(field), sql.Placeholder(field))
            )
            params[field] = data[field]

    return assignments, params
