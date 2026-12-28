export type FinancialKind = "income" | "expense";

export type PaymentMethod =
  | "pix"
  | "credit_card"
  | "debit"
  | "cash"
  | "boleto"
  | "transfer";

export const CARD_PAYMENT_METHODS: readonly PaymentMethod[] = [
  "credit_card",
  "debit",
  "pix",
  "boleto",
  "transfer",
];

export const PAYMENT_METHOD_ORDER: PaymentMethod[] = [
  "pix",
  "credit_card",
  "debit",
  "cash",
  "boleto",
  "transfer",
];

export const PAYMENT_METHOD_META: Record<
  PaymentMethod,
  { label: string; shortLabel: string; supportsCard: boolean; isSpot: boolean }
> = {
  pix: {
    label: "Pix",
    shortLabel: "Pix",
    supportsCard: true,
    isSpot: true,
  },
  credit_card: {
    label: "Crédito",
    shortLabel: "Crédito",
    supportsCard: true,
    isSpot: false,
  },
  debit: {
    label: "Débito",
    shortLabel: "Débito",
    supportsCard: true,
    isSpot: true,
  },
  cash: {
    label: "Dinheiro",
    shortLabel: "Dinheiro",
    supportsCard: false,
    isSpot: true,
  },
  boleto: {
    label: "Boleto",
    shortLabel: "Boleto",
    supportsCard: true,
    isSpot: false,
  },
  transfer: {
    label: "Transferência",
    shortLabel: "Transf.",
    supportsCard: true,
    isSpot: false,
  },
};

export function formatPaymentMethodLabel(
  method: PaymentMethod,
  cardName?: string | null,
): string {
  const base = PAYMENT_METHOD_META[method]?.label ?? method;
  if (cardName && PAYMENT_METHOD_META[method]?.supportsCard) {
    return `${base} · ${cardName}`;
  }
  return base;
}

export type TransactionSource =
  | "manual"
  | "natural_language"
  | "recurring"
  | "investment";
export type TransactionStatus = "posted" | "scheduled" | "paused";
export type RecurringMode = "fixed" | "variable";
export type RecurringEntryStatus = "active" | "paused" | "cancelled";
export type RecurringMonthItemStatus =
  | "posted"
  | "paused"
  | "scheduled"
  | "pending_value"
  | "skipped"
  | "inactive";
export type RecurringDeleteAction =
  | "pause"
  | "resume"
  | "delete_single"
  | "cancel_future";

