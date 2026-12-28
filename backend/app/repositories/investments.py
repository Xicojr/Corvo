"""PostgreSQL repository for investments, patrimonial tracking, and BCB-indexed yields."""

from __future__ import annotations

from calendar import monthrange
from datetime import date
from decimal import Decimal
from typing import Any
from uuid import UUID

import psycopg
from psycopg import sql

from app.core.errors import BusinessRuleError, NotFoundError
from app.repositories.common import build_update_parts
from app.schemas.investments import (
    AssetClassAllocationItem,
    InvestmentAssetClass,
    InvestmentAssetCreate,
    InvestmentAssetRead,
    InvestmentAssetUpdate,
    InvestmentMovementCreate,
    InvestmentMovementRead,
    InvestmentMovementType,
    InvestmentsOverview,
    InvestmentsSummary,
    MarketIndicatorsRead,
    MonthlyPatrimonyPoint,
)
from app.services.market_indicators import (
    MarketIndicatorsSnapshot,
    evaluate_asset_position,
    load_market_indicators,
)

_ZERO = Decimal("0.00")

_ASSET_UPDATABLE_FIELDS = (
    "name",
    "asset_class",
    "institution",
    "ticker",
    "indexer",
    "indexer_rate",
    "tax_exempt",
    "liquidity_label",
    "maturity_date",
    "manual_balance",
    "manual_balance_on",
    "color",
    "is_active",
    "notes",
)

_ASSET_SELECT = """
    SELECT
        id, name, asset_class, institution, ticker, indexer, indexer_rate,
        tax_exempt, liquidity_label, maturity_date, manual_balance, manual_balance_on,
        color, is_active, notes, created_at, updated_at
    FROM public.financial_investment_assets
"""

_MOVEMENT_SELECT = """
    SELECT
        m.id,
        m.asset_id,
        a.name AS asset_name,
        a.asset_class,
        m.movement_type,
        m.amount,
        m.occurred_on,
        m.notes,
        m.created_at,
        m.updated_at
    FROM public.financial_investment_movements m
    JOIN public.financial_investment_assets a ON a.id = m.asset_id
"""


def _shift_month(year: int, month: int, delta: int) -> tuple[int, int]:
    total = year * 12 + (month - 1) + delta
    return total // 12, (total % 12) + 1


def _validate_indexer_rate(indexer: str, indexer_rate: Decimal | None) -> Decimal | None:
    if indexer in ("manual", "poupanca"):
        return None
    if indexer == "selic" and indexer_rate is None:
        return Decimal(100)
    if indexer in ("cdi", "prefixado") and indexer_rate is None:
        raise BusinessRuleError(
            "Informe a taxa do indexador (ex.: 100 para 100% do CDI ou 14,2 para 14,2% a.a.)."
        )
    return indexer_rate


def _fetch_asset_row(conn: psycopg.Connection, asset_id: UUID) -> dict[str, Any]:
    with conn.cursor() as cur:
        cur.execute(_ASSET_SELECT + " WHERE id = %(id)s", {"id": asset_id})
        row = cur.fetchone()
    if row is None:
        raise NotFoundError("Ativo de investimento não encontrado.")
    return row


def _build_asset_read(
    asset_row: dict[str, Any],
    movements: list[dict[str, Any]],
    indicators: MarketIndicatorsSnapshot,
    *,
    as_of_date: date,
) -> InvestmentAssetRead:
    valuation = evaluate_asset_position(
        asset_row,
        movements,
        indicators,
        as_of_date=as_of_date,
    )
    return InvestmentAssetRead(
        **asset_row,
        total_contributions=valuation.total_contributions,
        total_redemptions=valuation.total_redemptions,
        total_dividends=valuation.total_dividends,
        net_invested=valuation.net_invested,
        gross_balance=valuation.gross_balance,
        gross_yield=valuation.gross_yield,
        return_pct=valuation.return_pct,
        ir_rate_pct=valuation.ir_rate_pct,
        estimated_ir=valuation.estimated_ir,
        estimated_net_balance=valuation.estimated_net_balance,
        movement_count=valuation.movement_count,
    )


