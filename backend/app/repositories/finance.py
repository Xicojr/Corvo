"""PostgreSQL repository for financial categories, transactions, and summaries."""

from datetime import date
from typing import Any
from uuid import UUID

import psycopg
from psycopg import errors as pg_errors
from psycopg import sql
from pydantic import BaseModel

from app.core.errors import BusinessRuleError, ConflictError, NotFoundError
from app.schemas.finance import (
    CategoryCreate,
    CategoryRead,
    CategoryUpdate,
    FinancialKind,
    FinancialSummary,
    TransactionCreate,
    TransactionRead,
    TransactionUpdate,
)

_CATEGORY_UPDATABLE_FIELDS = ("name", "kind", "color")
_TRANSACTION_UPDATABLE_FIELDS = (
    "category_id",
    "kind",
    "amount",
    "currency",
    "description",
    "notes",
    "occurred_on",
)

_TRANSACTION_SELECT = """
    SELECT
        t.id,
        t.category_id,
        c.name AS category_name,
        t.kind,
        t.amount,
        t.currency,
        t.description,
        t.notes,
        t.occurred_on,
        t.source,
        t.created_at,
        t.updated_at
    FROM public.financial_transactions t
    LEFT JOIN public.financial_categories c ON c.id = t.category_id
"""


def _build_update_parts(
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


def _build_transaction_where(
    *,
    kind: FinancialKind | None = None,
    category_id: UUID | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
) -> tuple[sql.Composable, dict[str, Any]]:
    """Build parameterized WHERE clause for transaction queries and summaries."""
    if start_date is not None and end_date is not None and start_date > end_date:
        raise BusinessRuleError("A data inicial não pode ser posterior à data final.")

    conditions: list[sql.Composable] = []
    params: dict[str, Any] = {}

    if kind is not None:
        conditions.append(sql.SQL("t.kind = %(kind)s"))
        params["kind"] = kind
    if category_id is not None:
        conditions.append(sql.SQL("t.category_id = %(category_id)s"))
        params["category_id"] = category_id
    if start_date is not None:
        conditions.append(sql.SQL("t.occurred_on >= %(start_date)s"))
        params["start_date"] = start_date
    if end_date is not None:
        conditions.append(sql.SQL("t.occurred_on <= %(end_date)s"))
        params["end_date"] = end_date

    if not conditions:
        return sql.SQL(""), params

    return sql.SQL(" WHERE ") + sql.SQL(" AND ").join(conditions), params


def _validate_category_compatibility(
    conn: psycopg.Connection,
    category_id: UUID | None,
    transaction_kind: FinancialKind,
) -> None:
    """Ensure the referenced category exists and matches the transaction kind."""
    if category_id is None:
        return

    category = get_category(conn, category_id)
    if category.kind != transaction_kind:
        raise BusinessRuleError(
            "A categoria selecionada não corresponde ao tipo do lançamento."
        )


def create_category(conn: psycopg.Connection, payload: CategoryCreate) -> CategoryRead:
    """Insert a new financial category."""
    query = """
        INSERT INTO public.financial_categories (name, kind, color)
        VALUES (%(name)s, %(kind)s, %(color)s)
        RETURNING id, name, kind, color, created_at, updated_at
    """
    try:
        with conn.transaction(), conn.cursor() as cur:
            cur.execute(query, payload.model_dump())
            row = cur.fetchone()
    except pg_errors.UniqueViolation as exc:
        raise ConflictError("Já existe uma categoria com este nome e tipo.") from exc

    return CategoryRead.model_validate(row)


def list_categories(
    conn: psycopg.Connection,
    kind: FinancialKind | None = None,
) -> list[CategoryRead]:
    """List financial categories ordered by kind and name."""
    query = """
        SELECT id, name, kind, color, created_at, updated_at
        FROM public.financial_categories
    """
    params: dict[str, Any] = {}
    if kind is not None:
        query += " WHERE kind = %(kind)s"
        params["kind"] = kind
    query += " ORDER BY kind ASC, lower(name) ASC"

    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()

    return [CategoryRead.model_validate(row) for row in rows]


def get_category(conn: psycopg.Connection, category_id: UUID) -> CategoryRead:
    """Fetch a single financial category by ID."""
    query = """
        SELECT id, name, kind, color, created_at, updated_at
        FROM public.financial_categories
        WHERE id = %(id)s
    """
    with conn.cursor() as cur:
        cur.execute(query, {"id": category_id})
        row = cur.fetchone()

    if row is None:
        raise NotFoundError("Categoria não encontrada.")

    return CategoryRead.model_validate(row)


def update_category(
    conn: psycopg.Connection,
    category_id: UUID,
    payload: CategoryUpdate,
) -> CategoryRead:
    """Apply partial updates to an existing financial category."""
    existing = get_category(conn, category_id)

    if (
        "kind" in payload.model_fields_set
        and payload.kind is not None
        and payload.kind != existing.kind
    ):
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT EXISTS (
                    SELECT 1
                    FROM public.financial_transactions
                    WHERE category_id = %(category_id)s AND kind <> %(kind)s
                ) AS has_conflict
                """,
                {"category_id": category_id, "kind": payload.kind},
            )
            row = cur.fetchone()
        if row and row["has_conflict"]:
            raise ConflictError(
                "Não é possível alterar o tipo de uma categoria vinculada a lançamentos existentes."
            )

    assignments, params = _build_update_parts(payload, _CATEGORY_UPDATABLE_FIELDS)
    if not assignments:
        return existing

    params["id"] = category_id
    query = sql.SQL(
        """
        UPDATE public.financial_categories
        SET {assignments}
        WHERE id = %(id)s
        RETURNING id, name, kind, color, created_at, updated_at
        """
    ).format(assignments=sql.SQL(", ").join(assignments))

    try:
        with conn.transaction(), conn.cursor() as cur:
            cur.execute(query, params)
            row = cur.fetchone()
    except pg_errors.UniqueViolation as exc:
        raise ConflictError("Já existe uma categoria com este nome e tipo.") from exc

    if row is None:
        raise NotFoundError("Categoria não encontrada.")

    return CategoryRead.model_validate(row)


def delete_category(conn: psycopg.Connection, category_id: UUID) -> None:
    """Delete a financial category by ID."""
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.financial_categories WHERE id = %(id)s RETURNING id",
            {"id": category_id},
        )
        row = cur.fetchone()

    if row is None:
        raise NotFoundError("Categoria não encontrada.")


def create_transaction(
    conn: psycopg.Connection,
    payload: TransactionCreate,
) -> TransactionRead:
    """Create a new financial transaction after validating category compatibility."""
    _validate_category_compatibility(conn, payload.category_id, payload.kind)

    query = """
        INSERT INTO public.financial_transactions (
            category_id, kind, amount, currency, description, notes, occurred_on, source
        )
        VALUES (
            %(category_id)s, %(kind)s, %(amount)s, %(currency)s,
            %(description)s, %(notes)s, %(occurred_on)s, %(source)s
        )
        RETURNING id
    """
    with conn.cursor() as cur:
        cur.execute(query, payload.model_dump())
        row = cur.fetchone()

    return get_transaction(conn, row["id"])


def list_transactions(
    conn: psycopg.Connection,
    *,
    kind: FinancialKind | None = None,
    category_id: UUID | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[TransactionRead]:
    """List financial transactions with optional filters and pagination."""
    where_clause, params = _build_transaction_where(
        kind=kind,
        category_id=category_id,
        start_date=start_date,
        end_date=end_date,
    )
    params["limit"] = limit
    params["offset"] = offset

    query = sql.SQL(
        _TRANSACTION_SELECT
        + "{where_clause} ORDER BY t.occurred_on DESC, t.created_at DESC LIMIT %(limit)s OFFSET %(offset)s"
    ).format(where_clause=where_clause)

    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()

    return [TransactionRead.model_validate(row) for row in rows]


def get_transaction(conn: psycopg.Connection, transaction_id: UUID) -> TransactionRead:
    """Fetch a single financial transaction by ID."""
    query = _TRANSACTION_SELECT + " WHERE t.id = %(id)s"
    with conn.cursor() as cur:
        cur.execute(query, {"id": transaction_id})
        row = cur.fetchone()

    if row is None:
        raise NotFoundError("Lançamento financeiro não encontrado.")

    return TransactionRead.model_validate(row)


def update_transaction(
    conn: psycopg.Connection,
    transaction_id: UUID,
    payload: TransactionUpdate,
) -> TransactionRead:
    """Apply partial updates to a financial transaction."""
    existing = get_transaction(conn, transaction_id)

    effective_kind = payload.kind if "kind" in payload.model_fields_set else existing.kind
    effective_category_id = (
        payload.category_id
        if "category_id" in payload.model_fields_set
        else existing.category_id
    )
    if effective_kind is None:
        raise BusinessRuleError("Tipo do lançamento inválido.")

    _validate_category_compatibility(conn, effective_category_id, effective_kind)

    assignments, params = _build_update_parts(payload, _TRANSACTION_UPDATABLE_FIELDS)
    if not assignments:
        return existing

    params["id"] = transaction_id
    query = sql.SQL(
        """
        UPDATE public.financial_transactions
        SET {assignments}
        WHERE id = %(id)s
        RETURNING id
        """
    ).format(assignments=sql.SQL(", ").join(assignments))

    with conn.cursor() as cur:
        cur.execute(query, params)
        row = cur.fetchone()

    if row is None:
        raise NotFoundError("Lançamento financeiro não encontrado.")

    return get_transaction(conn, row["id"])


def delete_transaction(conn: psycopg.Connection, transaction_id: UUID) -> None:
    """Delete a financial transaction by ID."""
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.financial_transactions WHERE id = %(id)s RETURNING id",
            {"id": transaction_id},
        )
        row = cur.fetchone()

    if row is None:
        raise NotFoundError("Lançamento financeiro não encontrado.")


def get_financial_summary(
    conn: psycopg.Connection,
    *,
    start_date: date | None = None,
    end_date: date | None = None,
) -> FinancialSummary:
    """Compute income, expense, balance, and transaction count for a date window."""
    where_clause, params = _build_transaction_where(
        start_date=start_date,
        end_date=end_date,
    )
    query = sql.SQL(
        """
        SELECT
            COALESCE(SUM(CASE WHEN t.kind = 'income' THEN t.amount ELSE 0 END), 0)::numeric(12, 2)
                AS total_income,
            COALESCE(SUM(CASE WHEN t.kind = 'expense' THEN t.amount ELSE 0 END), 0)::numeric(12, 2)
                AS total_expense,
            COUNT(*)::int AS transaction_count
        FROM public.financial_transactions t
        {where_clause}
        """
    ).format(where_clause=where_clause)

    with conn.cursor() as cur:
        cur.execute(query, params)
        row = cur.fetchone()

    total_income = row["total_income"]
    total_expense = row["total_expense"]
    return FinancialSummary(
        total_income=total_income,
        total_expense=total_expense,
        balance=total_income - total_expense,
        transaction_count=row["transaction_count"],
    )
