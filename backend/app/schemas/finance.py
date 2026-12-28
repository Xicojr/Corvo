"""Pydantic schemas for financial categories, transactions, and summaries."""

import re
from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from urllib.parse import urlparse
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.common import normalize_optional_text, normalize_required_text

FinancialKind = Literal["income", "expense"]
PaymentMethod = Literal["pix", "credit_card", "debit", "cash", "boleto", "transfer"]
CARD_PAYMENT_METHODS: frozenset[str] = frozenset(
    {"credit_card", "debit", "pix", "transfer", "boleto"}
)
InvoiceStatus = Literal["open", "closed", "paid", "overdue"]
TransactionSource = Literal["manual", "natural_language", "recurring", "investment"]
TransactionStatus = Literal["posted", "scheduled", "paused"]
RecurringMode = Literal["fixed", "variable"]
RecurringEntryStatus = Literal["active", "paused", "cancelled"]
RecurringMonthItemStatus = Literal[
    "posted",
    "paused",
    "scheduled",
    "pending_value",
    "skipped",
    "inactive",
]
RecurringDeleteAction = Literal[
    "pause",
    "resume",
    "delete_single",
    "cancel_future",
]
WishlistImportance = Literal[
    "essential",
    "important",
    "buy_when_possible",
    "interesting",
    "superfluous",
]
WishlistStatus = Literal["planned", "purchased", "archived"]
PriceSnapshotSource = Literal["manual", "tracker"]

_HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
_INVOICE_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def validate_invoice_month_str(value: str) -> str:
    """Validate and normalize a YYYY-MM invoice competence string."""
    cleaned = value.strip()
    if not _INVOICE_MONTH_RE.match(cleaned):
        raise ValueError("Competência da fatura deve estar no formato YYYY-MM.")
    return cleaned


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


class FinancialCardCreate(BaseModel):
    """Payload to register a card or bank account without sensitive details."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=80)
    color: str | None = None
    closing_day: int = Field(ge=1, le=31)
    due_day: int = Field(ge=1, le=31)
    credit_limit: Decimal | None = Field(
        default=None, gt=0, max_digits=12, decimal_places=2
    )
    initial_balance: Decimal = Field(
        default=Decimal("0.00"), max_digits=14, decimal_places=2
    )
    is_active: bool = True

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return normalize_required_text(value, "Nome do cartão/conta")

    @field_validator("color")
    @classmethod
    def validate_color(cls, value: str | None) -> str | None:
        return _validate_hex_color(value)


class FinancialCardUpdate(BaseModel):
    """Payload for partial updates to a card or bank account."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=80)
    color: str | None = None
    closing_day: int | None = Field(default=None, ge=1, le=31)
    due_day: int | None = Field(default=None, ge=1, le=31)
    credit_limit: Decimal | None = Field(
        default=None, gt=0, max_digits=12, decimal_places=2
    )
    initial_balance: Decimal | None = Field(
        default=None, max_digits=14, decimal_places=2
    )
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Nome do cartão/conta não pode ser nulo.")
        return normalize_required_text(value, "Nome do cartão/conta")

    @field_validator("color")
    @classmethod
    def validate_color(cls, value: str | None) -> str | None:
        return _validate_hex_color(value)

    @field_validator("closing_day")
    @classmethod
    def validate_closing_day(cls, value: int | None) -> int | None:
        if value is None:
            raise ValueError("Dia de fechamento não pode ser nulo.")
        return value

    @field_validator("due_day")
    @classmethod
    def validate_due_day(cls, value: int | None) -> int | None:
        if value is None:
            raise ValueError("Dia de vencimento não pode ser nulo.")
        return value

    @field_validator("is_active")
    @classmethod
    def validate_is_active(cls, value: bool | None) -> bool | None:
        if value is None:
            raise ValueError("Status ativo não pode ser nulo.")
        return value


class FinancialCardRead(BaseModel):
    """Serialized non-sensitive card or bank account returned by the API."""

    id: UUID
    name: str
    color: str | None
    closing_day: int
    due_day: int
    credit_limit: Decimal | None
    initial_balance: Decimal = Decimal("0.00")
    is_active: bool
    created_at: datetime
    updated_at: datetime


