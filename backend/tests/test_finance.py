"""Integration tests for the /finance endpoints against PostgreSQL."""

from collections.abc import Iterator
from decimal import Decimal
from uuid import uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.core.config import get_settings
from app.core.db import get_db
from app.main import create_app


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
            connect_timeout=3,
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
def client(db_conn: psycopg.Connection) -> TestClient:
    """Provide a FastAPI TestClient wired to the rollback-isolated DB connection."""
    app = create_app()
    app.dependency_overrides[get_db] = lambda: db_conn
    return TestClient(app)


def test_category_crud_and_uniqueness(client: TestClient) -> None:
    """Create, list, update, enforce uniqueness, and delete categories."""
    suffix = uuid4().hex[:8]
    base_name = f"Alimentação Teste {suffix}"
    updated_name = f"Mercado Teste {suffix}"

    res = client.post(
        "/finance/categories",
        json={"name": f"  {base_name} ", "kind": "expense", "color": "#2e7d32"},
    )
    assert res.status_code == 201
    created = res.json()
    assert created["name"] == base_name
    assert created["kind"] == "expense"
    assert created["color"] == "#2E7D32"
    cat_id = created["id"]

    # Case-insensitive duplicate in the same kind must fail with 409
    dup = client.post(
        "/finance/categories",
        json={"name": base_name.lower(), "kind": "expense"},
    )
    assert dup.status_code == 409

    # Same name in a different kind is allowed
    income_cat = client.post(
        "/finance/categories",
        json={"name": base_name, "kind": "income"},
    )
    assert income_cat.status_code == 201
    income_cat_id = income_cat.json()["id"]

    # Filter by kind
    listed = client.get("/finance/categories", params={"kind": "expense"})
    assert listed.status_code == 200
    listed_ids = {item["id"] for item in listed.json()}
    assert cat_id in listed_ids
    assert income_cat_id not in listed_ids

    # Partial update clearing color
    updated = client.patch(
        f"/finance/categories/{cat_id}",
        json={"name": updated_name, "color": None},
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == updated_name
    assert updated.json()["color"] is None

    # Delete and verify 404 afterwards
    deleted = client.delete(f"/finance/categories/{cat_id}")
    assert deleted.status_code == 204
    assert client.get(f"/finance/categories/{cat_id}").status_code == 404
    assert client.delete(f"/finance/categories/{cat_id}").status_code == 404


def test_transaction_crud_filters_and_business_rules(client: TestClient) -> None:
    """Verify transaction CRUD, category compatibility, filtering, and null clearing."""
    suffix = uuid4().hex[:8]
    expense_name = f"Transporte Teste {suffix}"
    income_name = f"Salário Teste {suffix}"

    expense_cat = client.post(
        "/finance/categories",
        json={"name": expense_name, "kind": "expense"},
    ).json()
    income_cat = client.post(
        "/finance/categories",
        json={"name": income_name, "kind": "income"},
    ).json()

    # Incompatible category kind -> 422
    bad_kind = client.post(
        "/finance/transactions",
        json={
            "category_id": income_cat["id"],
            "kind": "expense",
            "amount": "50.00",
            "description": "Uber",
            "occurred_on": "2026-12-03",
        },
    )
    assert bad_kind.status_code == 422

    # Nonexistent category -> 404
    missing_cat = client.post(
        "/finance/transactions",
        json={
            "category_id": str(uuid4()),
            "kind": "expense",
            "amount": "50.00",
            "description": "Uber",
            "occurred_on": "2026-12-03",
        },
    )
    assert missing_cat.status_code == 404

    # Invalid amount -> 422
    bad_amount = client.post(
        "/finance/transactions",
        json={
            "kind": "expense",
            "amount": "0",
            "description": "Zero",
            "occurred_on": "2026-12-03",
        },
    )
    assert bad_amount.status_code == 422

    # Valid creation
    created = client.post(
        "/finance/transactions",
        json={
            "category_id": expense_cat["id"],
            "kind": "expense",
            "amount": "42.90",
            "description": "Corrida Uber",
            "notes": "Volta do escritório",
            "occurred_on": "2026-12-03",
        },
    )
    assert created.status_code == 201
    tx = created.json()
    tx_id = tx["id"]
    assert tx["category_name"] == expense_name
    assert tx["amount"] == "42.90"
    assert tx["currency"] == "BRL"
    assert tx["source"] == "manual"

    # Cannot change category kind while linked transactions exist
    conflict_cat = client.patch(
        f"/finance/categories/{expense_cat['id']}",
        json={"kind": "income"},
    )
    assert conflict_cat.status_code == 409

    # Create second transaction on another date
    income_tx = client.post(
        "/finance/transactions",
        json={
            "category_id": income_cat["id"],
            "kind": "income",
            "amount": "5000.00",
            "description": "Salário mensal",
            "occurred_on": "2026-12-01",
        },
    ).json()

    # Filter by kind and date window
    filtered = client.get(
        "/finance/transactions",
        params={
            "kind": "expense",
            "start_date": "2026-12-02",
            "end_date": "2026-12-03",
        },
    )
    assert filtered.status_code == 200
    filtered_ids = {item["id"] for item in filtered.json()}
    assert tx_id in filtered_ids
    assert income_tx["id"] not in filtered_ids

    # Invalid date range -> 422
    invalid_range = client.get(
        "/finance/transactions",
        params={"start_date": "2026-12-10", "end_date": "2026-12-01"},
    )
    assert invalid_range.status_code == 422

    # Patch clearing notes and unlinking category
    patched = client.patch(
        f"/finance/transactions/{tx_id}",
        json={"amount": "45.00", "notes": None, "category_id": None},
    )
    assert patched.status_code == 200
    assert patched.json()["amount"] == "45.00"
    assert patched.json()["notes"] is None
    assert patched.json()["category_id"] is None
    assert patched.json()["category_name"] is None

    # Delete transaction
    assert client.delete(f"/finance/transactions/{tx_id}").status_code == 204
    assert client.get(f"/finance/transactions/{tx_id}").status_code == 404


def test_financial_summary(client: TestClient) -> None:
    """Verify period aggregation for income, expense, balance, and count."""
    overall_before = client.get("/finance/summary").json()
    december_before = client.get(
        "/finance/summary",
        params={"start_date": "2026-12-01", "end_date": "2026-12-31"},
    ).json()

    client.post(
        "/finance/transactions",
        json={
            "kind": "income",
            "amount": "3500.00",
            "description": "Salário",
            "occurred_on": "2026-12-01",
        },
    )
    client.post(
        "/finance/transactions",
        json={
            "kind": "expense",
            "amount": "250.75",
            "description": "Supermercado",
            "occurred_on": "2026-12-02",
        },
    )
    client.post(
        "/finance/transactions",
        json={
            "kind": "expense",
            "amount": "100.25",
            "description": "Farmácia",
            "occurred_on": "2026-11-25",
        },
    )

    overall = client.get("/finance/summary")
    assert overall.status_code == 200
    overall_data = overall.json()
    assert Decimal(overall_data["total_income"]) - Decimal(
        overall_before["total_income"]
    ) == Decimal("3500.00")
    assert Decimal(overall_data["total_expense"]) - Decimal(
        overall_before["total_expense"]
    ) == Decimal("351.00")
    assert Decimal(overall_data["balance"]) - Decimal(
        overall_before["balance"]
    ) == Decimal("3149.00")
    assert overall_data["transaction_count"] - overall_before["transaction_count"] == 3

    december = client.get(
        "/finance/summary",
        params={"start_date": "2026-12-01", "end_date": "2026-12-31"},
    )
    assert december.status_code == 200
    december_data = december.json()
    assert Decimal(december_data["total_income"]) - Decimal(
        december_before["total_income"]
    ) == Decimal("3500.00")
    assert Decimal(december_data["total_expense"]) - Decimal(
        december_before["total_expense"]
    ) == Decimal("250.75")
    assert Decimal(december_data["balance"]) - Decimal(
        december_before["balance"]
    ) == Decimal("3249.25")
    assert december_data["transaction_count"] - december_before["transaction_count"] == 2


def test_finance_analytics_breakdown_and_monthly_trend(client: TestClient) -> None:
    """Return category breakdown and continuous monthly trend for charts."""
    before = client.get(
        "/finance/analytics",
        params={"months": 3, "reference_date": "2026-12-15"},
    ).json()
    before_by_month = {p["month"]: p for p in before["monthly_trend"]}

    cat_food = client.post(
        "/finance/categories",
        json={"name": "Alimentação Analytics", "kind": "expense", "color": "#F59E0B"},
    ).json()
    cat_home = client.post(
        "/finance/categories",
        json={"name": "Moradia Analytics", "kind": "expense", "color": "#38BDF8"},
    ).json()

    client.post(
        "/finance/transactions",
        json={
            "kind": "income",
            "amount": "5000.00",
            "description": "Salário Dez",
            "occurred_on": "2026-12-05",
        },
    )
    client.post(
        "/finance/transactions",
        json={
            "kind": "expense",
            "category_id": cat_food["id"],
            "amount": "600.00",
            "description": "Mercado Dez",
            "occurred_on": "2026-12-10",
        },
    )
    client.post(
        "/finance/transactions",
        json={
            "kind": "expense",
            "category_id": cat_home["id"],
            "amount": "1400.00",
            "description": "Aluguel Nov",
            "occurred_on": "2026-11-05",
        },
    )

    res = client.get(
        "/finance/analytics",
        params={"months": 3, "reference_date": "2026-12-15"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["months"] == 3
    assert data["start_date"] == "2026-10-01"
    assert data["end_date"] == "2026-12-31"
    assert [point["month"] for point in data["monthly_trend"]] == [
        "2026-10",
        "2026-11",
        "2026-12",
    ]

    # Check November & December deltas (safe when DB already holds real rows)
    by_month = {p["month"]: p for p in data["monthly_trend"]}
    assert Decimal(by_month["2026-11"]["total_expense"]) - Decimal(
        before_by_month["2026-11"]["total_expense"]
    ) == Decimal("1400.00")
    assert Decimal(by_month["2026-12"]["total_income"]) - Decimal(
        before_by_month["2026-12"]["total_income"]
    ) == Decimal("5000.00")
    assert Decimal(by_month["2026-12"]["total_expense"]) - Decimal(
        before_by_month["2026-12"]["total_expense"]
    ) == Decimal("600.00")

    # Check category breakdown includes both expense categories ordered by total
    cat_names = [c["category_name"] for c in data["expenses_by_category"]]
    assert "Moradia Analytics" in cat_names
    assert "Alimentação Analytics" in cat_names


def test_wishlist_crud_price_tracker_history_and_purchase_conversion(
    client: TestClient,
) -> None:
    """Verify wishlist items, importance ordering, price snapshots, and purchase -> expense."""
    cat_home = client.post(
        "/finance/categories",
        json={"name": "Casa Wishlist", "kind": "expense", "color": "#EE9B1B"},
    ).json()

    created = client.post(
        "/finance/wishlist",
        json={
            "name": "Cadeira Ergonômica",
            "category_id": cat_home["id"],
            "current_price": "1499.90",
            "target_price": "1250.00",
            "url": "https://www.amazon.com.br/dp/B0EXAMPLE",
            "importance": "essential",
            "price_track_enabled": True,
            "notes": "Tela mesh com apoio lombar",
        },
    )
    assert created.status_code == 201
    item = created.json()
    item_id = item["id"]
    assert item["store_name"] == "amazon.com.br"
    assert item["lowest_observed_price"] == "1499.90"
    assert item["price_snapshots_count"] == 1
    assert item["price_track_enabled"] is True

    # Simulate Price Tracker recording a price drop that hits target_price
    snap = client.post(
        f"/finance/wishlist/{item_id}/price-snapshots",
        json={"observed_price": "1199.00", "source": "tracker"},
    )
    assert snap.status_code == 200
    updated_item = snap.json()
    assert updated_item["current_price"] == "1199.00"
    assert updated_item["lowest_observed_price"] == "1199.00"
    assert updated_item["price_snapshots_count"] == 2

    history = client.get(f"/finance/wishlist/{item_id}/price-history")
    assert history.status_code == 200
    assert len(history.json()) == 2
    assert history.json()[0]["observed_price"] == "1199.00"
    assert history.json()[0]["source"] == "tracker"

    summary = client.get("/finance/wishlist/summary")
    assert summary.status_code == 200
    sum_data = summary.json()
    assert sum_data["planned_count"] >= 1
    assert sum_data["target_reached_count"] >= 1
    assert sum_data["tracked_count"] >= 1

    # Convert to real purchase (expense transaction)
    purchased = client.post(
        f"/finance/wishlist/{item_id}/purchase",
        json={"paid_amount": "1180.00", "occurred_on": "2026-12-21"},
    )
    assert purchased.status_code == 200
    p_data = purchased.json()
    assert p_data["status"] == "purchased"
    assert p_data["purchased_transaction_id"] is not None
    assert p_data["lowest_observed_price"] == "1180.00"

    # Double purchase is blocked
    dup = client.post(f"/finance/wishlist/{item_id}/purchase", json={})
    assert dup.status_code == 422

    # Verify the generated expense transaction exists with matching category & amount
    tx = client.get(f"/finance/transactions/{p_data['purchased_transaction_id']}")
    assert tx.status_code == 200
    assert tx.json()["kind"] == "expense"
    assert tx.json()["amount"] == "1180.00"
    assert tx.json()["category_id"] == cat_home["id"]

    # Delete wishlist item
    assert client.delete(f"/finance/wishlist/{item_id}").status_code == 204
    assert client.get(f"/finance/wishlist/{item_id}").status_code == 404


def test_financial_cards_crud_uniqueness_and_no_sensitive_fields(
    client: TestClient,
) -> None:
    """Create, list, update, validate uniqueness, reject sensitive extras, and delete cards."""
    created = client.post(
        "/finance/cards",
        json={
            "name": "  Nubank Teste ",
            "color": "#820ad1",
            "closing_day": 3,
            "due_day": 10,
            "credit_limit": "5000.00",
        },
    )
    assert created.status_code == 201
    card = created.json()
    card_id = card["id"]
    assert card["name"] == "Nubank Teste"
    assert card["color"] == "#820AD1"
    assert card["closing_day"] == 3
    assert card["due_day"] == 10
    assert card["credit_limit"] == "5000.00"
    assert card["is_active"] is True

    # Case-insensitive duplicate rejected with 409
    dup = client.post(
        "/finance/cards",
        json={"name": "nubank teste", "closing_day": 5, "due_day": 12},
    )
    assert dup.status_code == 409

    # Sensitive extra fields are strictly rejected
    sensitive = client.post(
        "/finance/cards",
        json={
            "name": "Cartão Inseguro",
            "closing_day": 1,
            "due_day": 10,
            "card_number": "4111111111111111",
        },
    )
    assert sensitive.status_code == 422

    # Invalid closing day rejected
    bad_day = client.post(
        "/finance/cards",
        json={"name": "Inter Teste", "closing_day": 32, "due_day": 10},
    )
    assert bad_day.status_code == 422

    # Partial update clearing credit_limit and deactivating
    updated = client.patch(
        f"/finance/cards/{card_id}",
        json={"credit_limit": None, "is_active": False, "due_day": 15},
    )
    assert updated.status_code == 200
    assert updated.json()["credit_limit"] is None
    assert updated.json()["is_active"] is False
    assert updated.json()["due_day"] == 15

    # Active-only filter excludes deactivated card
    active_list = client.get("/finance/cards", params={"active_only": True})
    assert active_list.status_code == 200
    assert card_id not in [item["id"] for item in active_list.json()]

    # Delete and verify 404
    assert client.delete(f"/finance/cards/{card_id}").status_code == 204
    assert client.get(f"/finance/cards/{card_id}").status_code == 404


def test_transaction_payment_methods_filters_and_analytics(
    client: TestClient,
) -> None:
    """Link cards to credit/debit transactions, filter them, and aggregate analytics."""
    nubank = client.post(
        "/finance/cards",
        json={
            "name": "Nubank Analytics",
            "color": "#820AD1",
            "closing_day": 4,
            "due_day": 11,
        },
    ).json()
    inter = client.post(
        "/finance/cards",
        json={
            "name": "Inter Analytics",
            "color": "#FF7A00",
            "closing_day": 10,
            "due_day": 17,
        },
    ).json()

    # Reject card_id on cash (bank accounts are allowed on pix/debit/credit/transfer/boleto)
    bad_cash = client.post(
        "/finance/transactions",
        json={
            "kind": "expense",
            "amount": "20.00",
            "description": "Café",
            "occurred_on": "2026-12-20",
            "payment_method": "cash",
            "card_id": nubank["id"],
        },
    )
    assert bad_cash.status_code == 422

    # Reject nonexistent card_id
    missing_card = client.post(
        "/finance/transactions",
        json={
            "kind": "expense",
            "amount": "20.00",
            "description": "Café",
            "occurred_on": "2026-12-20",
            "payment_method": "credit_card",
            "card_id": str(uuid4()),
        },
    )
    assert missing_card.status_code == 404

    tx_nu_credit = client.post(
        "/finance/transactions",
        json={
            "kind": "expense",
            "amount": "300.00",
            "description": "Supermercado Crédito",
            "occurred_on": "2026-12-18",
            "payment_method": "credit_card",
            "card_id": nubank["id"],
        },
    ).json()
    assert tx_nu_credit["payment_method"] == "credit_card"
    assert tx_nu_credit["card_id"] == nubank["id"]
    assert tx_nu_credit["card_name"] == "Nubank Analytics"
    assert tx_nu_credit["card_color"] == "#820AD1"

    tx_inter_credit = client.post(
        "/finance/transactions",
        json={
            "kind": "expense",
            "amount": "150.00",
            "description": "Farmácia Inter",
            "occurred_on": "2026-12-19",
            "payment_method": "credit_card",
            "card_id": inter["id"],
        },
    ).json()

    tx_debit = client.post(
        "/finance/transactions",
        json={
            "kind": "expense",
            "amount": "80.00",
            "description": "Padaria Débito",
            "occurred_on": "2026-12-20",
            "payment_method": "debit",
            "card_id": nubank["id"],
        },
    ).json()

    tx_pix = client.post(
        "/finance/transactions",
        json={
            "kind": "expense",
            "amount": "120.00",
            "description": "Corte de cabelo Pix",
            "occurred_on": "2026-12-21",
        },
    ).json()
    assert tx_pix["payment_method"] == "pix"
    assert tx_pix["card_id"] is None

    # Filter by payment_method and card_id
    by_credit = client.get(
        "/finance/transactions",
        params={"payment_method": "credit_card"},
    ).json()
    credit_ids = {item["id"] for item in by_credit}
    assert tx_nu_credit["id"] in credit_ids
    assert tx_inter_credit["id"] in credit_ids
    assert tx_debit["id"] not in credit_ids

    by_nubank = client.get(
        "/finance/transactions",
        params={"card_id": nubank["id"]},
    ).json()
    nubank_ids = {item["id"] for item in by_nubank}
    assert tx_nu_credit["id"] in nubank_ids
    assert tx_debit["id"] in nubank_ids
    assert tx_inter_credit["id"] not in nubank_ids

    # Check analytics payment method breakdown
    analytics = client.get(
        "/finance/analytics",
        params={"months": 1, "reference_date": "2026-12-22"},
    ).json()
    pm_items = analytics["expenses_by_payment_method"]
    nu_credit_item = next(
        item
        for item in pm_items
        if item["payment_method"] == "credit_card" and item["card_id"] == nubank["id"]
    )
    assert nu_credit_item["card_name"] == "Nubank Analytics"
    assert nu_credit_item["total"] == "300.00"

    # Switching from credit_card to cash auto-clears card_id
    switched = client.patch(
        f"/finance/transactions/{tx_inter_credit['id']}",
        json={"payment_method": "cash"},
    )
    assert switched.status_code == 200
    assert switched.json()["payment_method"] == "cash"
    assert switched.json()["card_id"] is None
    assert switched.json()["card_name"] is None

    # Deleting a card preserves transaction history with card_id = None
    assert client.delete(f"/finance/cards/{nubank['id']}").status_code == 204
    after_del = client.get(f"/finance/transactions/{tx_nu_credit['id']}").json()
    assert after_del["payment_method"] == "credit_card"
    assert after_del["card_id"] is None
    assert after_del["card_name"] is None


def test_card_invoice_competence_short_month_and_recomputation(
    client: TestClient,
) -> None:
    """Compute invoice_month by closing_day, clamp short months, and update on edits."""
    card = client.post(
        "/finance/cards",
        json={
            "name": "Nubank Fatura Teste",
            "color": "#820AD1",
            "closing_day": 31,
            "due_day": 7,
            "credit_limit": "2000.00",
        },
    ).json()

    # Feb 2026 has 28 days: closing_day=31 clamps to Feb 28
    before_close = client.post(
        "/finance/transactions",
        json={
            "kind": "expense",
            "amount": "120.00",
            "description": "Compra dia 27/02",
            "occurred_on": "2026-02-27",
            "payment_method": "credit_card",
            "card_id": card["id"],
        },
    )
    assert before_close.status_code == 201
    assert before_close.json()["invoice_month"] == "2026-02"

    on_close = client.post(
        "/finance/transactions",
        json={
            "kind": "expense",
            "amount": "80.00",
            "description": "Compra dia 28/02",
            "occurred_on": "2026-02-28",
            "payment_method": "credit_card",
            "card_id": card["id"],
        },
    )
    assert on_close.status_code == 201
    assert on_close.json()["invoice_month"] == "2026-03"

    # Moving purchase date recomputes invoice_month
    moved = client.patch(
        f"/finance/transactions/{on_close.json()['id']}",
        json={"occurred_on": "2026-02-20"},
    )
    assert moved.status_code == 200
    assert moved.json()["invoice_month"] == "2026-02"

    # Switching from credit_card to pix clears invoice_month while keeping bank account
    switched = client.patch(
        f"/finance/transactions/{on_close.json()['id']}",
        json={"payment_method": "pix"},
    )
    assert switched.status_code == 200
    assert switched.json()["invoice_month"] is None


def test_installments_and_card_invoice_lifecycle_no_duplication(
    client: TestClient,
) -> None:
    """Create 3x installments, inspect statuses/limits, pay & reopen without duplicating expenses."""
    card = client.post(
        "/finance/cards",
        json={
            "name": "Inter Fatura Teste",
            "color": "#FF7A00",
            "closing_day": 10,
            "due_day": 17,
            "credit_limit": "500.00",
        },
    ).json()

    # Installments on Pix are now supported (creates scheduled/posted monthly entries)
    pix_inst = client.post(
        "/finance/transactions",
        params={"reference_date": "2026-12-05"},
        json={
            "kind": "income",
            "amount": "2000.00",
            "description": "Venda equipamento (restante)",
            "occurred_on": "2027-01-05",
            "payment_method": "pix",
            "installments": 2,
        },
    )
    assert pix_inst.status_code == 201
    first_pix = pix_inst.json()
    assert first_pix["status"] == "scheduled"
    assert first_pix["amount"] == "1000.00"
    assert first_pix["installment_number"] == 1
    assert first_pix["installment_total"] == 2

    # Scheduled future income does NOT inflate realized total_income, but shows in scheduled_income
    jan_sum_before = client.get(
        "/finance/summary",
        params={"start_date": "2027-01-01", "end_date": "2027-01-31"},
    ).json()
    assert Decimal(jan_sum_before["scheduled_income"]) >= Decimal("1000.00")

    # Confirm receipt of the first installment -> promotes to 'posted'
    confirmed = client.post(
        f"/finance/transactions/{first_pix['id']}/confirm",
        params={"reference_date": "2027-01-04"},
        json={},
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["status"] == "posted"
    assert confirmed.json()["occurred_on"] == "2027-01-04"

    # Clean up the 2 pix installments before running the card assertions below
    for tx in client.get(
        "/finance/transactions",
        params={"start_date": "2027-01-01", "end_date": "2027-02-28"},
    ).json():
        if tx["installment_group_id"] == first_pix["installment_group_id"]:
            client.delete(f"/finance/transactions/{tx['id']}")

    # Record baseline summary before creating 3x purchase
    summary_before = client.get("/finance/summary").json()

    # R$ 100,00 in 3x on 2026-12-05 (before closing_day=10) -> 2026-12, 2027-01, 2027-02
    created = client.post(
        "/finance/transactions",
        json={
            "kind": "expense",
            "amount": "100.00",
            "description": "Livro Técnico",
            "occurred_on": "2026-12-05",
            "payment_method": "credit_card",
            "card_id": card["id"],
            "installments": 3,
        },
    )
    assert created.status_code == 201
    first = created.json()
    assert first["invoice_month"] == "2026-12"
    assert first["installment_number"] == 1
    assert first["installment_total"] == 3
    assert first["amount"] == "33.34"
    assert first["installment_group_id"] is not None

    group_txs = [
        tx
        for tx in client.get(
            "/finance/transactions", params={"card_id": card["id"]}
        ).json()
        if tx["installment_group_id"] == first["installment_group_id"]
    ]
    assert len(group_txs) == 3
    assert sorted(tx["invoice_month"] for tx in group_txs) == [
        "2026-12",
        "2027-01",
        "2027-02",
    ]
    assert sum(Decimal(tx["amount"]) for tx in group_txs) == Decimal("100.00")

    # Open status when ref_date < closing_date (2026-12-10)
    open_view = client.get(
        "/finance/invoices",
        params={"month": "2026-12", "reference_date": "2026-12-08"},
    ).json()
    open_inv = next(i for i in open_view["invoices"] if i["card"]["id"] == card["id"])
    assert open_inv["status"] == "open"
    assert open_inv["closing_date"] == "2026-12-10"
    assert open_inv["due_date"] == "2026-12-17"
    assert open_inv["total_amount"] == "33.34"
    assert open_inv["committed_amount"] == "100.00"
    assert open_inv["limit_usage_percent"] == 20.0

    # Closed status when closing_date <= ref_date <= due_date
    closed_view = client.get(
        "/finance/invoices",
        params={"month": "2026-12", "reference_date": "2026-12-12"},
    ).json()
    closed_inv = next(
        i for i in closed_view["invoices"] if i["card"]["id"] == card["id"]
    )
    assert closed_inv["status"] == "closed"

    # Overdue status when ref_date > due_date and unpaid
    overdue_view = client.get(
        "/finance/invoices",
        params={"month": "2026-12", "reference_date": "2026-12-20"},
    ).json()
    overdue_inv = next(
        i for i in overdue_view["invoices"] if i["card"]["id"] == card["id"]
    )
    assert overdue_inv["status"] == "overdue"

    # Reject sensitive extra fields when paying an invoice
    bad_pay = client.post(
        f"/finance/cards/{card['id']}/invoices/2026-12/pay",
        json={"cvv": "123"},
    )
    assert bad_pay.status_code == 422

    # Mark 2026-12 invoice as paid
    summary_after_purchase = client.get("/finance/summary").json()
    paid = client.post(
        f"/finance/cards/{card['id']}/invoices/2026-12/pay",
        params={"reference_date": "2026-12-20"},
        json={"notes": "Pago via app"},
    )
    assert paid.status_code == 200
    paid_data = paid.json()
    assert paid_data["status"] == "paid"
    assert paid_data["payment"]["paid_amount"] == "33.34"
    assert paid_data["committed_amount"] == "66.66"
    assert paid_data["limit_usage_percent"] == 13.3

    # Paying an invoice MUST NOT create a duplicate transaction or change expense summary
    summary_after_pay = client.get("/finance/summary").json()
    assert summary_after_pay["total_expense"] == summary_after_purchase["total_expense"]
    assert summary_after_pay["total_income"] == summary_after_purchase["total_income"]
    assert summary_after_pay["transaction_count"] == summary_after_purchase["transaction_count"]
    assert Decimal(summary_after_purchase["total_expense"]) - Decimal(
        summary_before["total_expense"]
    ) == Decimal("100.00")
    assert (
        summary_after_purchase["transaction_count"]
        - summary_before["transaction_count"]
        == 3
    )

    # Filter transactions by invoice_month
    dec_txs = client.get(
        "/finance/transactions",
        params={"card_id": card["id"], "invoice_month": "2026-12"},
    ).json()
    assert len(dec_txs) == 1
    assert dec_txs[0]["id"] == first["id"]

    # Reopen invoice restores overdue status and committed limit
    assert (
        client.delete(f"/finance/cards/{card['id']}/invoices/2026-12/pay").status_code
        == 204
    )
    reopened_view = client.get(
        "/finance/invoices",
        params={"month": "2026-12", "reference_date": "2026-12-20"},
    ).json()
    reopened_inv = next(
        i for i in reopened_view["invoices"] if i["card"]["id"] == card["id"]
    )
    assert reopened_inv["status"] == "overdue"
    assert reopened_inv["committed_amount"] == "100.00"
    assert reopened_inv["payment"] is None

    # Deleting a non-existent payment returns 404
    assert (
        client.delete(f"/finance/cards/{card['id']}/invoices/2026-12/pay").status_code
        == 404
    )


def test_recurring_fixed_subscription_auto_post_invoice_and_pause_exclusion(
    client: TestClient,
) -> None:
    """Auto-materialize fixed subscription onto card invoice and exclude paused from sums."""
    nubank = client.post(
        "/finance/cards",
        json={
            "name": "Nubank Assinaturas Teste",
            "color": "#820AD1",
            "closing_day": 20,
            "due_day": 27,
            "credit_limit": "1000.00",
        },
    ).json()

    # Reject sensitive extra fields
    bad_rec = client.post(
        "/finance/recurring",
        json={
            "name": "Spotify",
            "mode": "fixed",
            "expected_amount": "21.90",
            "billing_day": 10,
            "card_number": "4111111111111111",
        },
    )
    assert bad_rec.status_code == 422

    # Fixed mode requires expected_amount
    missing_amt = client.post(
        "/finance/recurring",
        json={"name": "Netflix Sem Valor", "mode": "fixed", "billing_day": 10},
    )
    assert missing_amt.status_code == 422

    summary_before = client.get(
        "/finance/summary",
        params={
            "start_date": "2026-12-01",
            "end_date": "2026-12-31",
            "reference_date": "2026-12-05",
        },
    ).json()

    # Create fixed subscription starting 2026-12 with billing_day=10, while ref is 2026-12-05 (not yet due)
    created = client.post(
        "/finance/recurring",
        params={"reference_date": "2026-12-05"},
        json={
            "name": "Spotify Duo Teste",
            "mode": "fixed",
            "expected_amount": "27.90",
            "payment_method": "credit_card",
            "card_id": nubank["id"],
            "billing_day": 10,
            "start_month": "2026-12",
        },
    )
    assert created.status_code == 201
    entry = created.json()

    # On Dec 5 (before billing_day=10), it is 'scheduled', not posted yet
    early_view = client.get(
        "/finance/recurring",
        params={"month": "2026-12", "reference_date": "2026-12-05"},
    ).json()
    early_item = next(
        i for i in early_view["items"] if i["entry"]["id"] == entry["id"]
    )
    assert early_item["month_status"] == "scheduled"
    assert early_item["transaction"] is None

    # On Dec 12 (>= billing_day=10), GET /finance/invoices auto-materializes it onto Nubank 2026-12 invoice!
    inv_view = client.get(
        "/finance/invoices",
        params={"month": "2026-12", "reference_date": "2026-12-12"},
    ).json()
    nu_inv = next(i for i in inv_view["invoices"] if i["card"]["id"] == nubank["id"])
    assert nu_inv["total_amount"] == "27.90"
    assert nu_inv["committed_amount"] == "27.90"
    assert len(nu_inv["items"]) == 1
    tx = nu_inv["items"][0]
    assert tx["recurring_entry_id"] == entry["id"]
    assert tx["status"] == "posted"
    assert tx["source"] == "recurring"

    summary_posted = client.get(
        "/finance/summary",
        params={
            "start_date": "2026-12-01",
            "end_date": "2026-12-31",
            "reference_date": "2026-12-12",
        },
    ).json()
    assert Decimal(summary_posted["total_expense"]) - Decimal(
        summary_before["total_expense"]
    ) == Decimal("27.90")

    # Option (a): Pause via Google-Calendar-style recurring action
    paused_res = client.post(
        f"/finance/transactions/{tx['id']}/recurring-action",
        json={"action": "pause"},
    )
    assert paused_res.status_code == 200
    assert paused_res.json()["recurring_entry_status"] == "paused"
    assert paused_res.json()["transaction"]["status"] == "paused"

    # Transaction remains visible in list AND invoice items, but EXCLUDED from summary & invoice total!
    tx_list = client.get(
        "/finance/transactions",
        params={"card_id": nubank["id"], "reference_date": "2026-12-12"},
    ).json()
    paused_tx = next(t for t in tx_list if t["id"] == tx["id"])
    assert paused_tx["status"] == "paused"

    inv_after_pause = client.get(
        "/finance/invoices",
        params={"month": "2026-12", "reference_date": "2026-12-12"},
    ).json()
    nu_inv_paused = next(
        i for i in inv_after_pause["invoices"] if i["card"]["id"] == nubank["id"]
    )
    assert nu_inv_paused["total_amount"] == "0.00"
    assert nu_inv_paused["committed_amount"] == "0.00"
    assert nu_inv_paused["transaction_count"] == 0
    assert len(nu_inv_paused["items"]) == 1
    assert nu_inv_paused["items"][0]["status"] == "paused"

    summary_after_pause = client.get(
        "/finance/summary",
        params={
            "start_date": "2026-12-01",
            "end_date": "2026-12-31",
            "reference_date": "2026-12-12",
        },
    ).json()
    assert Decimal(summary_after_pause["total_expense"]) == Decimal(
        summary_before["total_expense"]
    )

    # Next month (2027-01) does NOT auto-generate while subscription is paused
    jan_view = client.get(
        "/finance/recurring",
        params={"month": "2027-01", "reference_date": "2027-01-15"},
    ).json()
    jan_item = next(i for i in jan_view["items"] if i["entry"]["id"] == entry["id"])
    assert jan_item["month_status"] == "paused"
    assert jan_item["transaction"] is None


def test_recurring_variable_bills_single_delete_and_cancel_future(
    client: TestClient,
) -> None:
    """Verify variable household bill reminder/registration, single-month delete, and cancel_future."""
    # 1. Variable household bill (Conta de Luz) without initial expected_amount
    luz = client.post(
        "/finance/recurring",
        params={"reference_date": "2026-12-15"},
        json={
            "name": "Conta de Luz Teste",
            "mode": "variable",
            "payment_method": "pix",
            "billing_day": 10,
            "start_month": "2026-12",
        },
    ).json()

    rec_dec = client.get(
        "/finance/recurring",
        params={"month": "2026-12", "reference_date": "2026-12-15"},
    ).json()
    luz_item = next(i for i in rec_dec["items"] if i["entry"]["id"] == luz["id"])
    assert luz_item["month_status"] == "pending_value"
    assert luz_item["is_overdue"] is True

    # Registering without amount when expected_amount is None fails with 422
    assert (
        client.post(
            f"/finance/recurring/{luz['id']}/months/2026-12/register",
            json={},
        ).status_code
        == 422
    )

    # Register exact bill value for 2026-12
    reg = client.post(
        f"/finance/recurring/{luz['id']}/months/2026-12/register",
        json={"amount": "184.50", "occurred_on": "2026-12-10"},
    )
    assert reg.status_code == 200
    luz_tx = reg.json()
    assert luz_tx["amount"] == "184.50"
    assert luz_tx["recurring_entry_id"] == luz["id"]
    assert luz_tx["status"] == "posted"

    # Option (b): Delete ONLY this month's transaction -> does NOT respawn in 2026-12, stays active for 2027-01
    net = client.post(
        "/finance/recurring",
        params={"reference_date": "2026-12-20"},
        json={
            "name": "Fibra Casa Teste",
            "mode": "fixed",
            "expected_amount": "119.90",
            "payment_method": "boleto",
            "auto_debit": True,
            "billing_day": 15,
            "start_month": "2026-12",
        },
    ).json()
    dec_after_net = client.get(
        "/finance/recurring",
        params={"month": "2026-12", "reference_date": "2026-12-20"},
    ).json()
    net_dec_tx = next(
        i["transaction"]
        for i in dec_after_net["items"]
        if i["entry"]["id"] == net["id"]
    )
    assert net_dec_tx is not None

    del_single = client.post(
        f"/finance/transactions/{net_dec_tx['id']}/recurring-action",
        json={"action": "delete_single"},
    )
    assert del_single.status_code == 200

    # Re-querying 2026-12 shows 'skipped' (no zombie recreation!)
    dec_recheck = client.get(
        "/finance/recurring",
        params={"month": "2026-12", "reference_date": "2026-12-25"},
    ).json()
    net_dec_item = next(
        i for i in dec_recheck["items"] if i["entry"]["id"] == net["id"]
    )
    assert net_dec_item["month_status"] == "skipped"
    assert net_dec_item["transaction"] is None

    # Querying 2027-01 on 2027-01-16 auto-creates January normally!
    jan_check = client.get(
        "/finance/recurring",
        params={"month": "2027-01", "reference_date": "2027-01-16"},
    ).json()
    net_jan_tx = next(
        i["transaction"]
        for i in jan_check["items"]
        if i["entry"]["id"] == net["id"]
    )
    assert net_jan_tx is not None
    assert net_jan_tx["amount"] == "119.90"

    # Option (c): Cancel future from January transaction -> deletes Jan tx and cancels series
    cancel_res = client.post(
        f"/finance/transactions/{net_jan_tx['id']}/recurring-action",
        json={"action": "cancel_future"},
    )
    assert cancel_res.status_code == 200
    assert cancel_res.json()["recurring_entry_status"] == "cancelled"

    # February 2027 will NOT auto-generate because series is cancelled
    feb_check = client.get(
        "/finance/recurring",
        params={"month": "2027-02", "reference_date": "2027-02-20"},
    ).json()
    assert all(i["entry"]["id"] != net["id"] for i in feb_check["items"])
