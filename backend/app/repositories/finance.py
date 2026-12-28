"""PostgreSQL repository for financial categories, transactions, and summaries."""

from calendar import monthrange
from datetime import date
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

import psycopg
from psycopg import errors as pg_errors
from psycopg import sql

from app.core.errors import BusinessRuleError, ConflictError, NotFoundError
from app.repositories.common import build_update_parts
from app.schemas.finance import (
    CARD_PAYMENT_METHODS,
    AccountBalanceRead,
    CardInvoicePaymentRead,
    CardInvoicePayRequest,
    CardInvoiceRead,
    CardInvoicesOverview,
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
    InvoicesSummary,
    InvoiceStatus,
    MonthlyComparisonPoint,
    PaymentMethod,
    PaymentMethodBreakdownItem,
    RecurringBillRegisterRequest,
    RecurringEntryCreate,
    RecurringEntryRead,
    RecurringEntryStatus,
    RecurringEntryUpdate,
    RecurringMonthItem,
    RecurringMonthItemStatus,
    RecurringMonthSummary,
    RecurringOverview,
    TransactionConfirmRequest,
    TransactionCreate,
    TransactionRead,
    TransactionRecurringActionRequest,
    TransactionRecurringActionResult,
    TransactionStatus,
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
    validate_invoice_month_str,
)

_CATEGORY_UPDATABLE_FIELDS = ("name", "kind", "color")
_CARD_UPDATABLE_FIELDS = (
    "name",
    "color",
    "closing_day",
    "due_day",
    "credit_limit",
    "initial_balance",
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
        t.invoice_month,
        t.installment_group_id,
        t.installment_number,
        t.installment_total,
        t.kind,
        t.amount,
        t.currency,
        t.description,
        t.notes,
        t.occurred_on,
        t.source,
        t.status,
        t.recurring_entry_id,
        re.name AS recurring_entry_name,
        re.mode AS recurring_entry_mode,
        t.recurring_competence_month,
        t.investment_movement_id,
        t.paid_by_third_party,
        t.paid_by_name,
        t.created_at,
        t.updated_at
    FROM public.financial_transactions t
    LEFT JOIN public.financial_categories c ON c.id = t.category_id
    LEFT JOIN public.financial_cards fc ON fc.id = t.card_id
    LEFT JOIN public.financial_recurring_entries re ON re.id = t.recurring_entry_id
"""


def _clamped_month_date(year: int, month: int, day: int) -> date:
    """Return a valid date in (year, month), clamping day to the month's last day."""
    return date(year, month, min(day, monthrange(year, month)[1]))


def _parse_invoice_month(invoice_month: str) -> tuple[int, int]:
    """Validate and parse YYYY-MM into (year, month)."""
    try:
        cleaned = validate_invoice_month_str(invoice_month)
    except ValueError as exc:
        raise BusinessRuleError(str(exc)) from exc
    year_str, month_str = cleaned.split("-")
    return int(year_str), int(month_str)


def _format_invoice_month(year: int, month: int) -> str:
    """Format (year, month) as YYYY-MM."""
    return f"{year:04d}-{month:02d}"


def compute_invoice_month(occurred_on: date, closing_day: int) -> str:
    """Compute the card invoice competence (YYYY-MM) for a purchase date."""
    effective_closing = min(closing_day, monthrange(occurred_on.year, occurred_on.month)[1])
    if occurred_on.day >= effective_closing:
        year, month = _shift_month(occurred_on.year, occurred_on.month, 1)
    else:
        year, month = occurred_on.year, occurred_on.month
    return _format_invoice_month(year, month)


def compute_invoice_dates(
    invoice_month: str,
    closing_day: int,
    due_day: int,
) -> tuple[date, date]:
    """Return (closing_date, due_date) for an invoice competence month."""
    year, month = _parse_invoice_month(invoice_month)
    closing_date = _clamped_month_date(year, month, closing_day)
    if due_day > closing_day:
        due_date = _clamped_month_date(year, month, due_day)
    else:
        next_year, next_month = _shift_month(year, month, 1)
        due_date = _clamped_month_date(next_year, next_month, due_day)
    return closing_date, due_date


def _add_months_to_date(base: date, months: int) -> date:
    """Shift a date forward by months, clamping day to the target month's length."""
    year, month = _shift_month(base.year, base.month, months)
    return _clamped_month_date(year, month, base.day)


def _split_installment_amounts(total: Decimal, count: int) -> list[Decimal]:
    """Split total into count positive amounts whose sum equals total exactly."""
    total_cents = int((total * 100).to_integral_value())
    if total_cents < count:
        raise BusinessRuleError(
            "Valor total insuficiente para dividir nesse número de parcelas."
        )
    base_cents, remainder = divmod(total_cents, count)
    cents_list = [base_cents] * count
    cents_list[0] += remainder
    return [Decimal(cents) / Decimal(100) for cents in cents_list]


def _resolve_invoice_status(
    *,
    has_payment: bool,
    total_amount: Decimal,
    closing_date: date,
    due_date: date,
    reference_date: date,
) -> InvoiceStatus:
    """Compute invoice status based on settlement, total, and closing/due dates."""
    if has_payment:
        return "paid"
    if reference_date > due_date and total_amount > Decimal("0.00"):
        return "overdue"
    if reference_date >= closing_date:
        return "closed"
    return "open"


def _build_transaction_where(
    *,
    kind: FinancialKind | None = None,
    category_id: UUID | None = None,
    payment_method: PaymentMethod | None = None,
    card_id: UUID | None = None,
    invoice_month: str | None = None,
    status_filter: TransactionStatus | None = None,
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
    if invoice_month is not None:
        validated_ym = _format_invoice_month(*_parse_invoice_month(invoice_month))
        conditions.append(sql.SQL("t.invoice_month = %(invoice_month)s"))
        params["invoice_month"] = validated_ym
    if status_filter is not None:
        conditions.append(sql.SQL("t.status = %(status_filter)s"))
        params["status_filter"] = status_filter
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
) -> FinancialCardRead | None:
    """Ensure card_id is only used with credit/debit and references an existing card."""
    if card_id is None:
        return None
    if payment_method not in CARD_PAYMENT_METHODS:
        raise BusinessRuleError(
            "Conta/cartão não pode ser vinculada a pagamentos em Dinheiro."
        )
    return get_card(conn, card_id)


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
            name, color, closing_day, due_day, credit_limit, initial_balance, is_active
        )
        VALUES (
            %(name)s, %(color)s, %(closing_day)s, %(due_day)s, %(credit_limit)s,
            %(initial_balance)s, %(is_active)s
        )
        RETURNING
            id, name, color, closing_day, due_day, credit_limit, initial_balance,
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
            id, name, color, closing_day, due_day, credit_limit, initial_balance,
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
            id, name, color, closing_day, due_day, credit_limit, initial_balance,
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
            id, name, color, closing_day, due_day, credit_limit, initial_balance,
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
    *,
    reference_date: date | None = None,
) -> TransactionRead:
    """Create one transaction (or N installment transactions) after validating rules."""
    ref = reference_date or date.today()
    _validate_category_compatibility(conn, payload.category_id, payload.kind)
    card = _validate_card_compatibility(conn, payload.payment_method, payload.card_id)

    base_invoice_month: str | None = None
    if payload.payment_method == "credit_card" and card is not None:
        base_invoice_month = compute_invoice_month(payload.occurred_on, card.closing_day)

    def _resolve_tx_status(tx_date: date) -> str:
        if payload.status is not None:
            return payload.status
        if payload.payment_method != "credit_card" and tx_date > ref:
            return "scheduled"
        return "posted"

    query = """
        INSERT INTO public.financial_transactions (
            category_id, card_id, payment_method, invoice_month,
            installment_group_id, installment_number, installment_total,
            kind, amount, currency, description, notes, occurred_on, source, status,
            paid_by_third_party, paid_by_name
        )
        VALUES (
            %(category_id)s, %(card_id)s, %(payment_method)s, %(invoice_month)s,
            %(installment_group_id)s, %(installment_number)s, %(installment_total)s,
            %(kind)s, %(amount)s, %(currency)s, %(description)s, %(notes)s,
            %(occurred_on)s, %(source)s, %(status)s,
            %(paid_by_third_party)s, %(paid_by_name)s
        )
        RETURNING id
    """
    base_params = payload.model_dump(exclude={"installments", "status"})

    if payload.installments == 1:
        row_params = {
            **base_params,
            "invoice_month": base_invoice_month,
            "installment_group_id": None,
            "installment_number": None,
            "installment_total": None,
            "status": _resolve_tx_status(payload.occurred_on),
        }
        with conn.cursor() as cur:
            cur.execute(query, row_params)
            row = cur.fetchone()
        return get_transaction(conn, row["id"])

    amounts = _split_installment_amounts(payload.amount, payload.installments)
    group_id = uuid4()
    base_year_month = _parse_invoice_month(base_invoice_month) if base_invoice_month else None

    first_id: UUID | None = None
    with conn.transaction(), conn.cursor() as cur:
        for idx, part_amount in enumerate(amounts):
            part_invoice_month = (
                _format_invoice_month(*_shift_month(base_year_month[0], base_year_month[1], idx))
                if base_year_month is not None
                else None
            )
            part_date = _add_months_to_date(payload.occurred_on, idx)
            cur.execute(
                query,
                {
                    **base_params,
                    "amount": part_amount,
                    "occurred_on": part_date,
                    "invoice_month": part_invoice_month,
                    "installment_group_id": group_id,
                    "installment_number": idx + 1,
                    "installment_total": payload.installments,
                    "status": _resolve_tx_status(part_date),
                },
            )
            inserted = cur.fetchone()
            assert inserted is not None
            if first_id is None:
                first_id = inserted["id"]

    assert first_id is not None
    return get_transaction(conn, first_id)