class TransactionCreate(BaseModel):
    """Payload to create a financial transaction."""

    category_id: UUID | None = None
    card_id: UUID | None = None
    payment_method: PaymentMethod = "pix"
    kind: FinancialKind
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    currency: str = Field(default="BRL", min_length=3, max_length=3)
    description: str = Field(min_length=1, max_length=255)
    notes: str | None = Field(default=None, max_length=2000)
    occurred_on: date
    source: TransactionSource = "manual"
    status: Literal["posted", "scheduled"] | None = None
    installments: int = Field(default=1, ge=1, le=36)
    paid_by_third_party: bool = False
    paid_by_name: str | None = Field(default=None, max_length=120)

    @field_validator("paid_by_name")
    @classmethod
    def validate_paid_by_name(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)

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
    card_id: UUID | None = None
    payment_method: PaymentMethod | None = None
    kind: FinancialKind | None = None
    amount: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    description: str | None = Field(default=None, min_length=1, max_length=255)
    notes: str | None = Field(default=None, max_length=2000)
    occurred_on: date | None = None

    @field_validator("payment_method")
    @classmethod
    def validate_payment_method(
        cls, value: PaymentMethod | None
    ) -> PaymentMethod | None:
        if value is None:
            raise ValueError("Meio de pagamento não pode ser nulo.")
        return value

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
    card_id: UUID | None = None
    card_name: str | None = None
    card_color: str | None = None
    payment_method: PaymentMethod = "pix"
    invoice_month: str | None = None
    installment_group_id: UUID | None = None
    installment_number: int | None = None
    installment_total: int | None = None
    kind: FinancialKind
    amount: Decimal
    currency: str
    description: str
    notes: str | None
    occurred_on: date
    source: TransactionSource
    status: TransactionStatus = "posted"
    recurring_entry_id: UUID | None = None
    recurring_entry_name: str | None = None
    recurring_entry_mode: RecurringMode | None = None
    recurring_competence_month: str | None = None
    investment_movement_id: UUID | None = None
    paid_by_third_party: bool = False
    paid_by_name: str | None = None
    created_at: datetime
    updated_at: datetime


class AccountBalanceRead(BaseModel):
    """Current computed cash balance for a registered bank account/card."""

    card_id: UUID
    name: str
    color: str | None = None
    balance: Decimal


class FinancialSummary(BaseModel):
    """Aggregated income, expense, balance, and scheduled forecasts for a period."""

    total_income: Decimal
    total_expense: Decimal
    balance: Decimal
    transaction_count: int
    scheduled_income: Decimal = Decimal("0.00")
    scheduled_expense: Decimal = Decimal("0.00")
    scheduled_count: int = 0
    investment_contributions: Decimal = Decimal("0.00")
    investment_redemptions: Decimal = Decimal("0.00")
    account_balances: list[AccountBalanceRead] = Field(default_factory=list)


class TransactionConfirmRequest(BaseModel):
    """Payload to confirm a scheduled (future) income or expense as realized."""

    model_config = ConfigDict(extra="forbid")

    occurred_on: date | None = None
    amount: Decimal | None = Field(
        default=None, gt=0, max_digits=12, decimal_places=2
    )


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


class PaymentMethodBreakdownItem(BaseModel):
    """Aggregated expense total for a payment method and optional card."""

    payment_method: PaymentMethod
    card_id: UUID | None = None
    card_name: str | None = None
    card_color: str | None = None
    total: Decimal
    percentage: float
    transaction_count: int


class FinanceAnalytics(BaseModel):
    """Category breakdown, payment method split, and monthly comparison for charts."""

    months: int
    start_date: date
    end_date: date
    expenses_by_category: list[CategoryBreakdownItem]
    income_by_category: list[CategoryBreakdownItem]
    expenses_by_payment_method: list[PaymentMethodBreakdownItem] = Field(
        default_factory=list
    )
    monthly_trend: list[MonthlyComparisonPoint]


class CardInvoicePaymentRead(BaseModel):
    """Recorded settlement/payment for a card's monthly invoice."""

    id: UUID
    card_id: UUID
    invoice_month: str
    paid_at: datetime
    paid_amount: Decimal
    paid_from_card_id: UUID | None = None
    paid_by_third_party: bool = False
    paid_by_name: str | None = None
    notes: str | None
    created_at: datetime
    updated_at: datetime


