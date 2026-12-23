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
    CARD_PAYMENT_METHODS,
    CategoryBreakdownItem,
    CategoryCreate,
    CategoryRead,
    CategoryUpdate,
    FinanceAnalytics,
    FinancialCardCreate,
    FinancialCardRead,
    FinancialCardUpdate,
    FinancialKind,
    FinancialSummary,
    MonthlyComparisonPoint,
    PaymentMethod,
    PaymentMethodBreakdownItem,
    TransactionCreate,
    TransactionRead,
    TransactionUpdate,
    WishlistImportance,
    WishlistItemCreate,
    WishlistItemRead,
    WishlistItemUpdate,
    WishlistPriceSnapshotCreate,
    WishlistPriceSnapshotRead,
    WishlistPurchaseRequest,
    WishlistStatus,
    WishlistSummary,
    infer_store_name_from_url,
)

_CATEGORY_UPDATABLE_FIELDS = ("name", "kind", "color")
_CARD_UPDATABLE_FIELDS = (
    "name",
    "color",
    "closing_day",
    "due_day",
    "credit_limit",
    "is_active",
)
_TRANSACTION_UPDATABLE_FIELDS = (
    "category_id",
    "card_id",
    "payment_method",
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
        t.card_id,
        fc.name AS card_name,
        fc.color AS card_color,
        t.payment_method,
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
    LEFT JOIN public.financial_cards fc ON fc.id = t.card_id
"""


def _build_transaction_where(
    *,
    kind: FinancialKind | None = None,
    category_id: UUID | None = None,
    payment_method: PaymentMethod | None = None,
    card_id: UUID | None = None,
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
    if payment_method is not None:
        conditions.append(sql.SQL("t.payment_method = %(payment_method)s"))
        params["payment_method"] = payment_method
    if card_id is not None:
        conditions.append(sql.SQL("t.card_id = %(card_id)s"))
        params["card_id"] = card_id
    if start_date is not None:
        conditions.append(sql.SQL("t.occurred_on >= %(start_date)s"))
        params["start_date"] = start_date
    if end_date is not None:
        conditions.append(sql.SQL("t.occurred_on <= %(end_date)s"))
        params["end_date"] = end_date

    if not conditions:
        return sql.SQL(""), params

    return sql.SQL(" WHERE ") + sql.SQL(" AND ").join(conditions), params


def _validate_card_compatibility(
    conn: psycopg.Connection,
    payment_method: PaymentMethod,
    card_id: UUID | None,
) -> None:
    """Ensure card_id is only used with credit/debit and references an existing card."""
    if card_id is None:
        return
    if payment_method not in CARD_PAYMENT_METHODS:
        raise BusinessRuleError(
            "Cartão/conta só pode ser vinculado a pagamentos no Crédito ou Débito."
        )
    _ = get_card(conn, card_id)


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


def create_card(conn: psycopg.Connection, payload: FinancialCardCreate) -> FinancialCardRead:
    """Insert a new non-sensitive financial card or bank account."""
    query = """
        INSERT INTO public.financial_cards (
            name, color, closing_day, due_day, credit_limit, is_active
        )
        VALUES (
            %(name)s, %(color)s, %(closing_day)s, %(due_day)s, %(credit_limit)s, %(is_active)s
        )
        RETURNING
            id, name, color, closing_day, due_day, credit_limit,
            is_active, created_at, updated_at
    """
    try:
        with conn.transaction(), conn.cursor() as cur:
            cur.execute(query, payload.model_dump())
            row = cur.fetchone()
    except pg_errors.UniqueViolation as exc:
        raise ConflictError("Já existe um cartão ou conta com este nome.") from exc

    return FinancialCardRead.model_validate(row)


def list_cards(
    conn: psycopg.Connection,
    *,
    active_only: bool = False,
) -> list[FinancialCardRead]:
    """List financial cards ordered by active status and name."""
    query = """
        SELECT
            id, name, color, closing_day, due_day, credit_limit,
            is_active, created_at, updated_at
        FROM public.financial_cards
    """
    if active_only:
        query += " WHERE is_active = TRUE"
    query += " ORDER BY is_active DESC, lower(name) ASC"

    with conn.cursor() as cur:
        cur.execute(query)
        rows = cur.fetchall()

    return [FinancialCardRead.model_validate(row) for row in rows]


def get_card(conn: psycopg.Connection, card_id: UUID) -> FinancialCardRead:
    """Fetch a single financial card by ID."""
    query = """
        SELECT
            id, name, color, closing_day, due_day, credit_limit,
            is_active, created_at, updated_at
        FROM public.financial_cards
        WHERE id = %(id)s
    """
    with conn.cursor() as cur:
        cur.execute(query, {"id": card_id})
        row = cur.fetchone()

    if row is None:
        raise NotFoundError("Cartão ou conta não encontrado.")

    return FinancialCardRead.model_validate(row)


def update_card(
    conn: psycopg.Connection,
    card_id: UUID,
    payload: FinancialCardUpdate,
) -> FinancialCardRead:
    """Apply partial updates to an existing financial card."""
    existing = get_card(conn, card_id)
    assignments, params = build_update_parts(payload, _CARD_UPDATABLE_FIELDS)
    if not assignments:
        return existing

    params["id"] = card_id
    query = sql.SQL(
        """
        UPDATE public.financial_cards
        SET {assignments}
        WHERE id = %(id)s
        RETURNING
            id, name, color, closing_day, due_day, credit_limit,
            is_active, created_at, updated_at
        """
    ).format(assignments=sql.SQL(", ").join(assignments))

    try:
        with conn.transaction(), conn.cursor() as cur:
            cur.execute(query, params)
            row = cur.fetchone()
    except pg_errors.UniqueViolation as exc:
        raise ConflictError("Já existe um cartão ou conta com este nome.") from exc

    if row is None:
        raise NotFoundError("Cartão ou conta não encontrado.")

    return FinancialCardRead.model_validate(row)


def delete_card(conn: psycopg.Connection, card_id: UUID) -> None:
    """Delete a financial card by ID (keeps linked transactions with card_id = NULL)."""
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.financial_cards WHERE id = %(id)s RETURNING id",
            {"id": card_id},
        )
        row = cur.fetchone()

    if row is None:
        raise NotFoundError("Cartão ou conta não encontrado.")


def create_transaction(
    conn: psycopg.Connection,
    payload: TransactionCreate,
) -> TransactionRead:
    """Create a new financial transaction after validating category and card rules."""
    _validate_category_compatibility(conn, payload.category_id, payload.kind)
    _validate_card_compatibility(conn, payload.payment_method, payload.card_id)

    query = """
        INSERT INTO public.financial_transactions (
            category_id, card_id, payment_method, kind, amount, currency,
            description, notes, occurred_on, source
        )
        VALUES (
            %(category_id)s, %(card_id)s, %(payment_method)s, %(kind)s, %(amount)s,
            %(currency)s, %(description)s, %(notes)s, %(occurred_on)s, %(source)s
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
    payment_method: PaymentMethod | None = None,
    card_id: UUID | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[TransactionRead]:
    """List financial transactions with optional filters and pagination."""
    where_clause, params = _build_transaction_where(
        kind=kind,
        category_id=category_id,
        payment_method=payment_method,
        card_id=card_id,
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

    effective_payment_method = (
        payload.payment_method
        if "payment_method" in payload.model_fields_set and payload.payment_method is not None
        else existing.payment_method
    )
    card_id_explicit = "card_id" in payload.model_fields_set
    effective_card_id = payload.card_id if card_id_explicit else existing.card_id

    assignments, params = build_update_parts(payload, _TRANSACTION_UPDATABLE_FIELDS)
    if effective_payment_method not in CARD_PAYMENT_METHODS:
        if card_id_explicit and payload.card_id is not None:
            raise BusinessRuleError(
                "Cartão/conta só pode ser vinculado a pagamentos no Crédito ou Débito."
            )
        if not card_id_explicit and existing.card_id is not None:
            assignments.append(sql.SQL("card_id = %(card_id)s"))
            params["card_id"] = None
    else:
        _validate_card_compatibility(conn, effective_payment_method, effective_card_id)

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

        cur.execute(
            """
            SELECT
                t.payment_method,
                t.card_id,
                fc.name AS card_name,
                fc.color AS card_color,
                COALESCE(SUM(t.amount), 0)::numeric(12, 2) AS total,
                COUNT(*)::int AS transaction_count
            FROM public.financial_transactions t
            LEFT JOIN public.financial_cards fc ON fc.id = t.card_id
            WHERE t.kind = 'expense'
              AND t.occurred_on >= %(start_date)s
              AND t.occurred_on <= %(end_date)s
            GROUP BY t.payment_method, t.card_id, fc.name, fc.color
            ORDER BY total DESC, t.payment_method ASC, fc.name ASC NULLS LAST
            """,
            params,
        )
        payment_rows = cur.fetchall()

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

    payment_total = sum((r["total"] for r in payment_rows), zero)
    expenses_by_payment_method = [
        PaymentMethodBreakdownItem(
            payment_method=r["payment_method"],
            card_id=r["card_id"],
            card_name=r["card_name"],
            card_color=r["card_color"],
            total=r["total"],
            percentage=round(
                float((r["total"] / payment_total) * 100) if payment_total > 0 else 0.0,
                1,
            ),
            transaction_count=r["transaction_count"],
        )
        for r in payment_rows
    ]

    return FinanceAnalytics(
        months=months,
        start_date=start_date,
        end_date=end_date,
        expenses_by_category=_build_breakdown("expense"),
        income_by_category=_build_breakdown("income"),
        expenses_by_payment_method=expenses_by_payment_method,
        monthly_trend=monthly_trend,
    )


_WISHLIST_UPDATABLE_FIELDS = (
    "category_id",
    "name",
    "current_price",
    "target_price",
    "currency",
    "url",
    "store_name",
    "importance",
    "status",
    "price_track_enabled",
    "notes",
)

_WISHLIST_SELECT = """
    SELECT
        w.id,
        w.category_id,
        c.name AS category_name,
        c.color AS category_color,
        w.name,
        w.current_price,
        w.target_price,
        w.lowest_observed_price,
        w.currency,
        w.url,
        w.store_name,
        w.importance,
        w.status,
        w.price_track_enabled,
        w.last_price_checked_at,
        w.purchased_transaction_id,
        w.purchased_at,
        COALESCE(ph.snapshots_count, 0)::int AS price_snapshots_count,
        w.notes,
        w.created_at,
        w.updated_at
    FROM public.financial_wishlist_items w
    LEFT JOIN public.financial_categories c ON c.id = w.category_id
    LEFT JOIN (
        SELECT wishlist_item_id, COUNT(*)::int AS snapshots_count
        FROM public.financial_wishlist_price_history
        GROUP BY wishlist_item_id
    ) ph ON ph.wishlist_item_id = w.id
"""


def get_wishlist_item(conn: psycopg.Connection, item_id: UUID) -> WishlistItemRead:
    """Fetch a single wishlist item by ID with joined category and snapshot count."""
    query = _WISHLIST_SELECT + " WHERE w.id = %(id)s"
    with conn.cursor() as cur:
        cur.execute(query, {"id": item_id})
        row = cur.fetchone()
    if row is None:
        raise NotFoundError("Item de compra futura não encontrado.")
    return WishlistItemRead.model_validate(row)


def create_wishlist_item(
    conn: psycopg.Connection,
    payload: WishlistItemCreate,
) -> WishlistItemRead:
    """Create a planned purchase item and record its initial price history snapshot."""
    _validate_category_compatibility(conn, payload.category_id, "expense")
    resolved_store = payload.store_name or infer_store_name_from_url(payload.url)
    resolved_track = payload.price_track_enabled and bool(payload.url)

    insert_item_sql = """
        INSERT INTO public.financial_wishlist_items (
            category_id,
            name,
            current_price,
            target_price,
            lowest_observed_price,
            currency,
            url,
            store_name,
            importance,
            price_track_enabled,
            notes
        )
        VALUES (
            %(category_id)s,
            %(name)s,
            %(current_price)s,
            %(target_price)s,
            %(current_price)s,
            %(currency)s,
            %(url)s,
            %(store_name)s,
            %(importance)s,
            %(price_track_enabled)s,
            %(notes)s
        )
        RETURNING id
    """
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            insert_item_sql,
            {
                "category_id": payload.category_id,
                "name": payload.name,
                "current_price": payload.current_price,
                "target_price": payload.target_price,
                "currency": payload.currency,
                "url": payload.url,
                "store_name": resolved_store,
                "importance": payload.importance,
                "price_track_enabled": resolved_track,
                "notes": payload.notes,
            },
        )
        created = cur.fetchone()
        assert created is not None
        item_id = created["id"]
        cur.execute(
            """
            INSERT INTO public.financial_wishlist_price_history (
                wishlist_item_id,
                observed_price,
                source,
                observed_at
            )
            VALUES (%(item_id)s, %(observed_price)s, 'manual', clock_timestamp())
            """,
            {"item_id": item_id, "observed_price": payload.current_price},
        )
    return get_wishlist_item(conn, item_id)


def list_wishlist_items(
    conn: psycopg.Connection,
    *,
    status: WishlistStatus | None = None,
    importance: WishlistImportance | None = None,
    category_id: UUID | None = None,
    limit: int = 100,
    offset: int = 0,
) -> list[WishlistItemRead]:
    """List future purchase items ordered by planned status, importance rank, and price."""
    conditions: list[sql.Composable] = []
    params: dict[str, Any] = {"limit": limit, "offset": offset}

    if status is not None:
        conditions.append(sql.SQL("w.status = %(status)s"))
        params["status"] = status
    if importance is not None:
        conditions.append(sql.SQL("w.importance = %(importance)s"))
        params["importance"] = importance
    if category_id is not None:
        conditions.append(sql.SQL("w.category_id = %(category_id)s"))
        params["category_id"] = category_id

    where_clause = (
        sql.SQL(" WHERE ") + sql.SQL(" AND ").join(conditions)
        if conditions
        else sql.SQL("")
    )
    query = (
        sql.SQL(_WISHLIST_SELECT)
        + where_clause
        + sql.SQL(
            """
            ORDER BY
                CASE w.status
                    WHEN 'planned' THEN 0
                    WHEN 'purchased' THEN 1
                    ELSE 2
                END,
                CASE w.importance
                    WHEN 'essential' THEN 0
                    WHEN 'important' THEN 1
                    WHEN 'buy_when_possible' THEN 2
                    WHEN 'interesting' THEN 3
                    ELSE 4
                END,
                w.current_price ASC,
                w.created_at DESC
            LIMIT %(limit)s OFFSET %(offset)s
            """
        )
    )
    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()
    return [WishlistItemRead.model_validate(row) for row in rows]


def get_wishlist_summary(conn: psycopg.Connection) -> WishlistSummary:
    """Return aggregated counts and planned amounts for future purchases."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                COUNT(*) FILTER (WHERE status = 'planned')::int AS planned_count,
                COUNT(*) FILTER (WHERE status = 'purchased')::int AS purchased_count,
                COALESCE(
                    SUM(current_price) FILTER (WHERE status = 'planned'),
                    0
                )::numeric(12, 2) AS total_planned_amount,
                COALESCE(
                    SUM(current_price) FILTER (
                        WHERE status = 'planned' AND importance IN ('essential', 'important')
                    ),
                    0
                )::numeric(12, 2) AS priority_planned_amount,
                COUNT(*) FILTER (
                    WHERE status = 'planned'
                      AND target_price IS NOT NULL
                      AND current_price <= target_price
                )::int AS target_reached_count,
                COUNT(*) FILTER (
                    WHERE status = 'planned' AND price_track_enabled = TRUE
                )::int AS tracked_count
            FROM public.financial_wishlist_items
            """
        )
        row = cur.fetchone()
    assert row is not None
    return WishlistSummary.model_validate(row)


def update_wishlist_item(
    conn: psycopg.Connection,
    item_id: UUID,
    payload: WishlistItemUpdate,
) -> WishlistItemRead:
    """Partially update a wishlist item, recording a price snapshot if current_price changed."""
    existing = get_wishlist_item(conn, item_id)
    assignments, params = build_update_parts(payload, _WISHLIST_UPDATABLE_FIELDS)
    if not assignments:
        return existing

    if "category_id" in params:
        _validate_category_compatibility(conn, params["category_id"], "expense")

    final_url = params.get("url", existing.url)
    if "url" in params and "store_name" not in params and not existing.store_name:
        inferred = infer_store_name_from_url(final_url)
        if inferred:
            assignments.append(sql.SQL("store_name = %(store_name)s"))
            params["store_name"] = inferred

    if not final_url and params.get("price_track_enabled", existing.price_track_enabled):
        if "price_track_enabled" in params:
            params["price_track_enabled"] = False
        else:
            assignments.append(sql.SQL("price_track_enabled = FALSE"))

    price_changed = (
        "current_price" in params and params["current_price"] != existing.current_price
    )
    if price_changed:
        next_price: Decimal = params["current_price"]
        assignments.append(
            sql.SQL("lowest_observed_price = LEAST(lowest_observed_price, %(current_price)s)")
        )
        assignments.append(sql.SQL("last_price_checked_at = now()"))

    params["id"] = item_id
    query = (
        sql.SQL("UPDATE public.financial_wishlist_items SET ")
        + sql.SQL(", ").join(assignments)
        + sql.SQL(" WHERE id = %(id)s")
    )

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(query, params)
        if price_changed:
            cur.execute(
                """
                INSERT INTO public.financial_wishlist_price_history (
                    wishlist_item_id,
                    observed_price,
                    source,
                    observed_at
                )
                VALUES (%(id)s, %(observed_price)s, 'manual', clock_timestamp())
                """,
                {"id": item_id, "observed_price": next_price},
            )
    return get_wishlist_item(conn, item_id)


def delete_wishlist_item(conn: psycopg.Connection, item_id: UUID) -> None:
    """Delete a wishlist item by ID."""
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.financial_wishlist_items WHERE id = %(id)s RETURNING id",
            {"id": item_id},
        )
        row = cur.fetchone()
    if row is None:
        raise NotFoundError("Item de compra futura não encontrado.")