def get_investment_asset(
    conn: psycopg.Connection,
    asset_id: UUID,
    *,
    reference_date: date | None = None,
    sync_remote: bool = True,
) -> InvestmentAssetRead:
    """Return a single investment asset with its current computed position."""
    ref = reference_date or date.today()
    asset_row = _fetch_asset_row(conn, asset_id)
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, asset_id, movement_type, amount, occurred_on, notes, created_at, updated_at
            FROM public.financial_investment_movements
            WHERE asset_id = %(asset_id)s
            ORDER BY occurred_on ASC, created_at ASC
            """,
            {"asset_id": asset_id},
        )
        movements = cur.fetchall()

    earliest = movements[0]["occurred_on"] if movements else asset_row.get("manual_balance_on")
    indicators = load_market_indicators(
        conn,
        reference_date=ref,
        earliest_needed_date=earliest,
        sync_remote=sync_remote,
    )
    return _build_asset_read(asset_row, movements, indicators, as_of_date=ref)


def _resolve_asset_card_id(
    cur: psycopg.Cursor[Any],
    asset_card_id: UUID | None,
    institution: str | None,
) -> UUID | None:
    """Resolve explicit card_id or auto-match an active bank account by institution name."""
    if asset_card_id is not None:
        return asset_card_id
    if not institution or not institution.strip():
        return None
    cur.execute(
        """
        SELECT id FROM public.financial_cards
        WHERE is_active = TRUE AND lower(trim(name)) = lower(trim(%(inst)s))
        LIMIT 1
        """,
        {"inst": institution},
    )
    row = cur.fetchone()
    return row["id"] if row is not None else None


def _insert_mirrored_ledger_transaction(
    cur: psycopg.Cursor[Any],
    *,
    asset_name: str,
    movement_id: UUID,
    movement_type: InvestmentMovementType,
    amount: Decimal,
    occurred_on: date,
    notes: str | None,
    card_id: UUID | None = None,
) -> None:
    """Mirror an investment movement into financial_transactions (1:1 cash flow sync)."""
    if movement_type == "contribution":
        kind = "expense"
        prefix = "Aporte"
    elif movement_type == "redemption":
        kind = "income"
        prefix = "Resgate"
    else:
        kind = "income"
        prefix = "Provento"

    description = f"{prefix} · {asset_name}"[:255]
    cur.execute(
        """
        INSERT INTO public.financial_transactions (
            card_id, payment_method, kind, amount, currency, description, notes,
            occurred_on, source, status, investment_movement_id
        )
        VALUES (
            %(card_id)s, 'transfer', %(kind)s, %(amount)s, 'BRL', %(description)s, %(notes)s,
            %(occurred_on)s, 'investment', 'posted', %(movement_id)s
        )
        """,
        {
            "card_id": card_id,
            "kind": kind,
            "amount": amount,
            "description": description,
            "notes": notes,
            "occurred_on": occurred_on,
            "movement_id": movement_id,
        },
    )


def create_investment_asset(
    conn: psycopg.Connection,
    payload: InvestmentAssetCreate,
    *,
    reference_date: date | None = None,
    sync_remote: bool = True,
) -> InvestmentAssetRead:
    """Create an investment asset and optionally record its initial contribution."""
    ref = reference_date or date.today()
    resolved_rate = _validate_indexer_rate(payload.indexer, payload.indexer_rate)
    resolved_tax_exempt = True if payload.indexer == "poupanca" else payload.tax_exempt

    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO public.financial_investment_assets (
                name, asset_class, institution, ticker, indexer, indexer_rate,
                tax_exempt, liquidity_label, maturity_date, color, notes
            )
            VALUES (
                %(name)s, %(asset_class)s, %(institution)s, %(ticker)s, %(indexer)s,
                %(indexer_rate)s, %(tax_exempt)s, %(liquidity_label)s, %(maturity_date)s,
                %(color)s, %(notes)s
            )
            RETURNING id
            """,
            {
                **payload.model_dump(
                    exclude={
                        "initial_amount",
                        "initial_date",
                        "indexer_rate",
                        "tax_exempt",
                        "sync_to_ledger",
                    }
                ),
                "indexer_rate": resolved_rate,
                "tax_exempt": resolved_tax_exempt,
            },
        )
        created = cur.fetchone()
        assert created is not None
        asset_id = created["id"]

        if payload.initial_amount is not None:
            initial_date = payload.initial_date or ref
            cur.execute(
                """
                INSERT INTO public.financial_investment_movements (
                    asset_id, movement_type, amount, occurred_on, notes
                )
                VALUES (
                    %(asset_id)s, 'contribution', %(amount)s, %(occurred_on)s, 'Aporte inicial'
                )
                RETURNING id
                """,
                {
                    "asset_id": asset_id,
                    "amount": payload.initial_amount,
                    "occurred_on": initial_date,
                },
            )
            init_mov = cur.fetchone()
            if init_mov is not None and payload.sync_to_ledger:
                _insert_mirrored_ledger_transaction(
                    cur,
                    asset_name=payload.name,
                    movement_id=init_mov["id"],
                    movement_type="contribution",
                    amount=payload.initial_amount,
                    occurred_on=initial_date,
                    notes="Aporte inicial",
                )

    return get_investment_asset(
        conn,
        asset_id,
        reference_date=ref,
        sync_remote=sync_remote,
    )