def list_transactions(
    conn: psycopg.Connection,
    *,
    kind: FinancialKind | None = None,
    category_id: UUID | None = None,
    payment_method: PaymentMethod | None = None,
    card_id: UUID | None = None,
    invoice_month: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    reference_date: date | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[TransactionRead]:
    """List financial transactions with optional filters and pagination."""
    materialize_due_fixed_recurring_entries(conn, reference_date=reference_date)
    where_clause, params = _build_transaction_where(
        kind=kind,
        category_id=category_id,
        payment_method=payment_method,
        card_id=card_id,
        invoice_month=invoice_month,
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
    resolved_card: FinancialCardRead | None = None
    if effective_payment_method not in CARD_PAYMENT_METHODS:
        if card_id_explicit and payload.card_id is not None:
            raise BusinessRuleError(
                "Cartão/conta só pode ser vinculado a pagamentos no Crédito ou Débito."
            )
        if not card_id_explicit and existing.card_id is not None:
            assignments.append(sql.SQL("card_id = %(card_id)s"))
            params["card_id"] = None
        if existing.invoice_month is not None:
            assignments.append(sql.SQL("invoice_month = %(invoice_month)s"))
            params["invoice_month"] = None
    else:
        resolved_card = _validate_card_compatibility(
            conn, effective_payment_method, effective_card_id
        )
        invoice_inputs_changed = (
            "payment_method" in payload.model_fields_set
            or card_id_explicit
            or "occurred_on" in payload.model_fields_set
        )
        if effective_payment_method == "credit_card" and resolved_card is not None:
            if invoice_inputs_changed or existing.invoice_month is None:
                effective_date = (
                    payload.occurred_on
                    if "occurred_on" in payload.model_fields_set and payload.occurred_on is not None
                    else existing.occurred_on
                )
                assignments.append(sql.SQL("invoice_month = %(invoice_month)s"))
                params["invoice_month"] = compute_invoice_month(
                    effective_date, resolved_card.closing_day
                )
        elif existing.invoice_month is not None:
            assignments.append(sql.SQL("invoice_month = %(invoice_month)s"))
            params["invoice_month"] = None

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
    """Delete a financial transaction by ID (syncing recurring skip or investment movement)."""
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            DELETE FROM public.financial_transactions
            WHERE id = %(id)s
            RETURNING id, recurring_entry_id, recurring_competence_month, occurred_on, investment_movement_id
            """,
            {"id": transaction_id},
        )
        row = cur.fetchone()
        if row is None:
            raise NotFoundError("Lançamento financeiro não encontrado.")

        if row["investment_movement_id"] is not None:
            cur.execute(
                "DELETE FROM public.financial_investment_movements WHERE id = %(mov_id)s",
                {"mov_id": row["investment_movement_id"]},
            )

        if row["recurring_entry_id"] is not None:
            ym = row["recurring_competence_month"] or _format_invoice_month(
                row["occurred_on"].year, row["occurred_on"].month
            )
            cur.execute(
                """
                INSERT INTO public.financial_recurring_skips (
                    recurring_entry_id, competence_month
                )
                VALUES (%(entry_id)s, %(ym)s)
                ON CONFLICT (recurring_entry_id, competence_month) DO NOTHING
                """,
                {"entry_id": row["recurring_entry_id"], "ym": ym},
            )


def confirm_scheduled_transaction(
    conn: psycopg.Connection,
    transaction_id: UUID,
    payload: TransactionConfirmRequest,
    *,
    reference_date: date | None = None,
) -> TransactionRead:
    """Confirm a scheduled (future) income/expense as realized ('posted')."""
    existing = get_transaction(conn, transaction_id)
    if existing.status != "scheduled":
        raise BusinessRuleError("Este lançamento já está efetivado ou pausado.")

    ref = reference_date or date.today()
    effective_date = (
        payload.occurred_on
        if payload.occurred_on is not None
        else min(existing.occurred_on, ref)
    )
    effective_amount = (
        payload.amount if payload.amount is not None else existing.amount
    )

    invoice_month = existing.invoice_month
    if existing.payment_method == "credit_card" and existing.card_id is not None:
        card = get_card(conn, existing.card_id)
        invoice_month = compute_invoice_month(effective_date, card.closing_day)

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            UPDATE public.financial_transactions
            SET status = 'posted',
                occurred_on = %(occurred_on)s,
                amount = %(amount)s,
                invoice_month = %(invoice_month)s
            WHERE id = %(id)s
            """,
            {
                "id": transaction_id,
                "occurred_on": effective_date,
                "amount": effective_amount,
                "invoice_month": invoice_month,
            },
        )
    return get_transaction(conn, transaction_id)


def get_financial_summary(
    conn: psycopg.Connection,
    *,
    start_date: date | None = None,
    end_date: date | None = None,
    reference_date: date | None = None,
) -> FinancialSummary:
    """Compute realized totals (posted) and scheduled forecast totals for a date window."""
    materialize_due_fixed_recurring_entries(conn, reference_date=reference_date)
    where_clause, params = _build_transaction_where(
        start_date=start_date,
        end_date=end_date,
    )
    query = sql.SQL(
        """
        SELECT
            COALESCE(
                SUM(CASE WHEN t.status = 'posted' AND t.kind = 'income' AND t.source != 'investment' THEN t.amount ELSE 0 END),
                0
            )::numeric(12, 2) AS total_income,
            COALESCE(
                SUM(CASE WHEN t.status = 'posted' AND t.kind = 'expense' AND t.source != 'investment' THEN t.amount ELSE 0 END),
                0
            )::numeric(12, 2) AS total_expense,
            COALESCE(
                SUM(CASE WHEN t.status = 'posted' AND t.kind = 'expense' AND t.source != 'investment' AND t.paid_by_third_party = FALSE THEN t.amount ELSE 0 END),
                0
            )::numeric(12, 2) AS own_expense,
            COUNT(*) FILTER (WHERE t.status = 'posted')::int AS transaction_count,
            COALESCE(
                SUM(CASE WHEN t.status = 'scheduled' AND t.kind = 'income' THEN t.amount ELSE 0 END),
                0
            )::numeric(12, 2) AS scheduled_income,
            COALESCE(
                SUM(CASE WHEN t.status = 'scheduled' AND t.kind = 'expense' THEN t.amount ELSE 0 END),
                0
            )::numeric(12, 2) AS scheduled_expense,
            COUNT(*) FILTER (WHERE t.status = 'scheduled')::int AS scheduled_count,
            COALESCE(
                SUM(CASE WHEN t.status = 'posted' AND t.kind = 'expense' AND t.source = 'investment' THEN t.amount ELSE 0 END),
                0
            )::numeric(12, 2) AS investment_contributions,
            COALESCE(
                SUM(CASE WHEN t.status = 'posted' AND t.kind = 'income' AND t.source = 'investment' THEN t.amount ELSE 0 END),
                0
            )::numeric(12, 2) AS investment_redemptions
        FROM public.financial_transactions t
        {where_clause}
        """
    ).format(where_clause=where_clause)

    with conn.cursor() as cur:
        cur.execute(query, params)
        row = cur.fetchone()

        cur.execute(
            """
            SELECT
                c.id AS card_id,
                c.name,
                c.color,
                (
                    c.initial_balance
                    + COALESCE((
                        SELECT SUM(t.amount)
                        FROM public.financial_transactions t
                        WHERE t.card_id = c.id
                          AND t.status = 'posted'
                          AND t.payment_method != 'credit_card'
                          AND t.kind = 'income'
                    ), 0)
                    - COALESCE((
                        SELECT SUM(t.amount)
                        FROM public.financial_transactions t
                        WHERE t.card_id = c.id
                          AND t.status = 'posted'
                          AND t.payment_method != 'credit_card'
                          AND t.kind = 'expense'
                          AND t.paid_by_third_party = FALSE
                    ), 0)
                    - COALESCE((
                        SELECT SUM(inv.paid_amount)
                        FROM public.financial_card_invoices inv
                        WHERE inv.paid_from_card_id = c.id
                          AND inv.paid_by_third_party = FALSE
                    ), 0)
                )::numeric(14, 2) AS balance
            FROM public.financial_cards c
            WHERE c.is_active = TRUE
            ORDER BY lower(c.name) ASC
            """
        )
        acc_rows = cur.fetchall()

    total_income = row["total_income"]
    total_expense = row["total_expense"]
    own_expense = row["own_expense"]
    inv_contrib = row["investment_contributions"]
    inv_redemp = row["investment_redemptions"]
    return FinancialSummary(
        total_income=total_income,
        total_expense=total_expense,
        balance=(total_income - own_expense) - inv_contrib + inv_redemp,
        transaction_count=row["transaction_count"],
        scheduled_income=row["scheduled_income"],
        scheduled_expense=row["scheduled_expense"],
        scheduled_count=row["scheduled_count"],
        investment_contributions=inv_contrib,
        investment_redemptions=inv_redemp,
        account_balances=[AccountBalanceRead.model_validate(r) for r in acc_rows],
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
    materialize_due_fixed_recurring_entries(conn, reference_date=ref)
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
            WHERE t.status = 'posted'
              AND t.source != 'investment'
              AND t.occurred_on >= %(start_date)s
              AND t.occurred_on <= %(end_date)s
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
            WHERE t.status = 'posted'
              AND t.source != 'investment'
              AND t.occurred_on >= %(start_date)s
              AND t.occurred_on <= %(end_date)s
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
              AND t.status = 'posted'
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


def _fetch_single_card_invoice(
    conn: psycopg.Connection,
    card: FinancialCardRead,
    invoice_month: str,
    reference_date: date,
) -> CardInvoiceRead:
    """Assemble a single card's invoice read model for invoice_month."""
    zero = Decimal("0.00")
    closing_date, due_date = compute_invoice_dates(
        invoice_month, card.closing_day, card.due_day
    )
    with conn.cursor() as cur:
        cur.execute(
            _TRANSACTION_SELECT
            + """
            WHERE t.card_id = %(card_id)s
              AND t.payment_method = 'credit_card'
              AND t.kind = 'expense'
              AND t.invoice_month = %(invoice_month)s
            ORDER BY t.occurred_on ASC, t.created_at ASC
            """,
            {"card_id": card.id, "invoice_month": invoice_month},
        )
        tx_rows = cur.fetchall()

        cur.execute(
            """
            SELECT id, card_id, invoice_month, paid_at, paid_amount, notes, created_at, updated_at
            FROM public.financial_card_invoices
            WHERE card_id = %(card_id)s AND invoice_month = %(invoice_month)s
            """,
            {"card_id": card.id, "invoice_month": invoice_month},
        )
        payment_row = cur.fetchone()

        cur.execute(
            """
            SELECT COALESCE(SUM(t.amount), 0)::numeric(12, 2) AS committed_amount
            FROM public.financial_transactions t
            LEFT JOIN public.financial_card_invoices fci
              ON fci.card_id = t.card_id
             AND fci.invoice_month = t.invoice_month
            WHERE t.card_id = %(card_id)s
              AND t.payment_method = 'credit_card'
              AND t.kind = 'expense'
              AND t.status = 'posted'
              AND t.invoice_month IS NOT NULL
              AND fci.id IS NULL
            """,
            {"card_id": card.id},
        )
        committed_row = cur.fetchone()

    items = [TransactionRead.model_validate(row) for row in tx_rows]
    posted_items = [item for item in items if item.status == "posted"]
    total_amount = sum((item.amount for item in posted_items), zero)
    payment = (
        CardInvoicePaymentRead.model_validate(payment_row) if payment_row else None
    )
    committed_amount = committed_row["committed_amount"] if committed_row else zero
    limit_pct = (
        round(float((committed_amount / card.credit_limit) * 100), 1)
        if card.credit_limit is not None and card.credit_limit > zero
        else None
    )
    invoice_status = _resolve_invoice_status(
        has_payment=payment is not None,
        total_amount=total_amount,
        closing_date=closing_date,
        due_date=due_date,
        reference_date=reference_date,
    )

    return CardInvoiceRead(
        card=card,
        invoice_month=invoice_month,
        status=invoice_status,
        closing_date=closing_date,
        due_date=due_date,
        total_amount=total_amount,
        transaction_count=len(posted_items),
        committed_amount=committed_amount,
        limit_usage_percent=limit_pct,
        payment=payment,
        items=items,
    )


def get_card_invoices_overview(
    conn: psycopg.Connection,
    *,
    month: str | None = None,
    reference_date: date | None = None,
) -> CardInvoicesOverview:
    """Return monthly invoices across active cards (and inactive cards with activity)."""
    ref = reference_date or date.today()
    materialize_due_fixed_recurring_entries(conn, reference_date=ref)
    target_month = (
        _format_invoice_month(*_parse_invoice_month(month))
        if month is not None
        else _format_invoice_month(ref.year, ref.month)
    )
    zero = Decimal("0.00")

    all_cards = list_cards(conn, active_only=False)
    if not all_cards:
        return CardInvoicesOverview(
            month=target_month,
            reference_date=ref,
            summary=InvoicesSummary(
                total_amount=zero,
                paid_amount=zero,
                pending_amount=zero,
                open_count=0,
                closed_count=0,
                overdue_count=0,
                paid_count=0,
            ),
            invoices=[],
        )

    with conn.cursor() as cur:
        cur.execute(
            _TRANSACTION_SELECT
            + """
            WHERE t.card_id IS NOT NULL
              AND t.payment_method = 'credit_card'
              AND t.kind = 'expense'
              AND t.invoice_month = %(invoice_month)s
            ORDER BY t.occurred_on ASC, t.created_at ASC
            """,
            {"invoice_month": target_month},
        )
        tx_rows = cur.fetchall()

        cur.execute(
            """
            SELECT id, card_id, invoice_month, paid_at, paid_amount, notes, created_at, updated_at
            FROM public.financial_card_invoices
            WHERE invoice_month = %(invoice_month)s
            """,
            {"invoice_month": target_month},
        )
        payment_rows = cur.fetchall()

        cur.execute(
            """
            SELECT
                t.card_id,
                COALESCE(SUM(t.amount), 0)::numeric(12, 2) AS committed_amount
            FROM public.financial_transactions t
            LEFT JOIN public.financial_card_invoices fci
              ON fci.card_id = t.card_id
             AND fci.invoice_month = t.invoice_month
            WHERE t.card_id IS NOT NULL
              AND t.payment_method = 'credit_card'
              AND t.kind = 'expense'
              AND t.status = 'posted'
              AND t.invoice_month IS NOT NULL
              AND fci.id IS NULL
            GROUP BY t.card_id
            """
        )
        committed_rows = cur.fetchall()

    items_by_card: dict[UUID, list[TransactionRead]] = {}
    for row in tx_rows:
        item = TransactionRead.model_validate(row)
        if item.card_id is not None:
            items_by_card.setdefault(item.card_id, []).append(item)

    payments_by_card = {
        row["card_id"]: CardInvoicePaymentRead.model_validate(row)
        for row in payment_rows
    }
    committed_by_card = {
        row["card_id"]: row["committed_amount"] for row in committed_rows
    }

    invoices: list[CardInvoiceRead] = []
    total_amount_all = zero
    paid_amount_all = zero
    pending_amount_all = zero
    open_count = 0
    closed_count = 0
    overdue_count = 0
    paid_count = 0

    for card in all_cards:
        items = items_by_card.get(card.id, [])
        payment = payments_by_card.get(card.id)
        if not card.is_active and not items and payment is None:
            continue

        closing_date, due_date = compute_invoice_dates(
            target_month, card.closing_day, card.due_day
        )
        posted_items = [item for item in items if item.status == "posted"]
        total_amount = sum((item.amount for item in posted_items), zero)
        committed_amount = committed_by_card.get(card.id, zero)
        limit_pct = (
            round(float((committed_amount / card.credit_limit) * 100), 1)
            if card.credit_limit is not None and card.credit_limit > zero
            else None
        )
        status = _resolve_invoice_status(
            has_payment=payment is not None,
            total_amount=total_amount,
            closing_date=closing_date,
            due_date=due_date,
            reference_date=ref,
        )

        total_amount_all += total_amount
        if status == "paid":
            paid_count += 1
            paid_amount_all += payment.paid_amount if payment else total_amount
        else:
            pending_amount_all += total_amount
            if status == "overdue":
                overdue_count += 1
            elif status == "closed":
                closed_count += 1
            else:
                open_count += 1

        invoices.append(
            CardInvoiceRead(
                card=card,
                invoice_month=target_month,
                status=status,
                closing_date=closing_date,
                due_date=due_date,
                total_amount=total_amount,
                transaction_count=len(posted_items),
                committed_amount=committed_amount,
                limit_usage_percent=limit_pct,
                payment=payment,
                items=items,
            )
        )

    return CardInvoicesOverview(
        month=target_month,
        reference_date=ref,
        summary=InvoicesSummary(
            total_amount=total_amount_all,
            paid_amount=paid_amount_all,
            pending_amount=pending_amount_all,
            open_count=open_count,
            closed_count=closed_count,
            overdue_count=overdue_count,
            paid_count=paid_count,
        ),
        invoices=invoices,
    )


def pay_card_invoice(
    conn: psycopg.Connection,
    card_id: UUID,
    invoice_month: str,
    payload: CardInvoicePayRequest,
    *,
    reference_date: date | None = None,
) -> CardInvoiceRead:
    """Record or update settlement of a card invoice without duplicating expenses."""
    card = get_card(conn, card_id)
    normalized_month = _format_invoice_month(*_parse_invoice_month(invoice_month))
    ref = reference_date or date.today()

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            SELECT COALESCE(SUM(amount), 0)::numeric(12, 2) AS total_amount
            FROM public.financial_transactions
            WHERE card_id = %(card_id)s
              AND payment_method = 'credit_card'
              AND kind = 'expense'
              AND status = 'posted'
              AND invoice_month = %(invoice_month)s
            """,
            {"card_id": card_id, "invoice_month": normalized_month},
        )
        total_row = cur.fetchone()
        computed_total = total_row["total_amount"] if total_row else Decimal("0.00")
        final_amount = (
            payload.paid_amount if payload.paid_amount is not None else computed_total
        )

        resolved_from_card_id = (
            None
            if payload.paid_by_third_party
            else (payload.paid_from_card_id or card_id)
        )

        if payload.paid_at is not None:
            cur.execute(
                """
                INSERT INTO public.financial_card_invoices (
                    card_id, invoice_month, paid_at, paid_amount,
                    paid_from_card_id, paid_by_third_party, paid_by_name, notes
                )
                VALUES (
                    %(card_id)s, %(invoice_month)s, %(paid_at)s, %(paid_amount)s,
                    %(paid_from_card_id)s, %(paid_by_third_party)s, %(paid_by_name)s, %(notes)s
                )
                ON CONFLICT (card_id, invoice_month) DO UPDATE
                SET paid_at = EXCLUDED.paid_at,
                    paid_amount = EXCLUDED.paid_amount,
                    paid_from_card_id = EXCLUDED.paid_from_card_id,
                    paid_by_third_party = EXCLUDED.paid_by_third_party,
                    paid_by_name = EXCLUDED.paid_by_name,
                    notes = EXCLUDED.notes
                """,
                {
                    "card_id": card_id,
                    "invoice_month": normalized_month,
                    "paid_at": payload.paid_at,
                    "paid_amount": final_amount,
                    "paid_from_card_id": resolved_from_card_id,
                    "paid_by_third_party": payload.paid_by_third_party,
                    "paid_by_name": payload.paid_by_name if payload.paid_by_third_party else None,
                    "notes": payload.notes,
                },
            )
        else:
            cur.execute(
                """
                INSERT INTO public.financial_card_invoices (
                    card_id, invoice_month, paid_at, paid_amount,
                    paid_from_card_id, paid_by_third_party, paid_by_name, notes
                )
                VALUES (
                    %(card_id)s, %(invoice_month)s, now(), %(paid_amount)s,
                    %(paid_from_card_id)s, %(paid_by_third_party)s, %(paid_by_name)s, %(notes)s
                )
                ON CONFLICT (card_id, invoice_month) DO UPDATE
                SET paid_at = now(),
                    paid_amount = EXCLUDED.paid_amount,
                    paid_from_card_id = EXCLUDED.paid_from_card_id,
                    paid_by_third_party = EXCLUDED.paid_by_third_party,
                    paid_by_name = EXCLUDED.paid_by_name,
                    notes = EXCLUDED.notes
                """,
                {
                    "card_id": card_id,
                    "invoice_month": normalized_month,
                    "paid_amount": final_amount,
                    "paid_from_card_id": resolved_from_card_id,
                    "paid_by_third_party": payload.paid_by_third_party,
                    "paid_by_name": payload.paid_by_name if payload.paid_by_third_party else None,
                    "notes": payload.notes,
                },
            )

    return _fetch_single_card_invoice(conn, card, normalized_month, ref)


def reopen_card_invoice(
    conn: psycopg.Connection,
    card_id: UUID,
    invoice_month: str,
) -> None:
    """Undo payment settlement and reopen a card invoice."""
    _ = get_card(conn, card_id)
    normalized_month = _format_invoice_month(*_parse_invoice_month(invoice_month))
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            DELETE FROM public.financial_card_invoices
            WHERE card_id = %(card_id)s AND invoice_month = %(invoice_month)s
            RETURNING id
            """,
            {"card_id": card_id, "invoice_month": normalized_month},
        )
        row = cur.fetchone()
    if row is None:
        raise NotFoundError("Pagamento de fatura não encontrado para esta competência.")


_RECURRING_UPDATABLE_FIELDS = (
    "name",
    "mode",
    "expected_amount",
    "category_id",
    "payment_method",
    "card_id",
    "billing_day",
    "start_month",
    "status",
    "auto_debit",
    "reminder_days",
    "notes",
)

_RECURRING_SELECT = """
    SELECT
        r.id,
        r.name,
        r.mode,
        r.expected_amount,
        r.currency,
        r.category_id,
        c.name AS category_name,
        c.color AS category_color,
        r.payment_method,
        r.card_id,
        fc.name AS card_name,
        fc.color AS card_color,
        r.billing_day,
        r.start_month,
        r.end_month,
        r.status,
        r.auto_debit,
        r.reminder_days,
        r.notes,
        r.created_at,
        r.updated_at
    FROM public.financial_recurring_entries r
    LEFT JOIN public.financial_categories c ON c.id = r.category_id
    LEFT JOIN public.financial_cards fc ON fc.id = r.card_id
"""


def _iter_competence_months(start_ym: str, end_ym: str) -> list[str]:
    """Return inclusive chronological list of YYYY-MM strings from start_ym to end_ym."""
    if start_ym > end_ym:
        return []
    sy, sm = _parse_invoice_month(start_ym)
    ey, em = _parse_invoice_month(end_ym)
    count = (ey * 12 + (em - 1)) - (sy * 12 + (sm - 1)) + 1
    return [
        _format_invoice_month(*_shift_month(sy, sm, offset))
        for offset in range(count)
    ]


def materialize_due_fixed_recurring_entries(
    conn: psycopg.Connection,
    *,
    reference_date: date | None = None,
) -> int:
    """Idempotently auto-create transactions for active fixed subscriptions due up to reference_date."""
    ref = reference_date or date.today()
    ref_ym = _format_invoice_month(ref.year, ref.month)
    floor_ym = _format_invoice_month(*_shift_month(ref.year, ref.month, -24))

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                r.id,
                r.name,
                r.expected_amount,
                r.currency,
                r.category_id,
                r.payment_method,
                r.card_id,
                fc.closing_day AS card_closing_day,
                r.billing_day,
                r.start_month,
                r.end_month,
                r.notes
            FROM public.financial_recurring_entries r
            LEFT JOIN public.financial_cards fc ON fc.id = r.card_id
            WHERE r.status = 'active'
              AND r.mode = 'fixed'
              AND (r.auto_debit = TRUE OR r.payment_method = 'credit_card')
              AND r.expected_amount IS NOT NULL
              AND r.start_month <= %(ref_ym)s
              AND (r.end_month IS NULL OR r.end_month >= %(floor_ym)s)
            """,
            {"ref_ym": ref_ym, "floor_ym": floor_ym},
        )
        entries = cur.fetchall()

    if not entries:
        return 0

    entry_ids = [row["id"] for row in entries]
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT recurring_entry_id, recurring_competence_month
            FROM public.financial_transactions
            WHERE recurring_entry_id = ANY(%(ids)s)
              AND recurring_competence_month IS NOT NULL
            """,
            {"ids": entry_ids},
        )
        existing_pairs = {
            (r["recurring_entry_id"], r["recurring_competence_month"].strip())
            for r in cur.fetchall()
        }

        cur.execute(
            """
            SELECT recurring_entry_id, competence_month
            FROM public.financial_recurring_skips
            WHERE recurring_entry_id = ANY(%(ids)s)
            """,
            {"ids": entry_ids},
        )
        skipped_pairs = {
            (r["recurring_entry_id"], r["competence_month"].strip())
            for r in cur.fetchall()
        }

    to_insert: list[dict[str, Any]] = []
    for entry in entries:
        start_ym = max(entry["start_month"].strip(), floor_ym)
        end_ym = (
            min(entry["end_month"].strip(), ref_ym)
            if entry["end_month"] is not None
            else ref_ym
        )
        for ym in _iter_competence_months(start_ym, end_ym):
            key = (entry["id"], ym)
            if key in existing_pairs or key in skipped_pairs:
                continue
            y, m = _parse_invoice_month(ym)
            due_on = _clamped_month_date(y, m, entry["billing_day"])
            if due_on > ref:
                continue
            inv_month = (
                compute_invoice_month(due_on, entry["card_closing_day"])
                if entry["payment_method"] == "credit_card"
                and entry["card_id"] is not None
                and entry["card_closing_day"] is not None
                else None
            )
            to_insert.append(
                {
                    "category_id": entry["category_id"],
                    "card_id": entry["card_id"],
                    "payment_method": entry["payment_method"],
                    "invoice_month": inv_month,
                    "amount": entry["expected_amount"],
                    "currency": entry["currency"],
                    "description": entry["name"],
                    "notes": entry["notes"],
                    "occurred_on": due_on,
                    "recurring_entry_id": entry["id"],
                    "recurring_competence_month": ym,
                }
            )

    if not to_insert:
        return 0

    insert_sql = """
        INSERT INTO public.financial_transactions (
            category_id, card_id, payment_method, invoice_month,
            kind, amount, currency, description, notes, occurred_on,
            source, status, recurring_entry_id, recurring_competence_month
        )
        VALUES (
            %(category_id)s, %(card_id)s, %(payment_method)s, %(invoice_month)s,
            'expense', %(amount)s, %(currency)s, %(description)s, %(notes)s, %(occurred_on)s,
            'recurring', 'posted', %(recurring_entry_id)s, %(recurring_competence_month)s
        )
        ON CONFLICT (recurring_entry_id, recurring_competence_month)
        WHERE recurring_entry_id IS NOT NULL AND recurring_competence_month IS NOT NULL
        DO NOTHING
    """
    with conn.transaction(), conn.cursor() as cur:
        cur.executemany(insert_sql, to_insert)

    return len(to_insert)


