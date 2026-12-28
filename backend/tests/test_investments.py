"""Unit and integration tests for /finance/investments and BCB CDI yield calculation."""

from collections.abc import Iterator
from datetime import date
from decimal import Decimal

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.core.config import get_settings
from app.core.db import get_db
from app.main import create_app
from app.services import market_indicators as mi


@pytest.fixture
def db_conn() -> Iterator[psycopg.Connection]:
    """Provide an isolated PostgreSQL connection rolled back after each test."""
    settings = get_settings()
    if not settings.is_database_configured or settings.database_url is None:
        pytest.skip("DATABASE_URL não configurada para testes de integração.")

    try:
        conn = psycopg.connect(
            settings.database_url,
            row_factory=dict_row,
            connect_timeout=5,
        )
    except psycopg.Error as exc:
        pytest.skip(f"PostgreSQL indisponível para testes de integração: {exc}")

    try:
        conn.execute("BEGIN")
        yield conn
    finally:
        conn.rollback()
        conn.close()


@pytest.fixture
def client(
    db_conn: psycopg.Connection,
    monkeypatch: pytest.MonkeyPatch,
) -> TestClient:
    """FastAPI TestClient with deterministic mocked BCB series (no external network flakiness)."""
    sample_series: dict[str, list[tuple[date, Decimal]]] = {
        "cdi_daily": [
            (date(2026, 12, 1), Decimal("0.050000")),
            (date(2026, 12, 2), Decimal("0.050000")),
            (date(2026, 12, 3), Decimal("0.050000")),
            (date(2026, 12, 4), Decimal("0.050000")),
        ],
        "cdi_annual": [(date(2026, 12, 4), Decimal("13.65"))],
        "selic_daily": [
            (date(2026, 12, 2), Decimal("0.051000")),
            (date(2026, 12, 3), Decimal("0.051000")),
            (date(2026, 12, 4), Decimal("0.051000")),
        ],
        "selic_annual": [(date(2026, 12, 4), Decimal("13.75"))],
        "ipca_monthly": [(date(2026, 12, 1), Decimal("0.36"))],
        "poupanca_monthly": [
            (date(2026, 11, 4), Decimal("0.6694")),
            (date(2026, 12, 4), Decimal("0.6694")),
        ],
    }

    def fake_fetch(
        series_key: str,
        *,
        start_date: date | None = None,
        end_date: date | None = None,
        last_n: int | None = None,
    ) -> list[tuple[date, Decimal]]:
        return list(sample_series.get(series_key, []))

    monkeypatch.setattr(mi, "fetch_bcb_series", fake_fetch)

    # Isolate from any real BCB indicator rows already synced in production DB (rolled back after test)
    db_conn.execute("DELETE FROM public.financial_indicator_sync_state")
    db_conn.execute("DELETE FROM public.financial_market_indicators")

    app = create_app()
    app.dependency_overrides[get_db] = lambda: db_conn
    return TestClient(app)


def test_cdi_compounding_and_regressive_ir_unit() -> None:
    """Verify exact daily compounding at 100% CDI vs 110% CDI and tax_exempt LCI."""
    indicators = mi.MarketIndicatorsSnapshot(
        cdi_daily={
            date(2026, 12, 1): Decimal("0.050000"),
            date(2026, 12, 2): Decimal("0.050000"),
            date(2026, 12, 3): Decimal("0.050000"),
        }
    )
    movements = [
        {
            "movement_type": "contribution",
            "amount": Decimal("10000.00"),
            "occurred_on": date(2026, 12, 1),
        }
    ]

    # 2 business days after deposit (Dec 2 and Dec 3) at 110% CDI (0.055% / day)
    # 10000 * (1.00055)^2 = 10011.003025 -> 10011.00
    cdb = mi.evaluate_asset_position(
        {"indexer": "cdi", "indexer_rate": Decimal(110), "tax_exempt": False},
        movements,
        indicators,
        as_of_date=date(2026, 12, 3),
    )
    assert cdb.gross_balance == Decimal("10011.00")
    assert cdb.gross_yield == Decimal("11.00")
    assert cdb.ir_rate_pct == 22.5
    assert cdb.estimated_ir == Decimal("2.48")
    assert cdb.estimated_net_balance == Decimal("10008.52")

    # Tax-exempt LCI at 100% CDI has 0 IR
    lci = mi.evaluate_asset_position(
        {"indexer": "cdi", "indexer_rate": Decimal(100), "tax_exempt": True},
        movements,
        indicators,
        as_of_date=date(2026, 12, 3),
    )
    assert lci.gross_balance == Decimal("10010.00")
    assert lci.estimated_ir == Decimal("0.00")
    assert lci.estimated_net_balance == Decimal("10010.00")


