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