def get_recurring_entry(conn: psycopg.Connection, entry_id: UUID) -> RecurringEntryRead:
    """Fetch a single recurring entry by ID."""
    with conn.cursor() as cur:
        cur.execute(_RECURRING_SELECT + " WHERE r.id = %(id)s", {"id": entry_id})
        row = cur.fetchone()
    if row is None:
        raise NotFoundError("Conta recorrente ou assinatura não encontrada.")
    return RecurringEntryRead.model_validate(row)


def create_recurring_entry(
    conn: psycopg.Connection,
    payload: RecurringEntryCreate,
    *,
    reference_date: date | None = None,
) -> RecurringEntryRead:
    """Create a fixed subscription or variable recurring bill and materialize if due."""
    ref = reference_date or date.today()
    if payload.mode == "fixed" and payload.expected_amount is None:
        raise BusinessRuleError(
            "Informe o valor mensal para assinaturas ou contas fixas."
        )

    _validate_category_compatibility(conn, payload.category_id, "expense")
    _validate_card_compatibility(conn, payload.payment_method, payload.card_id)

    start_month = (
        _format_invoice_month(*_parse_invoice_month(payload.start_month))
        if payload.start_month is not None
        else _format_invoice_month(ref.year, ref.month)
    )

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO public.financial_recurring_entries (
                name, mode, expected_amount, currency, category_id,
                payment_method, card_id, billing_day, start_month,
                auto_debit, reminder_days, notes
            )
            VALUES (
                %(name)s, %(mode)s, %(expected_amount)s, %(currency)s, %(category_id)s,
                %(payment_method)s, %(card_id)s, %(billing_day)s, %(start_month)s,
                %(auto_debit)s, %(reminder_days)s, %(notes)s
            )
            RETURNING id
            """,
            {
                **payload.model_dump(exclude={"start_month"}),
                "start_month": start_month,
            },
        )
        created = cur.fetchone()
        assert created is not None
        entry_id = created["id"]

    materialize_due_fixed_recurring_entries(conn, reference_date=ref)
    return get_recurring_entry(conn, entry_id)


def update_recurring_entry(
    conn: psycopg.Connection,
    entry_id: UUID,
    payload: RecurringEntryUpdate,
    *,
    reference_date: date | None = None,
) -> RecurringEntryRead:
    """Partially update a recurring bill or subscription."""
    ref = reference_date or date.today()
    existing = get_recurring_entry(conn, entry_id)

    effective_mode = payload.mode if "mode" in payload.model_fields_set else existing.mode
    effective_amount = (
        payload.expected_amount
        if "expected_amount" in payload.model_fields_set
        else existing.expected_amount
    )
    if effective_mode == "fixed" and effective_amount is None:
        raise BusinessRuleError(
            "Assinaturas ou contas fixas exigem um valor mensal definido."
        )

    effective_category_id = (
        payload.category_id
        if "category_id" in payload.model_fields_set
        else existing.category_id
    )
    _validate_category_compatibility(conn, effective_category_id, "expense")

    effective_payment_method = (
        payload.payment_method
        if "payment_method" in payload.model_fields_set and payload.payment_method is not None
        else existing.payment_method
    )
    card_id_explicit = "card_id" in payload.model_fields_set
    effective_card_id = payload.card_id if card_id_explicit else existing.card_id

    assignments, params = build_update_parts(payload, _RECURRING_UPDATABLE_FIELDS)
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

    effective_auto_debit = (
        payload.auto_debit
        if "auto_debit" in payload.model_fields_set and payload.auto_debit is not None
        else existing.auto_debit
    )
    if effective_auto_debit or effective_payment_method == "credit_card":
        if "reminder_days" in params:
            params["reminder_days"] = []
        elif existing.reminder_days:
            assignments.append(sql.SQL("reminder_days = %(reminder_days)s"))
            params["reminder_days"] = []

    resuming = (
        "status" in payload.model_fields_set
        and payload.status == "active"
        and existing.status != "active"
    )
    if resuming and existing.end_month is not None:
        assignments.append(sql.SQL("end_month = NULL"))

    if not assignments:
        return existing

    params["id"] = entry_id
    query = (
        sql.SQL("UPDATE public.financial_recurring_entries SET ")
        + sql.SQL(", ").join(assignments)
        + sql.SQL(" WHERE id = %(id)s")
    )
    ref_ym = _format_invoice_month(ref.year, ref.month)
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(query, params)
        if resuming:
            cur.execute(
                """
                UPDATE public.financial_transactions
                SET status = 'posted'
                WHERE recurring_entry_id = %(id)s
                  AND recurring_competence_month = %(ref_ym)s
                  AND status = 'paused'
                """,
                {"id": entry_id, "ref_ym": ref_ym},
            )

    materialize_due_fixed_recurring_entries(conn, reference_date=ref)
    return get_recurring_entry(conn, entry_id)


def delete_recurring_entry(conn: psycopg.Connection, entry_id: UUID) -> None:
    """Delete a recurring entry template while keeping past posted transactions."""
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.financial_recurring_entries WHERE id = %(id)s RETURNING id",
            {"id": entry_id},
        )
        row = cur.fetchone()
    if row is None:
        raise NotFoundError("Conta recorrente ou assinatura não encontrada.")


def register_recurring_bill_for_month(
    conn: psycopg.Connection,
    entry_id: UUID,
    competence_month: str,
    payload: RecurringBillRegisterRequest,
) -> TransactionRead:
    """Register a variable monthly bill (or anticipate/re-post a fixed subscription) for competence_month."""
    entry = get_recurring_entry(conn, entry_id)
    ym = _format_invoice_month(*_parse_invoice_month(competence_month))
    y, m = _parse_invoice_month(ym)

    amount = payload.amount if payload.amount is not None else entry.expected_amount
    if amount is None:
        raise BusinessRuleError("Informe o valor que veio na conta deste mês.")

    occurred_on = payload.occurred_on or _clamped_month_date(y, m, entry.billing_day)
    notes = payload.notes if payload.notes is not None else entry.notes

    card = (
        get_card(conn, entry.card_id)
        if entry.card_id is not None and entry.payment_method in CARD_PAYMENT_METHODS
        else None
    )
    inv_month = (
        compute_invoice_month(occurred_on, card.closing_day)
        if entry.payment_method == "credit_card" and card is not None
        else None
    )

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            DELETE FROM public.financial_recurring_skips
            WHERE recurring_entry_id = %(entry_id)s AND competence_month = %(ym)s
            """,
            {"entry_id": entry_id, "ym": ym},
        )
        cur.execute(
            """
            INSERT INTO public.financial_transactions (
                category_id, card_id, payment_method, invoice_month,
                kind, amount, currency, description, notes, occurred_on,
                source, status, recurring_entry_id, recurring_competence_month,
                paid_by_third_party, paid_by_name
            )
            VALUES (
                %(category_id)s, %(card_id)s, %(payment_method)s, %(invoice_month)s,
                'expense', %(amount)s, %(currency)s, %(description)s, %(notes)s, %(occurred_on)s,
                'recurring', 'posted', %(recurring_entry_id)s, %(ym)s,
                %(paid_by_third_party)s, %(paid_by_name)s
            )
            ON CONFLICT (recurring_entry_id, recurring_competence_month)
            WHERE recurring_entry_id IS NOT NULL AND recurring_competence_month IS NOT NULL
            DO UPDATE SET
                amount = EXCLUDED.amount,
                occurred_on = EXCLUDED.occurred_on,
                notes = EXCLUDED.notes,
                invoice_month = EXCLUDED.invoice_month,
                card_id = EXCLUDED.card_id,
                paid_by_third_party = EXCLUDED.paid_by_third_party,
                paid_by_name = EXCLUDED.paid_by_name,
                status = 'posted'
            RETURNING id
            """,
            {
                "category_id": entry.category_id,
                "card_id": None if payload.paid_by_third_party else (payload.card_id or entry.card_id),
                "payment_method": entry.payment_method,
                "invoice_month": inv_month,
                "paid_by_third_party": payload.paid_by_third_party,
                "paid_by_name": payload.paid_by_name if payload.paid_by_third_party else None,
                "amount": amount,
                "currency": entry.currency,
                "description": entry.name,
                "notes": notes,
                "occurred_on": occurred_on,
                "recurring_entry_id": entry.id,
                "ym": ym,
            },
        )
        tx_row = cur.fetchone()
        assert tx_row is not None
        tx_id = tx_row["id"]

        if entry.mode == "variable" and entry.expected_amount is None:
            cur.execute(
                """
                UPDATE public.financial_recurring_entries
                SET expected_amount = %(amount)s
                WHERE id = %(entry_id)s
                """,
                {"amount": amount, "entry_id": entry.id},
            )

    return get_transaction(conn, tx_id)


