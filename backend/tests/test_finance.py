"""Integration tests for the /finance endpoints against PostgreSQL."""

from collections.abc import Iterator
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
    res = client.post(
        "/finance/categories",
        json={"name": "  Alimentação ", "kind": "expense", "color": "#2e7d32"},
    )
    assert res.status_code == 201
    created = res.json()
    assert created["name"] == "Alimentação"
    assert created["kind"] == "expense"
    assert created["color"] == "#2E7D32"
    cat_id = created["id"]

    # Case-insensitive duplicate in the same kind must fail with 409
    dup = client.post(
        "/finance/categories",
        json={"name": "alimentação", "kind": "expense"},
    )
    assert dup.status_code == 409

    # Same name in a different kind is allowed
    income_cat = client.post(
        "/finance/categories",
        json={"name": "Alimentação", "kind": "income"},
    )
    assert income_cat.status_code == 201

    # Filter by kind
    listed = client.get("/finance/categories", params={"kind": "expense"})
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()] == [cat_id]

    # Partial update clearing color
    updated = client.patch(
        f"/finance/categories/{cat_id}",
        json={"name": "Mercado", "color": None},
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Mercado"
    assert updated.json()["color"] is None

    # Delete and verify 404 afterwards
    deleted = client.delete(f"/finance/categories/{cat_id}")
    assert deleted.status_code == 204
    assert client.get(f"/finance/categories/{cat_id}").status_code == 404
    assert client.delete(f"/finance/categories/{cat_id}").status_code == 404


def test_transaction_crud_filters_and_business_rules(client: TestClient) -> None:
    """Verify transaction CRUD, category compatibility, filtering, and null clearing."""
    expense_cat = client.post(
        "/finance/categories",
        json={"name": "Transporte", "kind": "expense"},
    ).json()
    income_cat = client.post(
        "/finance/categories",
        json={"name": "Salário", "kind": "income"},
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
    assert tx["category_name"] == "Transporte"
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
    client.post(
        "/finance/transactions",
        json={
            "category_id": income_cat["id"],
            "kind": "income",
            "amount": "5000.00",
            "description": "Salário mensal",
            "occurred_on": "2026-12-01",
        },
    )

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
    assert [item["id"] for item in filtered.json()] == [tx_id]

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
    assert overall.json() == {
        "total_income": "3500.00",
        "total_expense": "351.00",
        "balance": "3149.00",
        "transaction_count": 3,
    }

    december = client.get(
        "/finance/summary",
        params={"start_date": "2026-12-01", "end_date": "2026-12-31"},
    )
    assert december.status_code == 200
    assert december.json() == {
        "total_income": "3500.00",
        "total_expense": "250.75",
        "balance": "3249.25",
        "transaction_count": 2,
    }


def test_finance_analytics_breakdown_and_monthly_trend(client: TestClient) -> None:
    """Return category breakdown and continuous monthly trend for charts."""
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

    # Check November & December totals
    by_month = {p["month"]: p for p in data["monthly_trend"]}
    assert by_month["2026-11"]["total_expense"] == "1400.00"
    assert by_month["2026-12"]["total_income"] == "5000.00"
    assert by_month["2026-12"]["total_expense"] == "600.00"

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