def test_poupanca_monthly_anniversary_and_selic_rule_unit() -> None:
    """Verify Poupança credits only on monthly anniversary, is IR-exempt, and respects Selic <= 8.5% fallback."""
    indicators = mi.MarketIndicatorsSnapshot(
        poupanca_monthly={date(2026, 11, 10): Decimal("0.6694")},
        selic_annual=Decimal("13.75"),
    )
    movements = [
        {
            "movement_type": "contribution",
            "amount": Decimal("10000.00"),
            "occurred_on": date(2026, 11, 10),
        }
    ]

    # Before first monthly anniversary (Dec 9): no partial credit yet
    before = mi.evaluate_asset_position(
        {"indexer": "poupanca", "indexer_rate": None, "tax_exempt": False},
        movements,
        indicators,
        as_of_date=date(2026, 12, 9),
    )
    assert before.gross_balance == Decimal("10000.00")
    assert before.estimated_ir == Decimal("0.00")

    # On first monthly anniversary (Dec 10): credits 0.6694% (tax-exempt)
    on_anniv = mi.evaluate_asset_position(
        {"indexer": "poupanca", "indexer_rate": None, "tax_exempt": False},
        movements,
        indicators,
        as_of_date=date(2026, 12, 10),
    )
    assert on_anniv.gross_balance == Decimal("10066.94")
    assert on_anniv.estimated_ir == Decimal("0.00")
    assert on_anniv.estimated_net_balance == Decimal("10066.94")

    # Fallback rule: Selic <= 8.5% a.a. uses 70% of Selic monthly instead of 0.5%
    low_selic_indicators = mi.MarketIndicatorsSnapshot(selic_annual=Decimal("6.00"))
    low_res = mi.evaluate_asset_position(
        {"indexer": "poupanca", "indexer_rate": None, "tax_exempt": True},
        movements,
        low_selic_indicators,
        as_of_date=date(2026, 12, 10),
    )
    # 70% of 6.00% a.a. = 4.20% a.a. -> ~0.3434% a.m. -> ~10034.34
    assert Decimal("10030.00") < low_res.gross_balance < Decimal("10040.00")