class CardInvoicePayRequest(BaseModel):
    """Payload to mark a card's monthly invoice as paid (no sensitive card data)."""

    model_config = ConfigDict(extra="forbid")

    paid_amount: Decimal | None = Field(
        default=None, ge=0, max_digits=12, decimal_places=2
    )
    paid_at: datetime | None = None
    paid_from_card_id: UUID | None = None
    paid_by_third_party: bool = False
    paid_by_name: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("notes", "paid_by_name")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)


class CardInvoiceRead(BaseModel):
    """Consolidated invoice view for a single card and competence month."""

    card: FinancialCardRead
    invoice_month: str
    status: InvoiceStatus
    closing_date: date
    due_date: date
    total_amount: Decimal
    transaction_count: int
    committed_amount: Decimal
    limit_usage_percent: float | None = None
    payment: CardInvoicePaymentRead | None = None
    items: list[TransactionRead] = Field(default_factory=list)


class InvoicesSummary(BaseModel):
    """Monthly aggregated summary across all card invoices."""

    total_amount: Decimal
    paid_amount: Decimal
    pending_amount: Decimal
    open_count: int
    closed_count: int
    overdue_count: int
    paid_count: int


class CardInvoicesOverview(BaseModel):
    """Response payload for GET /finance/invoices."""

    month: str
    reference_date: date
    summary: InvoicesSummary
    invoices: list[CardInvoiceRead]


def _validate_optional_http_url(value: str | None) -> str | None:
    cleaned = normalize_optional_text(value)
    if cleaned is None:
        return None
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("Informe uma URL válida começando com https:// ou http://.")
    return cleaned


def infer_store_name_from_url(url: str | None) -> str | None:
    """Infer a concise store domain label from a product URL when store_name is omitted."""
    if not url:
        return None
    host = (urlparse(url).hostname or "").lower().removeprefix("www.")
    return host[:120] if host else None


class WishlistItemCreate(BaseModel):
    """Payload to register a planned future purchase."""

    category_id: UUID | None = None
    name: str = Field(min_length=1, max_length=200)
    current_price: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    target_price: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    currency: str = Field(default="BRL", min_length=3, max_length=3)
    url: str | None = Field(default=None, max_length=2000)
    store_name: str | None = Field(default=None, max_length=120)
    importance: WishlistImportance = "buy_when_possible"
    price_track_enabled: bool = False
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return normalize_required_text(value, "Nome do item")

    @field_validator("currency")
    @classmethod
    def validate_currency(cls, value: str) -> str:
        return _normalize_currency(value)

    @field_validator("url")
    @classmethod
    def validate_url(cls, value: str | None) -> str | None:
        return _validate_optional_http_url(value)

    @field_validator("store_name", "notes")
    @classmethod
    def validate_optional_texts(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)


class WishlistItemUpdate(BaseModel):
    """Payload for partial updates to a planned future purchase."""

    model_config = ConfigDict(extra="forbid")

    category_id: UUID | None = None
    name: str | None = Field(default=None, min_length=1, max_length=200)
    current_price: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    target_price: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    url: str | None = Field(default=None, max_length=2000)
    store_name: str | None = Field(default=None, max_length=120)
    importance: WishlistImportance | None = None
    status: WishlistStatus | None = None
    price_track_enabled: bool | None = None
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Nome do item não pode ser nulo.")
        return normalize_required_text(value, "Nome do item")

    @field_validator("current_price")
    @classmethod
    def validate_current_price(cls, value: Decimal | None) -> Decimal | None:
        if value is None:
            raise ValueError("Preço atual não pode ser nulo.")
        return value

    @field_validator("currency")
    @classmethod
    def validate_currency(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Moeda não pode ser nula.")
        return _normalize_currency(value)

    @field_validator("url")
    @classmethod
    def validate_url(cls, value: str | None) -> str | None:
        return _validate_optional_http_url(value)

    @field_validator("store_name", "notes")
    @classmethod
    def validate_optional_texts(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)

    @field_validator("importance")
    @classmethod
    def validate_importance(
        cls, value: WishlistImportance | None
    ) -> WishlistImportance | None:
        if value is None:
            raise ValueError("Importância não pode ser nula.")
        return value

    @field_validator("status")
    @classmethod
    def validate_status(cls, value: WishlistStatus | None) -> WishlistStatus | None:
        if value is None:
            raise ValueError("Status não pode ser nulo.")
        return value

    @field_validator("price_track_enabled")
    @classmethod
    def validate_price_track(cls, value: bool | None) -> bool | None:
        if value is None:
            raise ValueError("Monitoramento de preço não pode ser nulo.")
        return value


class WishlistPriceSnapshotCreate(BaseModel):
    """Payload to append a price observation (manual or automated tracker)."""

    observed_price: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    source: PriceSnapshotSource = "manual"


class WishlistPriceSnapshotRead(BaseModel):
    """Single historical price observation for a wishlist item."""

    id: UUID
    wishlist_item_id: UUID
    observed_price: Decimal
    source: PriceSnapshotSource
    observed_at: datetime


class WishlistPurchaseRequest(BaseModel):
    """Payload to convert a planned purchase into a real expense transaction."""

    paid_amount: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    occurred_on: date | None = None
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("notes")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)


