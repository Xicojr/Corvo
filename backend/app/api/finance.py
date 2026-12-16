"""REST endpoints for financial categories, transactions, and summary."""

from datetime import date
from typing import Annotated
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, Query, Response, status

from app.core.db import get_db
from app.repositories import finance as finance_repo
from app.schemas.finance import (
    CategoryCreate,
    CategoryRead,
    CategoryUpdate,
    FinanceAnalytics,
    FinancialKind,
    FinancialSummary,
    TransactionCreate,
    TransactionRead,
    TransactionUpdate,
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
    "/transactions",
    response_model=TransactionRead,
    status_code=status.HTTP_201_CREATED,
    summary="Cria um lançamento financeiro",
)
def create_transaction(payload: TransactionCreate, conn: DbConn) -> TransactionRead:
    """Create a new income or expense transaction."""
    return finance_repo.create_transaction(conn, payload)


@router.get(
    "/transactions",
    response_model=list[TransactionRead],
    summary="Lista lançamentos financeiros",
)
def list_transactions(
    conn: DbConn,
    kind: FinancialKind | None = None,
    category_id: UUID | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> list[TransactionRead]:
    """List transactions with optional filters and pagination."""
    return finance_repo.list_transactions(
        conn,
        kind=kind,
        category_id=category_id,
        start_date=start_date,
        end_date=end_date,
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


@router.get(
    "/summary",
    response_model=FinancialSummary,
    summary="Resumo financeiro do período",
)
def get_summary(
    conn: DbConn,
    start_date: date | None = None,
    end_date: date | None = None,
) -> FinancialSummary:
    """Return total income, total expense, balance, and count for a period."""
    return finance_repo.get_financial_summary(
        conn,
        start_date=start_date,
        end_date=end_date,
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