def test_investments_crud_movements_cdi_sync_and_no_expense_inflation(
    client: TestClient,
) -> None:
    """Contributions/redemptions stay isolated from consumption expenses while CDI compounds automatically."""
    summary_before = client.get("/finance/summary").json()

    # Reject missing indexer_rate for CDI
    bad_cdi = client.post(
        "/finance/investments/assets",
        json={"name": "CDB Sem Taxa", "asset_class": "fixed_income", "indexer": "cdi"},
    )
    assert bad_cdi.status_code == 422

    # 1. Create Caixinha 110% CDI with initial contribution on 2026-12-01
    created = client.post(
        "/finance/investments/assets",
        params={"reference_date": "2026-12-04"},
        json={
            "name": "CDB Inter 110% Teste",
            "asset_class": "fixed_income",
            "institution": "Inter",
            "indexer": "cdi",
            "indexer_rate": "110",
            "tax_exempt": False,
            "liquidity_label": "Diária",
            "initial_amount": "10000.00",
            "initial_date": "2026-12-01",
        },
    )
    assert created.status_code == 201
    cdb = created.json()
    assert cdb["net_invested"] == "10000.00"
    # 3 business days after Dec 1 (Dec 2, 3, 4) at 0.055%/day -> 10016.51
    assert Decimal(cdb["gross_balance"]) > Decimal("10015.00")
    assert Decimal(cdb["estimated_net_balance"]) < Decimal(cdb["gross_balance"])

    # 2. Create manual FII asset + contribution + dividend + market balance update
    fii = client.post(
        "/finance/investments/assets",
        params={"reference_date": "2026-12-04"},
        json={
            "name": "MXRF11 Teste",
            "asset_class": "fiis",
            "ticker": "mxrf11",
            "indexer": "manual",
            "tax_exempt": True,
            "initial_amount": "2000.00",
            "initial_date": "2026-12-01",
        },
    ).json()
    assert fii["ticker"] == "MXRF11"

    mov_div = client.post(
        f"/finance/investments/assets/{fii['id']}/movements",
        json={
            "movement_type": "dividend",
            "amount": "22.50",
            "occurred_on": "2026-12-03",
            "notes": "Dividendo dez",
        },
    )
    assert mov_div.status_code == 201

    # Calibrate market position on FII
    fii_updated = client.patch(
        f"/finance/investments/assets/{fii['id']}",
        params={"reference_date": "2026-12-04"},
        json={"manual_balance": "2150.00", "manual_balance_on": "2026-12-04"},
    )
    assert fii_updated.status_code == 200
    assert fii_updated.json()["gross_balance"] == "2150.00"
    assert fii_updated.json()["gross_yield"] == "150.00"

    # 3. Record redemption on CDB
    mov_red = client.post(
        f"/finance/investments/assets/{cdb['id']}/movements",
        json={
            "movement_type": "redemption",
            "amount": "1000.00",
            "occurred_on": "2026-12-04",
        },
    )
    assert mov_red.status_code == 201

    # 4. Verify consolidated overview returns BCB indicators, allocation, and 6-month evolution
    overview_res = client.get(
        "/finance/investments",
        params={"months": 6, "reference_date": "2026-12-04"},
    )
    assert overview_res.status_code == 200
    ov = overview_res.json()
    assert ov["indicators"]["cdi_annual"] == "13.65"
    assert ov["indicators"]["selic_annual"] == "13.75"
    assert ov["indicators"]["ipca_monthly"] == "0.36"
    assert ov["indicators"]["poupanca_monthly"] == "0.67"
    assert len(ov["monthly_evolution"]) == 6
    assert any(a["asset_class"] == "fixed_income" for a in ov["allocation"])
    assert any(a["asset_class"] == "fiis" for a in ov["allocation"])

    # 5. CRITICAL: Initial balance (sync_to_ledger=False) & reinvested dividend do not alter
    # consumption totals, while the 1000.00 redemption (sync_to_ledger=True by default)
    # returns +1000.00 to balance without inflating total_income or total_expense.
    summary_after = client.get("/finance/summary").json()
    assert summary_after["total_income"] == summary_before["total_income"]
    assert summary_after["total_expense"] == summary_before["total_expense"]
    assert Decimal(summary_after["investment_redemptions"]) == (
        Decimal(summary_before["investment_redemptions"]) + Decimal("1000.00")
    )
    assert Decimal(summary_after["balance"]) == (
        Decimal(summary_before["balance"]) + Decimal("1000.00")
    )

    # 6. Mirrored contribution & redemption adjust balance without inflating consumption
    mov_aporte = client.post(
        f"/finance/investments/assets/{cdb['id']}/movements",
        json={
            "movement_type": "contribution",
            "amount": "500.00",
            "occurred_on": "2026-12-03",
            "notes": "Aporte mensal",
            "sync_to_ledger": True,
        },
    )
    assert mov_aporte.status_code == 201
    mov_aporte_id = mov_aporte.json()["id"]

    summary_after_aporte = client.get("/finance/summary").json()
    assert summary_after_aporte["total_expense"] == summary_before["total_expense"]
    assert summary_after_aporte["total_income"] == summary_before["total_income"]
    assert Decimal(summary_after_aporte["investment_contributions"]) == (
        Decimal(summary_after["investment_contributions"]) + Decimal("500.00")
    )
    assert Decimal(summary_after_aporte["balance"]) == (
        Decimal(summary_after["balance"]) - Decimal("500.00")
    )

    mov_resgate = client.post(
        f"/finance/investments/assets/{cdb['id']}/movements",
        json={
            "movement_type": "redemption",
            "amount": "200.00",
            "occurred_on": "2026-12-04",
            "notes": "Resgate parcial",
            "sync_to_ledger": True,
        },
    )
    assert mov_resgate.status_code == 201

    summary_after_resgate = client.get("/finance/summary").json()
    assert summary_after_resgate["total_income"] == summary_before["total_income"]
    assert Decimal(summary_after_resgate["investment_redemptions"]) == (
        Decimal(summary_after["investment_redemptions"]) + Decimal("200.00")
    )
    assert Decimal(summary_after_resgate["balance"]) == (
        Decimal(summary_after["balance"]) - Decimal("300.00")
    )

    # Deleting the mirrored transaction in Extrato also removes the linked investment movement
    txs = client.get("/finance/transactions", params={"limit": 30}).json()
    mirrored = next(tx for tx in txs if tx.get("investment_movement_id") == mov_aporte_id)
    assert mirrored["source"] == "investment"
    assert client.delete(f"/finance/transactions/{mirrored['id']}").status_code == 204
    movs_after = client.get(
        "/finance/investments/movements", params={"asset_id": cdb["id"]}
    ).json()
    assert all(m["id"] != mov_aporte_id for m in movs_after)

    # 7. Delete remaining movement and assets cleanly
    assert (
        client.delete(f"/finance/investments/movements/{mov_div.json()['id']}").status_code
        == 204
    )
    assert (
        client.delete(f"/finance/investments/assets/{cdb['id']}").status_code == 204
    )
    assert (
        client.delete(f"/finance/investments/assets/{fii['id']}").status_code == 204
    )
