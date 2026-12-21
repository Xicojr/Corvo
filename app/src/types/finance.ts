export type FinancialKind = "income" | "expense";

export type TransactionSource = "manual" | "natural_language";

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
  kind: FinancialKind;
  amount: string | number;
  currency: string;
  description: string;
  notes: string | null;
  occurred_on: string;
  source: TransactionSource;
  created_at: string;
  updated_at: string;
}

export interface TransactionCreate {
  category_id: string | null;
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

export interface FinanceAnalytics {
  months: number;
  start_date: string;
  end_date: string;
  expenses_by_category: CategoryBreakdownItem[];
  income_by_category: CategoryBreakdownItem[];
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