class WishlistItemRead(BaseModel):
    """Serialized future purchase item returned by the API."""

    id: UUID
    category_id: UUID | None
    category_name: str | None = None
    category_color: str | None = None
    name: str
    current_price: Decimal
    target_price: Decimal | None
    lowest_observed_price: Decimal
    currency: str
    url: str | None
    store_name: str | None
    importance: WishlistImportance
    status: WishlistStatus
    price_track_enabled: bool
    last_price_checked_at: datetime
    purchased_transaction_id: UUID | None
    purchased_at: datetime | None
    price_snapshots_count: int = 1
    notes: str | None
    created_at: datetime
    updated_at: datetime


class WishlistSummary(BaseModel):
    """Aggregated totals for planned future purchases."""

    planned_count: int
    purchased_count: int
    total_planned_amount: Decimal
    priority_planned_amount: Decimal
    target_reached_count: int
    tracked_count: int


def _normalize_reminder_days(days: list[int]) -> list[int]:
    """Validate, deduplicate, and sort monthly reminder days (1..31)."""
    normalized: set[int] = set()
    for day in days:
        if not isinstance(day, int) or day < 1 or day > 31:
            raise ValueError("Os dias de lembrete devem estar entre 1 e 31.")
        normalized.add(day)
    return sorted(normalized)


class RecurringEntryCreate(BaseModel):
    """Payload to register a recurring monthly bill or fixed subscription."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=160)
    mode: RecurringMode = "fixed"
    expected_amount: Decimal | None = Field(
        default=None, gt=0, max_digits=12, decimal_places=2
    )
    currency: str = Field(default="BRL", min_length=3, max_length=3)
    category_id: UUID | None = None
    payment_method: PaymentMethod = "pix"
    card_id: UUID | None = None
    billing_day: int = Field(ge=1, le=31)
    start_month: str | None = None
    auto_debit: bool = False
    reminder_days: list[int] = Field(default_factory=list)
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("reminder_days")
    @classmethod
    def validate_reminder_days(cls, value: list[int]) -> list[int]:
        return _normalize_reminder_days(value)

    @model_validator(mode="after")
    def sync_auto_debit_and_reminders(self) -> "RecurringEntryCreate":
        if self.auto_debit or self.payment_method == "credit_card":
            self.reminder_days = []
        return self

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return normalize_required_text(value, "Nome da conta ou assinatura")

    @field_validator("currency")
    @classmethod
    def validate_currency(cls, value: str) -> str:
        return _normalize_currency(value)

    @field_validator("start_month")
    @classmethod
    def validate_start_month(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return validate_invoice_month_str(value)

    @field_validator("notes")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)


class RecurringEntryUpdate(BaseModel):
    """Payload for partial updates to a recurring bill or subscription."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=160)
    mode: RecurringMode | None = None
    expected_amount: Decimal | None = Field(
        default=None, gt=0, max_digits=12, decimal_places=2
    )
    category_id: UUID | None = None
    payment_method: PaymentMethod | None = None
    card_id: UUID | None = None
    billing_day: int | None = Field(default=None, ge=1, le=31)
    start_month: str | None = None
    status: RecurringEntryStatus | None = None
    auto_debit: bool | None = None
    reminder_days: list[int] | None = None
    notes: str | None = None

    @field_validator("auto_debit")
    @classmethod
    def validate_auto_debit(cls, value: bool | None) -> bool | None:
        if value is None:
            raise ValueError("Débito automático não pode ser nulo.")
        return value

    @field_validator("reminder_days")
    @classmethod
    def validate_reminder_days(cls, value: list[int] | None) -> list[int] | None:
        if value is None:
            raise ValueError("Dias de lembrete não pode ser nulo.")
        return _normalize_reminder_days(value)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Nome da conta ou assinatura não pode ser nulo.")
        return normalize_required_text(value, "Nome da conta ou assinatura")

    @field_validator("mode")
    @classmethod
    def validate_mode(cls, value: RecurringMode | None) -> RecurringMode | None:
        if value is None:
            raise ValueError("Modo de recorrência não pode ser nulo.")
        return value

    @field_validator("payment_method")
    @classmethod
    def validate_payment_method(
        cls, value: PaymentMethod | None
    ) -> PaymentMethod | None:
        if value is None:
            raise ValueError("Meio de pagamento não pode ser nulo.")
        return value

    @field_validator("billing_day")
    @classmethod
    def validate_billing_day(cls, value: int | None) -> int | None:
        if value is None:
            raise ValueError("Dia de cobrança/vencimento não pode ser nulo.")
        return value

    @field_validator("start_month")
    @classmethod
    def validate_start_month(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Mês inicial não pode ser nulo.")
        return validate_invoice_month_str(value)

    @field_validator("status")
    @classmethod
    def validate_status(
        cls, value: RecurringEntryStatus | None
    ) -> RecurringEntryStatus | None:
        if value is None:
            raise ValueError("Status não pode ser nulo.")
        return value

    @field_validator("notes")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)