def record_wishlist_price_snapshot(
    conn: psycopg.Connection,
    item_id: UUID,
    payload: WishlistPriceSnapshotCreate,
) -> WishlistItemRead:
    """Append a price observation (manual or tracker) and refresh current/lowest prices."""
    _ = get_wishlist_item(conn, item_id)
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO public.financial_wishlist_price_history (
                wishlist_item_id,
                observed_price,
                source,
                observed_at
            )
            VALUES (%(item_id)s, %(observed_price)s, %(source)s, clock_timestamp())
            """,
            {
                "item_id": item_id,
                "observed_price": payload.observed_price,
                "source": payload.source,
            },
        )
        cur.execute(
            """
            UPDATE public.financial_wishlist_items
            SET current_price = %(observed_price)s,
                lowest_observed_price = LEAST(lowest_observed_price, %(observed_price)s),
                last_price_checked_at = now()
            WHERE id = %(item_id)s
            """,
            {"item_id": item_id, "observed_price": payload.observed_price},
        )
    return get_wishlist_item(conn, item_id)


def list_wishlist_price_history(
    conn: psycopg.Connection,
    item_id: UUID,
    *,
    limit: int = 30,
) -> list[WishlistPriceSnapshotRead]:
    """Return recent price observations for a wishlist item (newest first)."""
    _ = get_wishlist_item(conn, item_id)
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, wishlist_item_id, observed_price, source, observed_at
            FROM public.financial_wishlist_price_history
            WHERE wishlist_item_id = %(item_id)s
            ORDER BY observed_at DESC, id DESC
            LIMIT %(limit)s
            """,
            {"item_id": item_id, "limit": limit},
        )
        rows = cur.fetchall()
    return [WishlistPriceSnapshotRead.model_validate(row) for row in rows]


