"""REST endpoints for financial categories, transactions, and summary."""

from datetime import date
from typing import Annotated
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, Query, Response, status

from app.core.db import get_db
from app.repositories import finance as finance_repo
from app.repositories import investments as investments_repo
from app.schemas.finance import (
    CardInvoicePayRequest,
    CardInvoiceRead,
    CardInvoicesOverview,
    CategoryCreate,
    CategoryRead,
    CategoryUpdate,
    FinanceAnalytics,
    FinancialCardCreate,
    FinancialCardRead,
    FinancialCardUpdate,
    FinancialKind,
    FinancialSummary,
    PaymentMethod,
    RecurringBillRegisterRequest,
    RecurringEntryCreate,
    RecurringEntryRead,
    RecurringEntryUpdate,
    RecurringOverview,
    TransactionConfirmRequest,
    TransactionCreate,
    TransactionRead,
    TransactionRecurringActionRequest,
    TransactionRecurringActionResult,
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
)
from app.schemas.investments import (
    InvestmentAssetCreate,
    InvestmentAssetRead,
    InvestmentAssetUpdate,
    InvestmentMovementCreate,
    InvestmentMovementRead,
    InvestmentMovementType,
    InvestmentsOverview,
)

router = APIRouter(prefix="/finance", tags=["finance"])

DbConn = Annotated[psycopg.Connection, Depends(get_db)]


@router.post(
    "/categories",
    response_model=CategoryRead,
    status_code=status.HTTP_201_CREATED,
    summary="Cria uma categoria financeira",
)
def create_category(payload: CategoryCreate, conn: DbConn) -> CategoryRead:
    """Create a financial category."""
    return finance_repo.create_category(conn, payload)


@router.get(
    "/categories",
    response_model=list[CategoryRead],
    summary="Lista categorias financeiras",
)
def list_categories(
    conn: DbConn,
    kind: FinancialKind | None = None,
) -> list[CategoryRead]:
    """List financial categories optionally filtered by kind."""
    return finance_repo.list_categories(conn, kind=kind)


@router.get(
    "/categories/{category_id}",
    response_model=CategoryRead,
    summary="Obtém uma categoria financeira",
)
def get_category(category_id: UUID, conn: DbConn) -> CategoryRead:
    """Return a financial category by ID."""
    return finance_repo.get_category(conn, category_id)


@router.patch(
    "/categories/{category_id}",
    response_model=CategoryRead,
    summary="Atualiza uma categoria financeira",
)
def update_category(
    category_id: UUID,
    payload: CategoryUpdate,
    conn: DbConn,
) -> CategoryRead:
    """Update fields of a financial category."""
    return finance_repo.update_category(conn, category_id, payload)


@router.delete(
    "/categories/{category_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove uma categoria financeira",
)
def delete_category(category_id: UUID, conn: DbConn) -> Response:
    """Delete a financial category by ID."""
    finance_repo.delete_category(conn, category_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/cards",
    response_model=FinancialCardRead,
    status_code=status.HTTP_201_CREATED,
    summary="Cadastra um cartão ou conta (sem dados sensíveis)",
)
def create_card(payload: FinancialCardCreate, conn: DbConn) -> FinancialCardRead:
    """Create a non-sensitive financial card or bank account."""
    return finance_repo.create_card(conn, payload)


@router.get(
    "/cards",
    response_model=list[FinancialCardRead],
    summary="Lista cartões e contas cadastrados",
)
def list_cards(
    conn: DbConn,
    active_only: bool = False,
) -> list[FinancialCardRead]:
    """List registered financial cards."""
    return finance_repo.list_cards(conn, active_only=active_only)


@router.get(
    "/cards/{card_id}",
    response_model=FinancialCardRead,
    summary="Obtém um cartão ou conta",
)
def get_card(card_id: UUID, conn: DbConn) -> FinancialCardRead:
    """Return a single financial card by ID."""
    return finance_repo.get_card(conn, card_id)


@router.patch(
    "/cards/{card_id}",
    response_model=FinancialCardRead,
    summary="Atualiza um cartão ou conta",
)
def update_card(
    card_id: UUID,
    payload: FinancialCardUpdate,
    conn: DbConn,
) -> FinancialCardRead:
    """Update fields of a financial card."""
    return finance_repo.update_card(conn, card_id, payload)


