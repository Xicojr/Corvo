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
    supportsCard: false,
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
    supportsCard: false,
    isSpot: false,
  },
  transfer: {
    label: "Transferência",
    shortLabel: "Transf.",
    supportsCard: false,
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

export type TransactionSource = "manual" | "natural_language" | "recurring";
export type TransactionStatus = "posted" | "paused";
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
  is_active?: boolean;
}

export interface FinancialCardUpdate {
  name?: string;
  color?: string | null;
  closing_day?: number;
  due_day?: number;
  credit_limit?: number | null;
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
  created_at: string;
  updated_at: string;
}

export interface TransactionCreate {
  category_id: string | null;
  card_id?: string | null;
  payment_method?: PaymentMethod;
  installments?: number;
  kind: FinancialKind;
  amount: number;
  currency?: string;
  description: string;
  notes?: string | null;
  occurred_on: string;
  source?: TransactionSource;
}

export interface FinancialSummary {
  total_income: string | number;
  total_expense: string | number;
  balance: string | number;
  transaction_count: number;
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