def purchase_wishlist_item(
    conn: psycopg.Connection,
    item_id: UUID,
    payload: WishlistPurchaseRequest,
) -> WishlistItemRead:
    """Mark a wishlist item as purchased and create the linked expense transaction."""
    existing = get_wishlist_item(conn, item_id)
    if existing.status == "purchased":
        raise BusinessRuleError("Este item já foi marcado como comprado.")

    final_amount = payload.paid_amount if payload.paid_amount is not None else existing.current_price
    occurred_on = payload.occurred_on or date.today()
    tx_notes = payload.notes if payload.notes is not None else existing.notes

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO public.financial_transactions (
                category_id,
                kind,
                amount,
                currency,
                description,
                notes,
                occurred_on,
                source
            )
            VALUES (
                %(category_id)s,
                'expense',
                %(amount)s,
                %(currency)s,
                %(description)s,
                %(notes)s,
                %(occurred_on)s,
                'manual'
            )
            RETURNING id
            """,
            {
                "category_id": existing.category_id,
                "amount": final_amount,
                "currency": existing.currency,
                "description": existing.name,
                "notes": tx_notes,
                "occurred_on": occurred_on,
            },
        )
        tx_row = cur.fetchone()
        assert tx_row is not None
        tx_id = tx_row["id"]

        if final_amount != existing.current_price:
            cur.execute(
                """
                INSERT INTO public.financial_wishlist_price_history (
                    wishlist_item_id,
                    observed_price,
                    source,
                    observed_at
                )
                VALUES (%(item_id)s, %(observed_price)s, 'manual', clock_timestamp())
                """,
                {"item_id": item_id, "observed_price": final_amount},
            )

        cur.execute(
            """
            UPDATE public.financial_wishlist_items
            SET status = 'purchased',
                current_price = %(amount)s,
                lowest_observed_price = LEAST(lowest_observed_price, %(amount)s),
                purchased_transaction_id = %(tx_id)s,
                purchased_at = now()
            WHERE id = %(item_id)s
            """,
            {"item_id": item_id, "amount": final_amount, "tx_id": tx_id},
        )

    return get_wishlist_item(conn, item_id)