class RecurringEntryRead(BaseModel):
    """Serialized recurring bill or subscription template."""

    id: UUID
    name: str
    mode: RecurringMode
    expected_amount: Decimal | None
    currency: str
    category_id: UUID | None
    category_name: str | None = None
    category_color: str | None = None
    payment_method: PaymentMethod
    card_id: UUID | None = None
    card_name: str | None = None
    card_color: str | None = None
    billing_day: int
    start_month: str
    end_month: str | None = None
    status: RecurringEntryStatus
    auto_debit: bool = False
    reminder_days: list[int] = Field(default_factory=list)
    notes: str | None
    created_at: datetime
    updated_at: datetime


class RecurringMonthItem(BaseModel):
    """Monthly state of a recurring entry for a specific competence YYYY-MM."""

    entry: RecurringEntryRead
    competence_month: str
    due_date: date
    month_status: RecurringMonthItemStatus
    is_overdue: bool = False
    transaction: TransactionRead | None = None


class RecurringMonthSummary(BaseModel):
    """Aggregated monthly numbers for fixed subscriptions and variable household bills."""

    fixed_posted_total: Decimal
    fixed_scheduled_total: Decimal
    variable_posted_total: Decimal
    variable_estimated_pending_total: Decimal
    pending_variable_count: int
    overdue_variable_count: int
    paused_count: int
    active_entries_count: int


class RecurringOverview(BaseModel):
    """Response payload for GET /finance/recurring."""

    month: str
    reference_date: date
    summary: RecurringMonthSummary
    items: list[RecurringMonthItem]


class RecurringBillRegisterRequest(BaseModel):
    """Payload to register a variable bill's value (or anticipate a fixed charge) in a month."""

    model_config = ConfigDict(extra="forbid")

    amount: Decimal | None = Field(
        default=None, gt=0, max_digits=12, decimal_places=2
    )
    occurred_on: date | None = None
    card_id: UUID | None = None
    paid_by_third_party: bool = False
    paid_by_name: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("notes", "paid_by_name")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        return normalize_optional_text(value)


class TransactionRecurringActionRequest(BaseModel):
    """Google-Calendar-style action when deleting/pausing a recurring transaction."""

    model_config = ConfigDict(extra="forbid")

    action: RecurringDeleteAction


class TransactionRecurringActionResult(BaseModel):
    """Outcome of a pause/resume/single-delete/cancel-future action on a transaction."""

    action: RecurringDeleteAction
    transaction: TransactionRead | None = None
    recurring_entry_status: RecurringEntryStatus | None = None