export interface FinancialCard {
  id: string;
  name: string;
  color: string | null;
  closing_day: number;
  due_day: number;
  credit_limit: string | number | null;
  initial_balance?: string | number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface FinancialCardCreate {
  name: string;
  color?: string | null;
  closing_day: number;
  due_day: number;
  credit_limit?: number | null;
  initial_balance?: number;
  is_active?: boolean;
}

export interface FinancialCardUpdate {
  name?: string;
  color?: string | null;
  closing_day?: number;
  due_day?: number;
  credit_limit?: number | null;
  initial_balance?: number;
  is_active?: boolean;
}

export interface Category {
  id: string;
  name: string;
  kind: FinancialKind;
  color: string | null;
  created_at: string;
  updated_at: string;
}

export interface CategoryCreate {
  name: string;
  kind: FinancialKind;
  color?: string | null;
}

export interface Transaction {
  id: string;
  category_id: string | null;
  category_name: string | null;
  card_id: string | null;
  card_name: string | null;
  card_color: string | null;
  payment_method: PaymentMethod;
  invoice_month: string | null;
  installment_group_id: string | null;
  installment_number: number | null;
  installment_total: number | null;
  kind: FinancialKind;
  amount: string | number;
  currency: string;
  description: string;
  notes: string | null;
  occurred_on: string;
  source: TransactionSource;
  status?: TransactionStatus;
  recurring_entry_id?: string | null;
  recurring_entry_name?: string | null;
  recurring_entry_mode?: RecurringMode | null;
  recurring_competence_month?: string | null;
  investment_movement_id?: string | null;
  paid_by_third_party?: boolean;
  paid_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TransactionCreate {
  category_id: string | null;
  card_id?: string | null;
  payment_method?: PaymentMethod;
  status?: "posted" | "scheduled";
  installments?: number;
  kind: FinancialKind;
  amount: number;
  currency?: string;
  description: string;
  notes?: string | null;
  occurred_on: string;
  source?: TransactionSource;
  paid_by_third_party?: boolean;
  paid_by_name?: string | null;
}

export interface AccountBalance {
  card_id: string;
  name: string;
  color: string | null;
  balance: string | number;
}

export interface FinancialSummary {
  total_income: string | number;
  total_expense: string | number;
  balance: string | number;
  transaction_count: number;
  scheduled_income?: string | number;
  scheduled_expense?: string | number;
  scheduled_count?: number;
  investment_contributions?: string | number;
  investment_redemptions?: string | number;
  account_balances?: AccountBalance[];
}

export interface CategoryBreakdownItem {
  category_id: string | null;
  category_name: string;
  color: string | null;
  kind: FinancialKind;
  total: string | number;
  percentage: number;
  transaction_count: number;
}

export interface MonthlyComparisonPoint {
  month: string;
  total_income: string | number;
  total_expense: string | number;
  balance: string | number;
}

export interface PaymentMethodBreakdownItem {
  payment_method: PaymentMethod;
  card_id: string | null;
  card_name: string | null;
  card_color: string | null;
  total: string | number;
  percentage: number;
  transaction_count: number;
}

export interface FinanceAnalytics {
  months: number;
  start_date: string;
  end_date: string;
  expenses_by_category: CategoryBreakdownItem[];
  income_by_category: CategoryBreakdownItem[];
  expenses_by_payment_method: PaymentMethodBreakdownItem[];
  monthly_trend: MonthlyComparisonPoint[];
}

export type WishlistImportance =
  | "essential"
  | "important"
  | "buy_when_possible"
  | "interesting"
  | "superfluous";

export type WishlistStatus = "planned" | "purchased" | "archived";
export type PriceSnapshotSource = "manual" | "tracker";

export const WISHLIST_IMPORTANCE_ORDER: WishlistImportance[] = [
  "essential",
  "important",
  "buy_when_possible",
  "interesting",
  "superfluous",
];

export const WISHLIST_IMPORTANCE_META: Record<
  WishlistImportance,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  essential: {
    label: "Essencial",
    shortLabel: "Essencial",
    badgeClass: "border-rose-500/35 bg-rose-500/12 text-rose-400",
  },
  important: {
    label: "Importante",
    shortLabel: "Importante",
    badgeClass: "border-amber-500/35 bg-amber-500/12 text-amber-400",
  },
  buy_when_possible: {
    label: "Comprar quando der",
    shortLabel: "Quando der",
    badgeClass: "border-sky-500/35 bg-sky-500/12 text-sky-400",
  },
  interesting: {
    label: "Interessante",
    shortLabel: "Interessante",
    badgeClass: "border-tag-edge bg-tag text-tag-fg",
  },
  superfluous: {
    label: "Supérfluo",
    shortLabel: "Supérfluo",
    badgeClass: "border-hairline bg-well text-slate-400",
  },
};

export interface WishlistItem {
  id: string;
  category_id: string | null;
  category_name: string | null;
  category_color: string | null;
  name: string;
  current_price: string | number;
  target_price: string | number | null;
  lowest_observed_price: string | number;
  currency: string;
  url: string | null;
  store_name: string | null;
  importance: WishlistImportance;
  status: WishlistStatus;
  price_track_enabled: boolean;
  last_price_checked_at: string;
  purchased_transaction_id: string | null;
  purchased_at: string | null;
  price_snapshots_count: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface WishlistItemCreate {
  category_id?: string | null;
  name: string;
  current_price: number;
  target_price?: number | null;
  currency?: string;
  url?: string | null;
  store_name?: string | null;
  importance: WishlistImportance;
  price_track_enabled?: boolean;
  notes?: string | null;
}

export interface WishlistItemUpdate {
  category_id?: string | null;
  name?: string;
  current_price?: number;
  target_price?: number | null;
  url?: string | null;
  store_name?: string | null;
  importance?: WishlistImportance;
  status?: WishlistStatus;
  price_track_enabled?: boolean;
  notes?: string | null;
}

export interface WishlistPriceSnapshot {
  id: string;
  wishlist_item_id: string;
  observed_price: string | number;
  source: PriceSnapshotSource;
  observed_at: string;
}

export interface WishlistPurchasePayload {
  paid_amount?: number;
  occurred_on?: string;
  notes?: string | null;
}

export interface WishlistSummary {
  planned_count: number;
  purchased_count: number;
  total_planned_amount: string | number;
  priority_planned_amount: string | number;
  target_reached_count: number;
  tracked_count: number;
}

export type InvoiceStatus = "open" | "closed" | "paid" | "overdue";

export const INVOICE_STATUS_META: Record<
  InvoiceStatus,
  { label: string; badgeClass: string }
> = {
  open: {
    label: "Aberta",
    badgeClass: "border-sky-500/35 bg-sky-500/12 text-sky-400",
  },
  closed: {
    label: "Fechada",
    badgeClass: "border-amber-500/35 bg-amber-500/12 text-amber-400",
  },
  paid: {
    label: "Paga",
    badgeClass: "border-emerald-500/35 bg-emerald-500/12 text-emerald-400",
  },
  overdue: {
    label: "Vencida",
    badgeClass: "border-rose-500/35 bg-rose-500/12 text-rose-400",
  },
};

export interface CardInvoicePayment {
  id: string;
  card_id: string;
  invoice_month: string;
  paid_at: string;
  paid_amount: string | number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface CardInvoicePayPayload {
  paid_amount?: number;
  paid_at?: string;
  notes?: string | null;
}

export interface CardInvoice {
  card: FinancialCard;
  invoice_month: string;
  status: InvoiceStatus;
  closing_date: string;
  due_date: string;
  total_amount: string | number;
  transaction_count: number;
  committed_amount: string | number;
  limit_usage_percent: number | null;
  payment: CardInvoicePayment | null;
  items: Transaction[];
}

export interface InvoicesSummary {
  total_amount: string | number;
  paid_amount: string | number;
  pending_amount: string | number;
  open_count: number;
  closed_count: number;
  overdue_count: number;
  paid_count: number;
}

export interface CardInvoicesOverview {
  month: string;
  reference_date: string;
  summary: InvoicesSummary;
  invoices: CardInvoice[];
}

export interface RecurringEntry {
  id: string;
  name: string;
  mode: RecurringMode;
  expected_amount: string | number | null;
  currency: string;
  category_id: string | null;
  category_name: string | null;
  category_color: string | null;
  payment_method: PaymentMethod;
  card_id: string | null;
  card_name: string | null;
  card_color: string | null;
  billing_day: number;
  start_month: string;
  end_month: string | null;
  status: RecurringEntryStatus;
  auto_debit: boolean;
  reminder_days: number[];
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecurringEntryCreate {
  name: string;
  mode: RecurringMode;
  expected_amount?: number | null;
  currency?: string;
  category_id?: string | null;
  payment_method?: PaymentMethod;
  card_id?: string | null;
  billing_day: number;
  start_month?: string;
  auto_debit?: boolean;
  reminder_days?: number[];
  notes?: string | null;
}

export interface RecurringEntryUpdate {
  name?: string;
  mode?: RecurringMode;
  expected_amount?: number | null;
  category_id?: string | null;
  payment_method?: PaymentMethod;
  card_id?: string | null;
  billing_day?: number;
  start_month?: string;
  status?: RecurringEntryStatus;
  auto_debit?: boolean;
  reminder_days?: number[];
  notes?: string | null;
}

export interface RecurringMonthItem {
  entry: RecurringEntry;
  competence_month: string;
  due_date: string;
  month_status: RecurringMonthItemStatus;
  is_overdue: boolean;
  transaction: Transaction | null;
}

export interface RecurringMonthSummary {
  fixed_posted_total: string | number;
  fixed_scheduled_total: string | number;
  variable_posted_total: string | number;
  variable_estimated_pending_total: string | number;
  pending_variable_count: number;
  overdue_variable_count: number;
  paused_count: number;
  active_entries_count: number;
}

export interface RecurringOverview {
  month: string;
  reference_date: string;
  summary: RecurringMonthSummary;
  items: RecurringMonthItem[];
}

export interface RecurringBillRegisterPayload {
  amount?: number;
  occurred_on?: string;
  notes?: string | null;
}

export interface TransactionRecurringActionResult {
  action: RecurringDeleteAction;
  transaction: Transaction | null;
  recurring_entry_status: RecurringEntryStatus | null;
}

export type InvestmentAssetClass =
  | "emergency_reserve"
  | "fixed_income"
  | "fiis"
  | "stocks"
  | "crypto"
  | "international"
  | "other";

export type InvestmentIndexer =
  | "cdi"
  | "selic"
  | "ipca"
  | "prefixado"
  | "poupanca"
  | "manual";

export type InvestmentMovementType = "contribution" | "redemption" | "dividend";

export const INVESTMENT_CLASS_ORDER: InvestmentAssetClass[] = [
  "emergency_reserve",
  "fixed_income",
  "fiis",
  "stocks",
  "crypto",
  "international",
  "other",
];

export const INVESTMENT_CLASS_META: Record<
  InvestmentAssetClass,
  { label: string; shortLabel: string; color: string }
> = {
  emergency_reserve: {
    label: "Reserva de Emergência",
    shortLabel: "Reserva",
    color: "#34D399",
  },
  fixed_income: {
    label: "Renda Fixa",
    shortLabel: "Renda Fixa",
    color: "#38BDF8",
  },
  fiis: {
    label: "FIIs",
    shortLabel: "FIIs",
    color: "#EE9B1B",
  },
  stocks: {
    label: "Ações",
    shortLabel: "Ações",
    color: "#A78BFA",
  },
  crypto: {
    label: "Cripto",
    shortLabel: "Cripto",
    color: "#F97316",
  },
  international: {
    label: "Exterior",
    shortLabel: "Exterior",
    color: "#2DD4BF",
  },
  other: {
    label: "Outros",
    shortLabel: "Outros",
    color: "#94A3B8",
  },
};

export const INVESTMENT_INDEXER_META: Record<
  InvestmentIndexer,
  { label: string; rateLabel: string; ratePlaceholder: string; needsRate: boolean }
> = {
  cdi: {
    label: "% do CDI",
    rateLabel: "% do CDI",
    ratePlaceholder: "100",
    needsRate: true,
  },
  selic: {
    label: "Selic",
    rateLabel: "% da Selic",
    ratePlaceholder: "100",
    needsRate: false,
  },
  ipca: {
    label: "IPCA + taxa",
    rateLabel: "Taxa adicional (% a.a.)",
    ratePlaceholder: "6,5",
    needsRate: false,
  },
  prefixado: {
    label: "Pré-fixado",
    rateLabel: "Taxa fixa (% a.a.)",
    ratePlaceholder: "14,2",
    needsRate: true,
  },
  poupanca: {
    label: "Poupança (0,5% + TR)",
    rateLabel: "",
    ratePlaceholder: "",
    needsRate: false,
  },
  manual: {
    label: "Manual / Renda Variável",
    rateLabel: "",
    ratePlaceholder: "",
    needsRate: false,
  },
};

export function formatIndexerBadge(
  indexer: InvestmentIndexer,
  rate: string | number | null,
): string {
  const num = rate !== null && rate !== undefined ? Number(rate) : null;
  const formatted =
    num !== null && Number.isFinite(num)
      ? Number.isInteger(num)
        ? String(num)
        : num.toFixed(1).replace(".", ",")
      : null;

  if (indexer === "cdi") {
    return formatted ? `${formatted}% CDI` : "CDI";
  }
  if (indexer === "selic") {
    return formatted && formatted !== "100" ? `${formatted}% Selic` : "Selic";
  }
  if (indexer === "ipca") {
    return formatted ? `IPCA + ${formatted}%` : "IPCA";
  }
  if (indexer === "prefixado") {
    return formatted ? `${formatted}% a.a.` : "Pré-fixado";
  }
  if (indexer === "poupanca") {
    return "Poupança · 0,5% + TR";
  }
  return "Posição manual";
}

export interface MarketIndicators {
  cdi_annual: string | number | null;
  cdi_annual_date: string | null;
  selic_annual: string | number | null;
  selic_annual_date: string | null;
  ipca_monthly: string | number | null;
  ipca_monthly_date: string | null;
  poupanca_monthly: string | number | null;
  poupanca_monthly_date: string | null;
  last_synced_on: string | null;
}

export interface InvestmentAsset {
  id: string;
  name: string;
  asset_class: InvestmentAssetClass;
  institution: string | null;
  ticker: string | null;
  indexer: InvestmentIndexer;
  indexer_rate: string | number | null;
  tax_exempt: boolean;
  liquidity_label: string | null;
  maturity_date: string | null;
  manual_balance: string | number | null;
  manual_balance_on: string | null;
  color: string | null;
  is_active: boolean;
  notes: string | null;
  total_contributions: string | number;
  total_redemptions: string | number;
  total_dividends: string | number;
  net_invested: string | number;
  gross_balance: string | number;
  gross_yield: string | number;
  return_pct: number;
  ir_rate_pct: number;
  estimated_ir: string | number;
  estimated_net_balance: string | number;
  movement_count: number;
  created_at: string;
  updated_at: string;
}

export interface InvestmentAssetCreate {
  name: string;
  asset_class: InvestmentAssetClass;
  institution?: string | null;
  ticker?: string | null;
  indexer: InvestmentIndexer;
  indexer_rate?: number | null;
  tax_exempt?: boolean;
  liquidity_label?: string | null;
  maturity_date?: string | null;
  color?: string | null;
  notes?: string | null;
  initial_amount?: number | null;
  initial_date?: string | null;
  sync_to_ledger?: boolean;
}

export interface InvestmentAssetUpdate {
  name?: string;
  asset_class?: InvestmentAssetClass;
  institution?: string | null;
  ticker?: string | null;
  indexer?: InvestmentIndexer;
  indexer_rate?: number | null;
  tax_exempt?: boolean;
  liquidity_label?: string | null;
  maturity_date?: string | null;
  manual_balance?: number | null;
  manual_balance_on?: string | null;
  color?: string | null;
  is_active?: boolean;
  notes?: string | null;
}

export interface InvestmentMovement {
  id: string;
  asset_id: string;
  asset_name: string;
  asset_class: InvestmentAssetClass;
  movement_type: InvestmentMovementType;
  amount: string | number;
  occurred_on: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface InvestmentMovementCreate {
  movement_type: InvestmentMovementType;
  amount: number;
  occurred_on: string;
  notes?: string | null;
  sync_to_ledger?: boolean;
}

export interface AssetClassAllocationItem {
  asset_class: InvestmentAssetClass;
  total_balance: string | number;
  net_invested: string | number;
  percentage: number;
  asset_count: number;
}

export interface MonthlyPatrimonyPoint {
  month: string;
  total_balance: string | number;
  net_invested: string | number;
  monthly_net_contribution: string | number;
}

export interface InvestmentsSummary {
  total_gross_balance: string | number;
  total_net_balance: string | number;
  total_net_invested: string | number;
  total_gross_yield: string | number;
  total_return_pct: number;
  month_contributions: string | number;
  month_redemptions: string | number;
  month_dividends: string | number;
  active_assets_count: number;
}

export interface InvestmentsOverview {
  reference_date: string;
  indicators: MarketIndicators;
  summary: InvestmentsSummary;
  allocation: AssetClassAllocationItem[];
  monthly_evolution: MonthlyPatrimonyPoint[];
  assets: InvestmentAsset[];
  recent_movements: InvestmentMovement[];
}