@router.delete(
    "/cards/{card_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove um cartão ou conta",
)
def delete_card(card_id: UUID, conn: DbConn) -> Response:
    """Delete a financial card by ID (keeps linked transactions)."""
    finance_repo.delete_card(conn, card_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/transactions",
    response_model=TransactionRead,
    status_code=status.HTTP_201_CREATED,
    summary="Cria um lançamento financeiro",
)
def create_transaction(
    payload: TransactionCreate,
    conn: DbConn,
    reference_date: date | None = None,
) -> TransactionRead:
    """Create a new income or expense transaction (supports installments and future scheduled items)."""
    return finance_repo.create_transaction(
        conn, payload, reference_date=reference_date
    )


@router.get(
    "/transactions",
    response_model=list[TransactionRead],
    summary="Lista lançamentos financeiros",
)
def list_transactions(
    conn: DbConn,
    kind: FinancialKind | None = None,
    category_id: UUID | None = None,
    payment_method: PaymentMethod | None = None,
    card_id: UUID | None = None,
    invoice_month: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    reference_date: date | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> list[TransactionRead]:
    """List transactions with optional filters and pagination."""
    return finance_repo.list_transactions(
        conn,
        kind=kind,
        category_id=category_id,
        payment_method=payment_method,
        card_id=card_id,
        invoice_month=invoice_month,
        start_date=start_date,
        end_date=end_date,
        reference_date=reference_date,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/transactions/{transaction_id}",
    response_model=TransactionRead,
    summary="Obtém um lançamento financeiro",
)
def get_transaction(transaction_id: UUID, conn: DbConn) -> TransactionRead:
    """Return a single financial transaction by ID."""
    return finance_repo.get_transaction(conn, transaction_id)


@router.patch(
    "/transactions/{transaction_id}",
    response_model=TransactionRead,
    summary="Atualiza um lançamento financeiro",
)
def update_transaction(
    transaction_id: UUID,
    payload: TransactionUpdate,
    conn: DbConn,
) -> TransactionRead:
    """Update fields of a financial transaction."""
    return finance_repo.update_transaction(conn, transaction_id, payload)


@router.delete(
    "/transactions/{transaction_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove um lançamento financeiro",
)
def delete_transaction(transaction_id: UUID, conn: DbConn) -> Response:
    """Delete a financial transaction by ID."""
    finance_repo.delete_transaction(conn, transaction_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/transactions/{transaction_id}/confirm",
    response_model=TransactionRead,
    summary="Confirma o recebimento ou pagamento de um lançamento futuro/previsto",
)
def confirm_scheduled_transaction(
    transaction_id: UUID,
    conn: DbConn,
    payload: TransactionConfirmRequest | None = None,
    reference_date: date | None = None,
) -> TransactionRead:
    """Mark a scheduled future transaction as realized ('posted')."""
    return finance_repo.confirm_scheduled_transaction(
        conn,
        transaction_id,
        payload or TransactionConfirmRequest(),
        reference_date=reference_date,
    )


@router.post(
    "/transactions/{transaction_id}/recurring-action",
    response_model=TransactionRecurringActionResult,
    summary="Pausa, reativa, exclui só este mês ou encerra recorrência de um lançamento",
)
def apply_transaction_recurring_action(
    transaction_id: UUID,
    payload: TransactionRecurringActionRequest,
    conn: DbConn,
) -> TransactionRecurringActionResult:
    """Apply Google-Calendar-style recurring action on a linked transaction."""
    return finance_repo.apply_transaction_recurring_action(
        conn, transaction_id, payload
    )


@router.get(
    "/summary",
    response_model=FinancialSummary,
    summary="Resumo financeiro do período",
)
def get_summary(
    conn: DbConn,
    start_date: date | None = None,
    end_date: date | None = None,
    reference_date: date | None = None,
) -> FinancialSummary:
    """Return total income, total expense, balance, and count for a period."""
    return finance_repo.get_financial_summary(
        conn,
        start_date=start_date,
        end_date=end_date,
        reference_date=reference_date,
    )


@router.get(
    "/analytics",
    response_model=FinanceAnalytics,
    summary="Análise financeira por categoria e comparativo mensal",
)
def get_analytics(
    conn: DbConn,
    months: int = Query(default=6, ge=1, le=24),
    reference_date: date | None = None,
) -> FinanceAnalytics:
    """Return category breakdowns and monthly income/expense trends."""
    return finance_repo.get_financial_analytics(
        conn,
        months=months,
        reference_date=reference_date,
    )


@router.get(
    "/invoices",
    response_model=CardInvoicesOverview,
    summary="Faturas mensais consolidadas por cartão",
)
def get_invoices(
    conn: DbConn,
    month: str | None = None,
    reference_date: date | None = None,
) -> CardInvoicesOverview:
    """Return monthly credit card invoices, status, limit usage, and items."""
    return finance_repo.get_card_invoices_overview(
        conn,
        month=month,
        reference_date=reference_date,
    )


@router.post(
    "/cards/{card_id}/invoices/{invoice_month}/pay",
    response_model=CardInvoiceRead,
    summary="Marca a fatura de um cartão como paga (sem duplicar despesas)",
)
def pay_card_invoice(
    card_id: UUID,
    invoice_month: str,
    conn: DbConn,
    payload: CardInvoicePayRequest | None = None,
    reference_date: date | None = None,
) -> CardInvoiceRead:
    """Record payment settlement for a card's monthly invoice."""
    return finance_repo.pay_card_invoice(
        conn,
        card_id,
        invoice_month,
        payload or CardInvoicePayRequest(),
        reference_date=reference_date,
    )


@router.delete(
    "/cards/{card_id}/invoices/{invoice_month}/pay",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Estorna/reabre uma fatura marcada como paga",
)
def reopen_card_invoice(
    card_id: UUID,
    invoice_month: str,
    conn: DbConn,
) -> Response:
    """Undo settlement and reopen a card invoice."""
    finance_repo.reopen_card_invoice(conn, card_id, invoice_month)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/recurring",
    response_model=RecurringOverview,
    summary="Visão mensal de contas recorrentes (variáveis) e assinaturas (fixas)",
)
def get_recurring_overview(
    conn: DbConn,
    month: str | None = None,
    reference_date: date | None = None,
    include_cancelled: bool = False,
) -> RecurringOverview:
    """Auto-materialize due fixed subscriptions and return monthly recurring overview."""
    return finance_repo.get_recurring_overview(
        conn,
        month=month,
        reference_date=reference_date,
        include_cancelled=include_cancelled,
    )