def update_investment_asset(
    conn: psycopg.Connection,
    asset_id: UUID,
    payload: InvestmentAssetUpdate,
    *,
    reference_date: date | None = None,
    sync_remote: bool = True,
) -> InvestmentAssetRead:
    """Partially update an investment asset or calibrate its manual balance snapshot."""
    ref = reference_date or date.today()
    existing = _fetch_asset_row(conn, asset_id)

    effective_indexer = (
        payload.indexer
        if "indexer" in payload.model_fields_set and payload.indexer is not None
        else existing["indexer"]
    )
    effective_rate = (
        payload.indexer_rate
        if "indexer_rate" in payload.model_fields_set
        else existing["indexer_rate"]
    )
    resolved_rate = _validate_indexer_rate(effective_indexer, effective_rate)

    assignments, params = build_update_parts(payload, _ASSET_UPDATABLE_FIELDS)

    if effective_indexer in ("manual", "poupanca") and existing["indexer_rate"] is not None:
        if "indexer_rate" in params:
            params["indexer_rate"] = None
        else:
            assignments.append(sql.SQL("indexer_rate = NULL"))
    elif resolved_rate != existing["indexer_rate"] and "indexer_rate" not in params:
        assignments.append(sql.SQL("indexer_rate = %(indexer_rate)s"))
        params["indexer_rate"] = resolved_rate

    if effective_indexer == "poupanca" and not existing["tax_exempt"]:
        if "tax_exempt" in params:
            params["tax_exempt"] = True
        else:
            assignments.append(sql.SQL("tax_exempt = TRUE"))

    # Keep manual_balance and manual_balance_on paired cleanly
    bal_set = "manual_balance" in payload.model_fields_set
    bal_date_set = "manual_balance_on" in payload.model_fields_set
    if bal_set and payload.manual_balance is not None and not bal_date_set:
        assignments.append(sql.SQL("manual_balance_on = %(manual_balance_on)s"))
        params["manual_balance_on"] = ref
    elif bal_set and payload.manual_balance is None and not bal_date_set:
        assignments.append(sql.SQL("manual_balance_on = NULL"))

    if assignments:
        params["id"] = asset_id
        query = (
            sql.SQL("UPDATE public.financial_investment_assets SET ")
            + sql.SQL(", ").join(assignments)
            + sql.SQL(" WHERE id = %(id)s")
        )
        with conn.transaction(), conn.cursor() as cur:
            cur.execute(query, params)

    return get_investment_asset(
        conn,
        asset_id,
        reference_date=ref,
        sync_remote=sync_remote,
    )


def delete_investment_asset(conn: psycopg.Connection, asset_id: UUID) -> None:
    """Delete an investment asset and its cascaded movements."""
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.financial_investment_assets WHERE id = %(id)s RETURNING id",
            {"id": asset_id},
        )
        row = cur.fetchone()
    if row is None:
        raise NotFoundError("Ativo de investimento não encontrado.")