def skip_recurring_month(
    conn: psycopg.Connection,
    entry_id: UUID,
    competence_month: str,
) -> None:
    """Dismiss/skip a recurring entry for a single competence month."""
    _ = get_recurring_entry(conn, entry_id)
    ym = _format_invoice_month(*_parse_invoice_month(competence_month))
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            DELETE FROM public.financial_transactions
            WHERE recurring_entry_id = %(entry_id)s
              AND recurring_competence_month = %(ym)s
            """,
            {"entry_id": entry_id, "ym": ym},
        )
        cur.execute(
            """
            INSERT INTO public.financial_recurring_skips (recurring_entry_id, competence_month)
            VALUES (%(entry_id)s, %(ym)s)
            ON CONFLICT (recurring_entry_id, competence_month) DO NOTHING
            """,
            {"entry_id": entry_id, "ym": ym},
        )


def apply_transaction_recurring_action(
    conn: psycopg.Connection,
    transaction_id: UUID,
    payload: TransactionRecurringActionRequest,
) -> TransactionRecurringActionResult:
    """Execute Google-Calendar-style pause / resume / single-delete / cancel-future on a recurring transaction."""
    tx = get_transaction(conn, transaction_id)
    if tx.recurring_entry_id is None:
        raise BusinessRuleError(
            "Este lançamento não está vinculado a uma conta recorrente ou assinatura."
        )

    entry = get_recurring_entry(conn, tx.recurring_entry_id)
    ym = tx.recurring_competence_month or _format_invoice_month(
        tx.occurred_on.year, tx.occurred_on.month
    )
    action = payload.action

    if action == "pause":
        with conn.transaction(), conn.cursor() as cur:
            cur.execute(
                """
                UPDATE public.financial_recurring_entries
                SET status = 'paused'
                WHERE id = %(entry_id)s
                """,
                {"entry_id": entry.id},
            )
            cur.execute(
                """
                UPDATE public.financial_transactions
                SET status = 'paused'
                WHERE id = %(tx_id)s
                """,
                {"tx_id": tx.id},
            )
        return TransactionRecurringActionResult(
            action="pause",
            transaction=get_transaction(conn, tx.id),
            recurring_entry_status="paused",
        )

    if action == "resume":
        with conn.transaction(), conn.cursor() as cur:
            cur.execute(
                """
                UPDATE public.financial_recurring_entries
                SET status = 'active',
                    end_month = NULL
                WHERE id = %(entry_id)s
                """,
                {"entry_id": entry.id},
            )
            cur.execute(
                """
                UPDATE public.financial_transactions
                SET status = 'posted'
                WHERE id = %(tx_id)s
                """,
                {"tx_id": tx.id},
            )
        return TransactionRecurringActionResult(
            action="resume",
            transaction=get_transaction(conn, tx.id),
            recurring_entry_status="active",
        )

    if action == "delete_single":
        with conn.transaction(), conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO public.financial_recurring_skips (recurring_entry_id, competence_month)
                VALUES (%(entry_id)s, %(ym)s)
                ON CONFLICT (recurring_entry_id, competence_month) DO NOTHING
                """,
                {"entry_id": entry.id, "ym": ym},
            )
            cur.execute(
                "DELETE FROM public.financial_transactions WHERE id = %(tx_id)s",
                {"tx_id": tx.id},
            )
        return TransactionRecurringActionResult(
            action="delete_single",
            transaction=None,
            recurring_entry_status=entry.status,
        )

    # action == "cancel_future"
    y, m = _parse_invoice_month(ym)
    prev_ym = _format_invoice_month(*_shift_month(y, m, -1))
    end_month: str | None = max(prev_ym, entry.start_month)
    next_status: RecurringEntryStatus = "cancelled"

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO public.financial_recurring_skips (recurring_entry_id, competence_month)
            VALUES (%(entry_id)s, %(ym)s)
            ON CONFLICT (recurring_entry_id, competence_month) DO NOTHING
            """,
            {"entry_id": entry.id, "ym": ym},
        )
        cur.execute(
            """
            DELETE FROM public.financial_transactions
            WHERE id = %(tx_id)s
               OR (
                   recurring_entry_id = %(entry_id)s
                   AND (
                       (recurring_competence_month IS NOT NULL AND recurring_competence_month >= %(ym)s)
                       OR (recurring_competence_month IS NULL AND occurred_on >= %(occurred_on)s)
                   )
               )
            """,
            {
                "tx_id": tx.id,
                "entry_id": entry.id,
                "ym": ym,
                "occurred_on": tx.occurred_on,
            },
        )
        cur.execute(
            """
            UPDATE public.financial_recurring_entries
            SET status = %(status)s,
                end_month = %(end_month)s
            WHERE id = %(entry_id)s
            """,
            {"status": next_status, "end_month": end_month, "entry_id": entry.id},
        )

    return TransactionRecurringActionResult(
        action="cancel_future",
        transaction=None,
        recurring_entry_status=next_status,
    )


def get_recurring_overview(
    conn: psycopg.Connection,
    *,
    month: str | None = None,
    reference_date: date | None = None,
    include_cancelled: bool = False,
) -> RecurringOverview:
    """Return monthly status for all recurring entries and variable bill reminders."""
    ref = reference_date or date.today()
    materialize_due_fixed_recurring_entries(conn, reference_date=ref)

    target_month = (
        _format_invoice_month(*_parse_invoice_month(month))
        if month is not None
        else _format_invoice_month(ref.year, ref.month)
    )
    target_year, target_m = _parse_invoice_month(target_month)
    zero = Decimal("0.00")

    query = _RECURRING_SELECT
    if not include_cancelled:
        query += " WHERE r.status <> 'cancelled'"
    query += """
        ORDER BY
            CASE r.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END,
            r.billing_day ASC,
            lower(r.name) ASC
    """

    with conn.cursor() as cur:
        cur.execute(query)
        entry_rows = cur.fetchall()

        cur.execute(
            _TRANSACTION_SELECT
            + """
            WHERE t.recurring_entry_id IS NOT NULL
              AND t.recurring_competence_month = %(ym)s
            """,
            {"ym": target_month},
        )
        tx_rows = cur.fetchall()

        cur.execute(
            """
            SELECT recurring_entry_id
            FROM public.financial_recurring_skips
            WHERE competence_month = %(ym)s
            """,
            {"ym": target_month},
        )
        skipped_ids = {r["recurring_entry_id"] for r in cur.fetchall()}

    tx_by_entry = {
        row["recurring_entry_id"]: TransactionRead.model_validate(row)
        for row in tx_rows
    }

    items: list[RecurringMonthItem] = []
    fixed_posted_total = zero
    fixed_scheduled_total = zero
    variable_posted_total = zero
    variable_estimated_pending_total = zero
    pending_variable_count = 0
    overdue_variable_count = 0
    paused_count = 0
    active_entries_count = 0

    for row in entry_rows:
        entry = RecurringEntryRead.model_validate(row)
        tx = tx_by_entry.get(entry.id)
        due_date = _clamped_month_date(target_year, target_m, entry.billing_day)

        if entry.status == "active":
            active_entries_count += 1

        in_range = entry.start_month <= target_month and (
            entry.end_month is None or entry.end_month >= target_month
        )

        month_status: RecurringMonthItemStatus
        is_overdue = False

        if tx is not None:
            if tx.status == "paused":
                month_status = "paused"
                paused_count += 1
            else:
                month_status = "posted"
                if entry.mode == "fixed":
                    fixed_posted_total += tx.amount
                else:
                    variable_posted_total += tx.amount
        elif not in_range or entry.status == "cancelled":
            if not in_range and tx is None and entry.start_month > target_month:
                month_status = "inactive"
            else:
                continue
        elif entry.status == "paused":
            month_status = "paused"
            paused_count += 1
        elif entry.id in skipped_ids:
            month_status = "skipped"
        elif entry.mode == "fixed":
            month_status = "scheduled"
            if entry.expected_amount is not None:
                fixed_scheduled_total += entry.expected_amount
        else:
            month_status = "pending_value"
            pending_variable_count += 1
            if entry.expected_amount is not None:
                variable_estimated_pending_total += entry.expected_amount
            if ref > due_date:
                is_overdue = True
                overdue_variable_count += 1

        items.append(
            RecurringMonthItem(
                entry=entry,
                competence_month=target_month,
                due_date=due_date,
                month_status=month_status,
                is_overdue=is_overdue,
                transaction=tx,
            )
        )

    return RecurringOverview(
        month=target_month,
        reference_date=ref,
        summary=RecurringMonthSummary(
            fixed_posted_total=fixed_posted_total,
            fixed_scheduled_total=fixed_scheduled_total,
            variable_posted_total=variable_posted_total,
            variable_estimated_pending_total=variable_estimated_pending_total,
            pending_variable_count=pending_variable_count,
            overdue_variable_count=overdue_variable_count,
            paused_count=paused_count,
            active_entries_count=active_entries_count,
        ),
        items=items,
    )
