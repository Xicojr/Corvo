"""PostgreSQL repository for financial categories, transactions, and summaries."""

from calendar import monthrange
from datetime import date
from decimal import Decimal
from typing import Any
from uuid import UUID

import psycopg
from psycopg import errors as pg_errors
from psycopg import sql

from app.core.errors import BusinessRuleError, ConflictError, NotFoundError
from app.repositories.common import build_update_parts
from app.schemas.finance import (
    CategoryBreakdownItem,
    CategoryCreate,
    CategoryRead,
    CategoryUpdate,
    FinanceAnalytics,
    FinancialKind,
    FinancialSummary,
    MonthlyComparisonPoint,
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

    assignments, params = build_update_parts(payload, _CATEGORY_UPDATABLE_FIELDS)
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

    assignments, params = build_update_parts(payload, _TRANSACTION_UPDATABLE_FIELDS)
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


def _shift_month(year: int, month: int, delta: int) -> tuple[int, int]:
    """Shift a (year, month) pair by delta months."""
    total_months = year * 12 + (month - 1) + delta
    return total_months // 12, (total_months % 12) + 1


def get_financial_analytics(
    conn: psycopg.Connection,
    *,
    months: int = 6,
    reference_date: date | None = None,
) -> FinanceAnalytics:
    """Return category breakdown and monthly income/expense comparison."""
    ref = reference_date or date.today()
    start_year, start_month = _shift_month(ref.year, ref.month, -(months - 1))
    start_date = date(start_year, start_month, 1)
    end_day = monthrange(ref.year, ref.month)[1]
    end_date = date(ref.year, ref.month, end_day)

    month_keys: list[str] = []
    for offset in range(months):
        y, m = _shift_month(start_year, start_month, offset)
        month_keys.append(f"{y:04d}-{m:02d}")

    params = {"start_date": start_date, "end_date": end_date}

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                to_char(t.occurred_on, 'YYYY-MM') AS month_key,
                COALESCE(SUM(CASE WHEN t.kind = 'income' THEN t.amount ELSE 0 END), 0)::numeric(12, 2)
                    AS total_income,
                COALESCE(SUM(CASE WHEN t.kind = 'expense' THEN t.amount ELSE 0 END), 0)::numeric(12, 2)
                    AS total_expense
            FROM public.financial_transactions t
            WHERE t.occurred_on >= %(start_date)s AND t.occurred_on <= %(end_date)s
            GROUP BY month_key
            ORDER BY month_key ASC
            """,
            params,
        )
        monthly_rows = cur.fetchall()

        cur.execute(
            """
            SELECT
                t.kind,
                t.category_id,
                COALESCE(c.name, 'Sem categoria') AS category_name,
                c.color,
                COALESCE(SUM(t.amount), 0)::numeric(12, 2) AS total,
                COUNT(*)::int AS transaction_count
            FROM public.financial_transactions t
            LEFT JOIN public.financial_categories c ON c.id = t.category_id
            WHERE t.occurred_on >= %(start_date)s AND t.occurred_on <= %(end_date)s
            GROUP BY t.kind, t.category_id, c.name, c.color
            ORDER BY t.kind ASC, total DESC, category_name ASC
            """,
            params,
        )
        category_rows = cur.fetchall()

    monthly_map = {row["month_key"]: row for row in monthly_rows}
    zero = Decimal("0.00")
    monthly_trend: list[MonthlyComparisonPoint] = []
    for key in month_keys:
        row = monthly_map.get(key)
        inc = row["total_income"] if row else zero
        exp = row["total_expense"] if row else zero
        monthly_trend.append(
            MonthlyComparisonPoint(
                month=key,
                total_income=inc,
                total_expense=exp,
                balance=inc - exp,
            )
        )

    def _build_breakdown(kind: FinancialKind) -> list[CategoryBreakdownItem]:
        filtered = [r for r in category_rows if r["kind"] == kind]
        grand_total = sum((r["total"] for r in filtered), zero)
        items: list[CategoryBreakdownItem] = []
        for r in filtered:
            pct = float((r["total"] / grand_total) * 100) if grand_total > 0 else 0.0
            items.append(
                CategoryBreakdownItem(
                    category_id=r["category_id"],
                    category_name=r["category_name"],
                    color=r["color"],
                    kind=kind,
                    total=r["total"],
                    percentage=round(pct, 1),
                    transaction_count=r["transaction_count"],
                )
            )
        return items

    return FinanceAnalytics(
        months=months,
        start_date=start_date,
        end_date=end_date,
        expenses_by_category=_build_breakdown("expense"),
        income_by_category=_build_breakdown("income"),
        monthly_trend=monthly_trend,
    )