def create_investment_movement(
    conn: psycopg.Connection,
    asset_id: UUID,
    payload: InvestmentMovementCreate,
) -> InvestmentMovementRead:
    """Record a contribution, redemption, or dividend on an asset (optionally mirrored to ledger)."""
    asset_row = _fetch_asset_row(conn, asset_id)
    should_sync = (
        payload.sync_to_ledger
        if payload.sync_to_ledger is not None
        else payload.movement_type in ("contribution", "redemption")
    )
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO public.financial_investment_movements (
                asset_id, movement_type, amount, occurred_on, notes
            )
            VALUES (
                %(asset_id)s, %(movement_type)s, %(amount)s, %(occurred_on)s, %(notes)s
            )
            RETURNING id
            """,
            {
                "asset_id": asset_id,
                **payload.model_dump(exclude={"sync_to_ledger"}),
            },
        )
        row = cur.fetchone()
        assert row is not None
        mov_id = row["id"]

        if should_sync:
            resolved_card_id = _resolve_asset_card_id(
                cur,
                asset_row.get("card_id"),
                asset_row.get("institution"),
            )
            _insert_mirrored_ledger_transaction(
                cur,
                asset_name=asset_row["name"],
                movement_id=mov_id,
                movement_type=payload.movement_type,
                amount=payload.amount,
                occurred_on=payload.occurred_on,
                notes=payload.notes,
                card_id=resolved_card_id,
            )

        cur.execute(_MOVEMENT_SELECT + " WHERE m.id = %(id)s", {"id": mov_id})
        full = cur.fetchone()

    assert full is not None
    return InvestmentMovementRead.model_validate(full)


def list_investment_movements(
    conn: psycopg.Connection,
    *,
    asset_id: UUID | None = None,
    movement_type: InvestmentMovementType | None = None,
    limit: int = 50,
) -> list[InvestmentMovementRead]:
    """List investment movements ordered newest first."""
    conditions: list[sql.Composable] = []
    params: dict[str, Any] = {"limit": limit}
    if asset_id is not None:
        conditions.append(sql.SQL("m.asset_id = %(asset_id)s"))
        params["asset_id"] = asset_id
    if movement_type is not None:
        conditions.append(sql.SQL("m.movement_type = %(movement_type)s"))
        params["movement_type"] = movement_type

    where_clause = (
        sql.SQL(" WHERE ") + sql.SQL(" AND ").join(conditions)
        if conditions
        else sql.SQL("")
    )
    query = (
        sql.SQL(_MOVEMENT_SELECT)
        + where_clause
        + sql.SQL(" ORDER BY m.occurred_on DESC, m.created_at DESC LIMIT %(limit)s")
    )
    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()
    return [InvestmentMovementRead.model_validate(row) for row in rows]


def delete_investment_movement(conn: psycopg.Connection, movement_id: UUID) -> None:
    """Delete a single investment movement."""
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.financial_investment_movements WHERE id = %(id)s RETURNING id",
            {"id": movement_id},
        )
        row = cur.fetchone()
    if row is None:
        raise NotFoundError("Movimentação de investimento não encontrada.")


def get_investments_overview(
    conn: psycopg.Connection,
    *,
    months: int = 6,
    reference_date: date | None = None,
    include_inactive: bool = False,
    sync_remote: bool = True,
) -> InvestmentsOverview:
    """Return consolidated portfolio KPIs, BCB rates, allocation, monthly evolution, and assets."""
    ref = reference_date or date.today()
    asset_query = _ASSET_SELECT
    if not include_inactive:
        asset_query += " WHERE is_active = TRUE"
    asset_query += " ORDER BY is_active DESC, lower(name) ASC"

    with conn.cursor() as cur:
        cur.execute(asset_query)
        asset_rows = cur.fetchall()

        cur.execute(
            """
            SELECT id, asset_id, movement_type, amount, occurred_on, notes, created_at, updated_at
            FROM public.financial_investment_movements
            ORDER BY occurred_on ASC, created_at ASC
            """
        )
        all_movements = cur.fetchall()

        cur.execute(
            _MOVEMENT_SELECT
            + " ORDER BY m.occurred_on DESC, m.created_at DESC LIMIT 25"
        )
        recent_mov_rows = cur.fetchall()

    earliest_date: date | None = None
    if all_movements:
        earliest_date = all_movements[0]["occurred_on"]
    for a in asset_rows:
        m_on = a.get("manual_balance_on")
        if m_on is not None and (earliest_date is None or m_on < earliest_date):
            earliest_date = m_on

    indicators = load_market_indicators(
        conn,
        reference_date=ref,
        earliest_needed_date=earliest_date,
        sync_remote=sync_remote,
    )

    movements_by_asset: dict[UUID, list[dict[str, Any]]] = {}
    for mov in all_movements:
        movements_by_asset.setdefault(mov["asset_id"], []).append(mov)

    assets_read: list[InvestmentAssetRead] = [
        _build_asset_read(
            row,
            movements_by_asset.get(row["id"], []),
            indicators,
            as_of_date=ref,
        )
        for row in asset_rows
    ]
    # Order by current gross balance descending so largest positions lead
    assets_read.sort(key=lambda item: (-item.gross_balance, item.name.lower()))

    total_gross = sum((a.gross_balance for a in assets_read), _ZERO)
    total_net = sum((a.estimated_net_balance for a in assets_read), _ZERO)
    total_invested = sum((a.net_invested for a in assets_read), _ZERO)
    total_yield = total_gross - total_invested
    total_return_pct = (
        round(float((total_yield / total_invested) * 100), 2)
        if total_invested > _ZERO
        else 0.0
    )

    # Current month contributions/redemptions/dividends
    month_start = date(ref.year, ref.month, 1)
    month_end = date(ref.year, ref.month, monthrange(ref.year, ref.month)[1])
    active_ids = {a.id for a in assets_read}
    month_contribs = _ZERO
    month_redemptions = _ZERO
    month_dividends = _ZERO
    for mov in all_movements:
        if mov["asset_id"] not in active_ids:
            continue
        if month_start <= mov["occurred_on"] <= month_end:
            if mov["movement_type"] == "contribution":
                month_contribs += mov["amount"]
            elif mov["movement_type"] == "redemption":
                month_redemptions += mov["amount"]
            elif mov["movement_type"] == "dividend":
                month_dividends += mov["amount"]

    # Allocation by asset_class
    class_totals: dict[InvestmentAssetClass, dict[str, Any]] = {}
    for a in assets_read:
        bucket = class_totals.setdefault(
            a.asset_class,
            {"total_balance": _ZERO, "net_invested": _ZERO, "asset_count": 0},
        )
        bucket["total_balance"] += a.gross_balance
        bucket["net_invested"] += a.net_invested
        bucket["asset_count"] += 1

    allocation = [
        AssetClassAllocationItem(
            asset_class=cls_key,
            total_balance=data["total_balance"],
            net_invested=data["net_invested"],
            percentage=round(
                float((data["total_balance"] / total_gross) * 100)
                if total_gross > _ZERO
                else 0.0,
                1,
            ),
            asset_count=data["asset_count"],
        )
        for cls_key, data in sorted(
            class_totals.items(),
            key=lambda kv: (-kv[1]["total_balance"], kv[0]),
        )
    ]

    # Monthly patrimonial evolution for the last N months
    start_year, start_month = _shift_month(ref.year, ref.month, -(months - 1))
    monthly_evolution: list[MonthlyPatrimonyPoint] = []
    for offset in range(months):
        y, m = _shift_month(start_year, start_month, offset)
        ym = f"{y:04d}-{m:02d}"
        m_start = date(y, m, 1)
        m_end_day = monthrange(y, m)[1]
        m_as_of = min(ref, date(y, m, m_end_day))

        m_balance = _ZERO
        m_invested = _ZERO
        for row in asset_rows:
            val = evaluate_asset_position(
                row,
                movements_by_asset.get(row["id"], []),
                indicators,
                as_of_date=m_as_of,
            )
            m_balance += val.gross_balance
            m_invested += val.net_invested

        m_net_contrib = _ZERO
        for mov in all_movements:
            if mov["asset_id"] not in active_ids:
                continue
            if m_start <= mov["occurred_on"] <= m_as_of:
                if mov["movement_type"] == "contribution":
                    m_net_contrib += mov["amount"]
                elif mov["movement_type"] == "redemption":
                    m_net_contrib -= mov["amount"]

        monthly_evolution.append(
            MonthlyPatrimonyPoint(
                month=ym,
                total_balance=m_balance,
                net_invested=m_invested,
                monthly_net_contribution=m_net_contrib,
            )
        )

    def _round2(val: Decimal | None) -> Decimal | None:
        return val.quantize(Decimal("0.01")) if val is not None else None

    return InvestmentsOverview(
        reference_date=ref,
        indicators=MarketIndicatorsRead(
            cdi_annual=_round2(indicators.cdi_annual),
            cdi_annual_date=indicators.cdi_annual_date,
            selic_annual=_round2(indicators.selic_annual),
            selic_annual_date=indicators.selic_annual_date,
            ipca_monthly=_round2(indicators.ipca_latest_monthly),
            ipca_monthly_date=indicators.ipca_latest_date,
            poupanca_monthly=_round2(indicators.poupanca_latest_monthly),
            poupanca_monthly_date=indicators.poupanca_latest_date,
            last_synced_on=indicators.last_synced_on,
        ),
        summary=InvestmentsSummary(
            total_gross_balance=total_gross,
            total_net_balance=total_net,
            total_net_invested=total_invested,
            total_gross_yield=total_yield,
            total_return_pct=total_return_pct,
            month_contributions=month_contribs,
            month_redemptions=month_redemptions,
            month_dividends=month_dividends,
            active_assets_count=sum(1 for a in assets_read if a.is_active),
        ),
        allocation=allocation,
        monthly_evolution=monthly_evolution,
        assets=assets_read,
        recent_movements=[
            InvestmentMovementRead.model_validate(row) for row in recent_mov_rows
        ],
    )
