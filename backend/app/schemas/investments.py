"""Pydantic schemas for investments, patrimonial tracking, and BCB indicators."""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.common import normalize_optional_text, normalize_required_text
from app.schemas.finance import _validate_hex_color

InvestmentAssetClass = Literal[
    "emergency_reserve",
    "fixed_income",
    "fiis",
    "stocks",
    "crypto",
    "international",
    "other",
]
InvestmentIndexer = Literal["cdi", "selic", "ipca", "prefixado", "poupanca", "manual"]
InvestmentMovementType = Literal["contribution", "redemption", "dividend"]


class MarketIndicatorsRead(BaseModel):
    """Headline macroeconomic rates synced automatically from Banco Central (SGS)."""

    cdi_annual: Decimal | None = None
    cdi_annual_date: date | None = None
    selic_annual: Decimal | None = None
    selic_annual_date: date | None = None
    ipca_monthly: Decimal | None = None
    ipca_monthly_date: date | None = None
    poupanca_monthly: Decimal | None = None
    poupanca_monthly_date: date | None = None
    last_synced_on: date | None = None


class InvestmentAssetCreate(BaseModel):
    """Payload to register an investment asset, caixinha, or portfolio position."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=140)
    asset_class: InvestmentAssetClass = "fixed_income"
    institution: str | None = Field(default=None, max_length=100)
    card_id: UUID | None = None
    ticker: str | None = Field(default=None, max_length=24)
    indexer: InvestmentIndexer = "cdi"
    indexer_rate: Decimal | None = Field(
        default=None, gt=0, max_digits=8, decimal_places=3
    )
    tax_exempt: bool = False
    liquidity_label: str | None = Field(default=None, max_length=60)
    maturity_date: date | None = None
    color: str | None = None
    notes: str | None = Field(default=None, max_length=2000)
    initial_amount: Decimal | None = Field(
        default=None, gt=0, max_digits=14, decimal_places=2
    )
    initial_date: date | None = None
    sync_to_ledger: bool = False

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return normalize_required_text(value, "Nome do ativo ou caixinha")

    @field_validator("institution", "liquidity_label", "notes")
    @classmethod
    def validate_optional_texts(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)

    @field_validator("ticker")
    @classmethod
    def validate_ticker(cls, value: str | None) -> str | None:
        cleaned = normalize_optional_text(value)
        return cleaned.upper() if cleaned else None

    @field_validator("color")
    @classmethod
    def validate_color(cls, value: str | None) -> str | None:
        return _validate_hex_color(value)


class InvestmentAssetUpdate(BaseModel):
    """Payload for partial updates or manual balance calibration of an asset."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=140)
    asset_class: InvestmentAssetClass | None = None
    institution: str | None = Field(default=None, max_length=100)
    card_id: UUID | None = None
    ticker: str | None = Field(default=None, max_length=24)
    indexer: InvestmentIndexer | None = None
    indexer_rate: Decimal | None = Field(
        default=None, gt=0, max_digits=8, decimal_places=3
    )
    tax_exempt: bool | None = None
    liquidity_label: str | None = Field(default=None, max_length=60)
    maturity_date: date | None = None
    manual_balance: Decimal | None = Field(
        default=None, ge=0, max_digits=14, decimal_places=2
    )
    manual_balance_on: date | None = None
    color: str | None = None
    is_active: bool | None = None
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Nome do ativo não pode ser nulo.")
        return normalize_required_text(value, "Nome do ativo")

    @field_validator("asset_class")
    @classmethod
    def validate_asset_class(
        cls, value: InvestmentAssetClass | None
    ) -> InvestmentAssetClass | None:
        if value is None:
            raise ValueError("Classe do ativo não pode ser nula.")
        return value

    @field_validator("indexer")
    @classmethod
    def validate_indexer(
        cls, value: InvestmentIndexer | None
    ) -> InvestmentIndexer | None:
        if value is None:
            raise ValueError("Indexador não pode ser nulo.")
        return value

    @field_validator("tax_exempt", "is_active")
    @classmethod
    def validate_non_null_bools(cls, value: bool | None) -> bool | None:
        if value is None:
            raise ValueError("Campo booleano não pode ser nulo.")
        return value

    @field_validator("institution", "liquidity_label", "notes")
    @classmethod
    def validate_optional_texts(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)

    @field_validator("ticker")
    @classmethod
    def validate_ticker(cls, value: str | None) -> str | None:
        cleaned = normalize_optional_text(value)
        return cleaned.upper() if cleaned else None

    @field_validator("color")
    @classmethod
    def validate_color(cls, value: str | None) -> str | None:
        return _validate_hex_color(value)


class InvestmentMovementCreate(BaseModel):
    """Payload to record a contribution, redemption, or dividend on an asset."""

    model_config = ConfigDict(extra="forbid")

    movement_type: InvestmentMovementType = "contribution"
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    occurred_on: date
    notes: str | None = Field(default=None, max_length=2000)
    sync_to_ledger: bool | None = None

    @field_validator("notes")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)


class InvestmentMovementRead(BaseModel):
    """Serialized investment movement (separated from consumption expenses)."""

    id: UUID
    asset_id: UUID
    asset_name: str
    asset_class: InvestmentAssetClass
    movement_type: InvestmentMovementType
    amount: Decimal
    occurred_on: date
    notes: str | None
    created_at: datetime
    updated_at: datetime


class InvestmentAssetRead(BaseModel):
    """Investment asset metadata enriched with live valuation metrics."""

    id: UUID
    name: str
    asset_class: InvestmentAssetClass
    institution: str | None
    card_id: UUID | None = None
    ticker: str | None
    indexer: InvestmentIndexer
    indexer_rate: Decimal | None
    tax_exempt: bool
    liquidity_label: str | None
    maturity_date: date | None
    manual_balance: Decimal | None
    manual_balance_on: date | None
    color: str | None
    is_active: bool
    notes: str | None
    total_contributions: Decimal
    total_redemptions: Decimal
    total_dividends: Decimal
    net_invested: Decimal
    gross_balance: Decimal
    gross_yield: Decimal
    return_pct: float
    ir_rate_pct: float
    estimated_ir: Decimal
    estimated_net_balance: Decimal
    movement_count: int
    created_at: datetime
    updated_at: datetime


class AssetClassAllocationItem(BaseModel):
    """Portfolio allocation share for a single asset class."""

    asset_class: InvestmentAssetClass
    total_balance: Decimal
    net_invested: Decimal
    percentage: float
    asset_count: int


class MonthlyPatrimonyPoint(BaseModel):
    """End-of-month total portfolio value and monthly net contribution."""

    month: str
    total_balance: Decimal
    net_invested: Decimal
    monthly_net_contribution: Decimal


class InvestmentsSummary(BaseModel):
    """Top-level portfolio summary KPIs."""

    total_gross_balance: Decimal
    total_net_balance: Decimal
    total_net_invested: Decimal
    total_gross_yield: Decimal
    total_return_pct: float
    month_contributions: Decimal
    month_redemptions: Decimal
    month_dividends: Decimal
    active_assets_count: int


class InvestmentsOverview(BaseModel):
    """Consolidated response for GET /finance/investments."""

    reference_date: date
    indicators: MarketIndicatorsRead
    summary: InvestmentsSummary
    allocation: list[AssetClassAllocationItem]
    monthly_evolution: list[MonthlyPatrimonyPoint]
    assets: list[InvestmentAssetRead]
    recent_movements: list[InvestmentMovementRead]