@router.post(
    "/recurring",
    response_model=RecurringEntryRead,
    status_code=status.HTTP_201_CREATED,
    summary="Cadastra uma assinatura fixa ou conta variável recorrente",
)
def create_recurring_entry(
    payload: RecurringEntryCreate,
    conn: DbConn,
    reference_date: date | None = None,
) -> RecurringEntryRead:
    """Create a recurring entry and auto-post if fixed and already due."""
    return finance_repo.create_recurring_entry(
        conn, payload, reference_date=reference_date
    )


@router.get(
    "/recurring/{entry_id}",
    response_model=RecurringEntryRead,
    summary="Obtém uma conta recorrente ou assinatura",
)
def get_recurring_entry(entry_id: UUID, conn: DbConn) -> RecurringEntryRead:
    """Return a single recurring entry by ID."""
    return finance_repo.get_recurring_entry(conn, entry_id)


@router.patch(
    "/recurring/{entry_id}",
    response_model=RecurringEntryRead,
    summary="Atualiza uma conta recorrente ou assinatura",
)
def update_recurring_entry(
    entry_id: UUID,
    payload: RecurringEntryUpdate,
    conn: DbConn,
    reference_date: date | None = None,
) -> RecurringEntryRead:
    """Partially update a recurring entry."""
    return finance_repo.update_recurring_entry(
        conn, entry_id, payload, reference_date=reference_date
    )


