"""Pydantic schemas for financial categories, transactions, and summaries."""

import re
from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.common import normalize_optional_text, normalize_required_text

FinancialKind = Literal["income", "expense"]
TransactionSource = Literal["manual", "natural_language"]

_HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


def _validate_hex_color(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if not _HEX_COLOR_RE.match(cleaned):
        raise ValueError("Cor deve estar no formato hexadecimal #RRGGBB.")
    return cleaned.upper()


def _normalize_currency(value: str) -> str:
    cleaned = value.strip().upper()
    if len(cleaned) != 3 or not cleaned.isalpha():
        raise ValueError("Moeda deve conter exatamente 3 letras (ex.: BRL).")
    return cleaned


class CategoryCreate(BaseModel):
    """Payload to create a financial category."""

    name: str = Field(min_length=1, max_length=100)
    kind: FinancialKind
    color: str | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return normalize_required_text(value, "Nome da categoria")

    @field_validator("color")
    @classmethod
    def validate_color(cls, value: str | None) -> str | None:
        return _validate_hex_color(value)


class CategoryUpdate(BaseModel):
    """Payload for partial updates to a financial category."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=100)
    kind: FinancialKind | None = None
    color: str | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Nome da categoria não pode ser nulo.")
        return normalize_required_text(value, "Nome da categoria")

    @field_validator("kind")
    @classmethod
    def validate_kind(cls, value: FinancialKind | None) -> FinancialKind | None:
        if value is None:
            raise ValueError("Tipo da categoria não pode ser nulo.")
        return value

    @field_validator("color")
    @classmethod
    def validate_color(cls, value: str | None) -> str | None:
        return _validate_hex_color(value)


class CategoryRead(BaseModel):
    """Serialized financial category returned by the API."""

    id: UUID
    name: str
    kind: FinancialKind
    color: str | None
    created_at: datetime
    updated_at: datetime


class TransactionCreate(BaseModel):
    """Payload to create a financial transaction."""

    category_id: UUID | None = None
    kind: FinancialKind
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    currency: str = Field(default="BRL", min_length=3, max_length=3)
    description: str = Field(min_length=1, max_length=255)
    notes: str | None = Field(default=None, max_length=2000)
    occurred_on: date
    source: TransactionSource = "manual"

    @field_validator("currency")
    @classmethod
    def validate_currency(cls, value: str) -> str:
        return _normalize_currency(value)

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str) -> str:
        return normalize_required_text(value, "Descrição")

    @field_validator("notes")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)


class TransactionUpdate(BaseModel):
    """Payload for partial updates to a financial transaction."""

    model_config = ConfigDict(extra="forbid")

    category_id: UUID | None = None
    kind: FinancialKind | None = None
    amount: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    description: str | None = Field(default=None, min_length=1, max_length=255)
    notes: str | None = Field(default=None, max_length=2000)
    occurred_on: date | None = None

    @field_validator("kind")
    @classmethod
    def validate_kind(cls, value: FinancialKind | None) -> FinancialKind | None:
        if value is None:
            raise ValueError("Tipo do lançamento não pode ser nulo.")
        return value

    @field_validator("amount")
    @classmethod
    def validate_amount(cls, value: Decimal | None) -> Decimal | None:
        if value is None:
            raise ValueError("Valor não pode ser nulo.")
        return value

    @field_validator("currency")
    @classmethod
    def validate_currency(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Moeda não pode ser nula.")
        return _normalize_currency(value)

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Descrição não pode ser nula.")
        return normalize_required_text(value, "Descrição")

    @field_validator("notes")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)

    @field_validator("occurred_on")
    @classmethod
    def validate_occurred_on(cls, value: date | None) -> date | None:
        if value is None:
            raise ValueError("Data do lançamento não pode ser nula.")
        return value


class TransactionRead(BaseModel):
    """Serialized financial transaction returned by the API."""

    id: UUID
    category_id: UUID | None
    category_name: str | None = None
    kind: FinancialKind
    amount: Decimal
    currency: str
    description: str
    notes: str | None
    occurred_on: date
    source: TransactionSource
    created_at: datetime
    updated_at: datetime


class FinancialSummary(BaseModel):
    """Aggregated income, expense, and balance for a period."""

    total_income: Decimal
    total_expense: Decimal
    balance: Decimal
    transaction_count: int


class CategoryBreakdownItem(BaseModel):
    """Aggregated spending or income for a single category."""

    category_id: UUID | None
    category_name: str
    color: str | None
    kind: FinancialKind
    total: Decimal
    percentage: float
    transaction_count: int


class MonthlyComparisonPoint(BaseModel):
    """Monthly totals for income, expense, and net balance."""

    month: str
    total_income: Decimal
    total_expense: Decimal
    balance: Decimal


class FinanceAnalytics(BaseModel):
    """Category breakdown and monthly comparison for charts."""

    months: int
    start_date: date
    end_date: date
    expenses_by_category: list[CategoryBreakdownItem]
    income_by_category: list[CategoryBreakdownItem]
    monthly_trend: list[MonthlyComparisonPoint]