@router.delete(
    "/recurring/{entry_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove uma conta recorrente ou assinatura (mantém lançamentos passados)",
)
def delete_recurring_entry(entry_id: UUID, conn: DbConn) -> Response:
    """Delete a recurring entry template."""
    finance_repo.delete_recurring_entry(conn, entry_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/recurring/{entry_id}/months/{competence_month}/register",
    response_model=TransactionRead,
    summary="Registra o valor da conta variável (ou antecipa assinatura) no mês",
)
def register_recurring_bill_for_month(
    entry_id: UUID,
    competence_month: str,
    conn: DbConn,
    payload: RecurringBillRegisterRequest | None = None,
) -> TransactionRead:
    """Create or update the monthly expense transaction for a recurring entry."""
    return finance_repo.register_recurring_bill_for_month(
        conn,
        entry_id,
        competence_month,
        payload or RecurringBillRegisterRequest(),
    )


@router.post(
    "/recurring/{entry_id}/months/{competence_month}/skip",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Dispensa/pula uma conta recorrente apenas na competência informada",
)
def skip_recurring_month(
    entry_id: UUID,
    competence_month: str,
    conn: DbConn,
) -> Response:
    """Skip a single competence month for a recurring entry."""
    finance_repo.skip_recurring_month(conn, entry_id, competence_month)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/wishlist/summary",
    response_model=WishlistSummary,
    summary="Resumo financeiro das compras futuras planejadas",
)
def get_wishlist_summary(conn: DbConn) -> WishlistSummary:
    """Return aggregated counts and planned totals for future purchases."""
    return finance_repo.get_wishlist_summary(conn)


@router.post(
    "/wishlist",
    response_model=WishlistItemRead,
    status_code=status.HTTP_201_CREATED,
    summary="Cadastra um item de compra futura",
)
def create_wishlist_item(payload: WishlistItemCreate, conn: DbConn) -> WishlistItemRead:
    """Create a planned future purchase item."""
    return finance_repo.create_wishlist_item(conn, payload)


@router.get(
    "/wishlist",
    response_model=list[WishlistItemRead],
    summary="Lista compras futuras planejadas",
)
def list_wishlist_items(
    conn: DbConn,
    item_status: Annotated[WishlistStatus | None, Query(alias="status")] = None,
    importance: WishlistImportance | None = None,
    category_id: UUID | None = None,
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> list[WishlistItemRead]:
    """List wishlist items filtered by status, importance, and category."""
    return finance_repo.list_wishlist_items(
        conn,
        status=item_status,
        importance=importance,
        category_id=category_id,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/wishlist/{item_id}",
    response_model=WishlistItemRead,
    summary="Obtém um item de compra futura",
)
def get_wishlist_item(item_id: UUID, conn: DbConn) -> WishlistItemRead:
    """Return a single wishlist item by ID."""
    return finance_repo.get_wishlist_item(conn, item_id)


@router.patch(
    "/wishlist/{item_id}",
    response_model=WishlistItemRead,
    summary="Atualiza um item de compra futura",
)
def update_wishlist_item(
    item_id: UUID,
    payload: WishlistItemUpdate,
    conn: DbConn,
) -> WishlistItemRead:
    """Partially update a wishlist item."""
    return finance_repo.update_wishlist_item(conn, item_id, payload)


@router.delete(
    "/wishlist/{item_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove um item de compra futura",
)
def delete_wishlist_item(item_id: UUID, conn: DbConn) -> Response:
    """Delete a wishlist item by ID."""
    finance_repo.delete_wishlist_item(conn, item_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/wishlist/{item_id}/price-snapshots",
    response_model=WishlistItemRead,
    summary="Registra nova observação de preço (manual ou Price Tracker)",
)
def record_wishlist_price_snapshot(
    item_id: UUID,
    payload: WishlistPriceSnapshotCreate,
    conn: DbConn,
) -> WishlistItemRead:
    """Record a new price snapshot and update current/lowest price."""
    return finance_repo.record_wishlist_price_snapshot(conn, item_id, payload)


@router.get(
    "/wishlist/{item_id}/price-history",
    response_model=list[WishlistPriceSnapshotRead],
    summary="Histórico de preços observados do item",
)
def list_wishlist_price_history(
    item_id: UUID,
    conn: DbConn,
    limit: int = Query(default=30, ge=1, le=120),
) -> list[WishlistPriceSnapshotRead]:
    """Return price snapshots for a wishlist item."""
    return finance_repo.list_wishlist_price_history(conn, item_id, limit=limit)


@router.post(
    "/wishlist/{item_id}/purchase",
    response_model=WishlistItemRead,
    summary="Converte compra futura em lançamento de despesa realizado",
)
def purchase_wishlist_item(
    item_id: UUID,
    payload: WishlistPurchaseRequest,
    conn: DbConn,
) -> WishlistItemRead:
    """Mark a wishlist item as purchased and create its financial transaction."""
    return finance_repo.purchase_wishlist_item(conn, item_id, payload)


@router.get(
    "/investments",
    response_model=InvestmentsOverview,
    summary="Carteira consolidada de investimentos, indicadores BCB e evolução patrimonial",
)
def get_investments_overview(
    conn: DbConn,
    months: int = Query(default=6, ge=1, le=24),
    reference_date: date | None = None,
    include_inactive: bool = False,
) -> InvestmentsOverview:
    """Return portfolio summary, auto-synced BCB rates, allocation, evolution, and assets."""
    return investments_repo.get_investments_overview(
        conn,
        months=months,
        reference_date=reference_date,
        include_inactive=include_inactive,
    )


@router.post(
    "/investments/assets",
    response_model=InvestmentAssetRead,
    status_code=status.HTTP_201_CREATED,
    summary="Cadastra um ativo ou caixinha de investimento",
)
def create_investment_asset(
    payload: InvestmentAssetCreate,
    conn: DbConn,
    reference_date: date | None = None,
) -> InvestmentAssetRead:
    """Create an investment asset with optional initial contribution."""
    return investments_repo.create_investment_asset(
        conn,
        payload,
        reference_date=reference_date,
    )


@router.get(
    "/investments/assets/{asset_id}",
    response_model=InvestmentAssetRead,
    summary="Obtém um ativo de investimento com saldo atualizado",
)
def get_investment_asset(
    asset_id: UUID,
    conn: DbConn,
    reference_date: date | None = None,
) -> InvestmentAssetRead:
    """Return a single investment asset with live valuation."""
    return investments_repo.get_investment_asset(
        conn,
        asset_id,
        reference_date=reference_date,
    )


@router.patch(
    "/investments/assets/{asset_id}",
    response_model=InvestmentAssetRead,
    summary="Atualiza um ativo ou calibra saldo/posição atual",
)
def update_investment_asset(
    asset_id: UUID,
    payload: InvestmentAssetUpdate,
    conn: DbConn,
    reference_date: date | None = None,
) -> InvestmentAssetRead:
    """Partially update an investment asset or set manual position snapshot."""
    return investments_repo.update_investment_asset(
        conn,
        asset_id,
        payload,
        reference_date=reference_date,
    )


@router.delete(
    "/investments/assets/{asset_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove um ativo de investimento e suas movimentações",
)
def delete_investment_asset(asset_id: UUID, conn: DbConn) -> Response:
    """Delete an investment asset."""
    investments_repo.delete_investment_asset(conn, asset_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/investments/movements",
    response_model=list[InvestmentMovementRead],
    summary="Lista movimentações de investimentos (aportes, resgates e proventos)",
)
def list_investment_movements(
    conn: DbConn,
    asset_id: UUID | None = None,
    movement_type: InvestmentMovementType | None = None,
    limit: int = Query(default=50, ge=1, le=200),
) -> list[InvestmentMovementRead]:
    """List investment movements separated from consumption expenses."""
    return investments_repo.list_investment_movements(
        conn,
        asset_id=asset_id,
        movement_type=movement_type,
        limit=limit,
    )


@router.post(
    "/investments/assets/{asset_id}/movements",
    response_model=InvestmentMovementRead,
    status_code=status.HTTP_201_CREATED,
    summary="Registra aporte, resgate ou provento em um ativo",
)
def create_investment_movement(
    asset_id: UUID,
    payload: InvestmentMovementCreate,
    conn: DbConn,
) -> InvestmentMovementRead:
    """Record a contribution, redemption, or dividend without inflating consumption expenses."""
    return investments_repo.create_investment_movement(conn, asset_id, payload)


@router.delete(
    "/investments/movements/{movement_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove uma movimentação de investimento",
)
def delete_investment_movement(movement_id: UUID, conn: DbConn) -> Response:
    """Delete an investment movement."""
    investments_repo.delete_investment_movement(conn, movement_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
