import { useState } from "react";

import { formatCurrencyBRL } from "../lib/formatters";
import {
  formatPaymentMethodLabel,
  PAYMENT_METHOD_META,
  type FinanceAnalytics,
  type FinancialKind,
} from "../types/finance";

interface FinanceChartsProps {
  analytics: FinanceAnalytics | null;
  loading: boolean;
  months: number;
  onMonthsChange: (months: number) => void;
}

const MONTH_ABBR = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

const FALLBACK_COLORS = [
  "#EE9B1B",
  "#2B8CBE",
  "#1B9E77",
  "#D95F5F",
  "#75889E",
  "#B47B44",
];

function formatMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split("-");
  const idx = Number(month) - 1;
  const label = MONTH_ABBR[idx] ?? month;
  return `${label}/${year.slice(2)}`;
}

export function FinanceCharts({
  analytics,
  loading,
  months,
  onMonthsChange,
}: FinanceChartsProps) {
  const [breakdownMode, setBreakdownMode] = useState<"category" | "payment">(
    "category",
  );
  const [breakdownKind, setBreakdownKind] = useState<FinancialKind>("expense");

  const trend = analytics?.monthly_trend ?? [];
  const maxMonthlyValue = Math.max(
    1,
    ...trend.flatMap((point) => [
      Number(point.total_income),
      Number(point.total_expense),
    ]),
  );

  const breakdownItems =
    breakdownKind === "expense"
      ? (analytics?.expenses_by_category ?? [])
      : (analytics?.income_by_category ?? []);

  const paymentItems = analytics?.expenses_by_payment_method ?? [];
  const paymentTotal = paymentItems.reduce(
    (sum, item) => sum + Number(item.total),
    0,
  );
  const creditTotal = paymentItems
    .filter((item) => item.payment_method === "credit_card")
    .reduce((sum, item) => sum + Number(item.total), 0);
  const spotTotal = paymentItems
    .filter((item) => PAYMENT_METHOD_META[item.payment_method]?.isSpot)
    .reduce((sum, item) => sum + Number(item.total), 0);

  const breakdownTotal = breakdownItems.reduce(
    (sum, item) => sum + Number(item.total),
    0,
  );

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-200">
          Evolução & distribuição ({months} meses)
        </h2>

        <div className="bg-cover border-edge inline-flex items-center gap-0.5 rounded-lg border p-0.5">
          {[3, 6, 12].map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => onMonthsChange(option)}
              className={`rounded-md px-2.5 py-1 font-mono text-xs font-semibold transition-colors ${
                months === option
                  ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                  : "border border-transparent text-slate-400 hover:text-slate-100"
              }`}
            >
              {option}m
            </button>
          ))}
        </div>
      </div>

      {loading && !analytics ? (
        <div className="grid gap-8 lg:grid-cols-2">
          <div className="bg-well h-52 animate-pulse rounded-lg" />
          <div className="bg-well h-52 animate-pulse rounded-lg" />
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-2">
          {/* Monthly Comparison Chart */}
          <div>
            <div className="border-hairline mb-3 flex items-center justify-between gap-2 border-b pb-2">
              <h3 className="text-xs font-medium text-slate-300">
                Comparativo mensal
              </h3>
              <div className="flex items-center gap-3 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  Receitas
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-rose-400" />
                  Despesas
                </span>
              </div>
            </div>

            {trend.length === 0 ? (
              <p className="py-10 text-xs text-slate-500">
                Sem movimentações no período selecionado.
              </p>
            ) : (
              <div className="overflow-x-auto pb-1">
                <div
                  className="grid min-w-[260px] items-end gap-2 pt-2"
                  style={{
                    gridTemplateColumns: `repeat(${trend.length}, minmax(0, 1fr))`,
                  }}
                >
                  {trend.map((point) => {
                    const income = Number(point.total_income);
                    const expense = Number(point.total_expense);
                    const balance = Number(point.balance);
                    const incomeHeight =
                      income > 0
                        ? Math.max(6, Math.round((income / maxMonthlyValue) * 100))
                        : 2;
                    const expenseHeight =
                      expense > 0
                        ? Math.max(6, Math.round((expense / maxMonthlyValue) * 100))
                        : 2;

                    return (
                      <div
                        key={point.month}
                        className="flex flex-col items-center gap-1.5"
                      >
                        <div className="border-hairline flex h-32 w-full items-end justify-center gap-1 border-b px-0.5 pb-1">
                          <div
                            title={`Receitas (${formatMonthLabel(point.month)}): ${formatCurrencyBRL(income)}`}
                            className={`w-full max-w-[14px] rounded-t-sm transition-all ${
                              income > 0 ? "bg-emerald-400/85" : "bg-hairline"
                            }`}
                            style={{ height: `${incomeHeight}%` }}
                          />
                          <div
                            title={`Despesas (${formatMonthLabel(point.month)}): ${formatCurrencyBRL(expense)}`}
                            className={`w-full max-w-[14px] rounded-t-sm transition-all ${
                              expense > 0 ? "bg-rose-400/85" : "bg-hairline"
                            }`}
                            style={{ height: `${expenseHeight}%` }}
                          />
                        </div>
                        <span className="font-mono text-[10px] text-slate-400">
                          {formatMonthLabel(point.month)}
                        </span>
                        <span
                          className={`font-mono text-[10px] font-medium tabular-nums ${
                            balance > 0
                              ? "text-emerald-400"
                              : balance < 0
                                ? "text-rose-400"
                                : "text-slate-500"
                          }`}
                        >
                          {balance === 0
                            ? "—"
                            : `${balance > 0 ? "+" : ""}${Math.round(balance)}`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Category / Payment Method Breakdown */}
          <div>
            <div className="border-hairline mb-3 flex flex-wrap items-center justify-between gap-2 border-b pb-2">
              <div className="bg-cover border-edge inline-flex items-center gap-0.5 rounded-md border p-0.5">
                <button
                  type="button"
                  onClick={() => setBreakdownMode("category")}
                  className={`rounded px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                    breakdownMode === "category"
                      ? "bg-brand-soft text-brand-soft-fg"
                      : "text-slate-400 hover:text-slate-100"
                  }`}
                >
                  Por categoria
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownMode("payment")}
                  className={`rounded px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                    breakdownMode === "payment"
                      ? "bg-brand-soft text-brand-soft-fg"
                      : "text-slate-400 hover:text-slate-100"
                  }`}
                >
                  Meios / Cartões
                </button>
              </div>

              {breakdownMode === "category" && (
                <div className="bg-cover border-edge inline-flex items-center gap-0.5 rounded-md border p-0.5">
                  <button
                    type="button"
                    onClick={() => setBreakdownKind("expense")}
                    className={`rounded px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                      breakdownKind === "expense"
                        ? "bg-rose-500/15 text-rose-400"
                        : "text-slate-400 hover:text-slate-100"
                    }`}
                  >
                    Despesas
                  </button>
                  <button
                    type="button"
                    onClick={() => setBreakdownKind("income")}
                    className={`rounded px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                      breakdownKind === "income"
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "text-slate-400 hover:text-slate-100"
                    }`}
                  >
                    Receitas
                  </button>
                </div>
              )}
            </div>

            {breakdownMode === "payment" ? (
              paymentItems.length === 0 ? (
                <p className="py-10 text-xs text-slate-500">
                  Nenhuma despesa nos últimos {months} meses.
                </p>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1 text-xs">
                    <div className="flex flex-wrap items-center gap-3 text-slate-400">
                      <span>
                        Crédito:{" "}
                        <span className="font-mono font-semibold text-slate-100 tabular-nums">
                          {formatCurrencyBRL(creditTotal)}
                        </span>
                      </span>
                      <span>
                        À vista:{" "}
                        <span className="font-mono font-semibold text-slate-100 tabular-nums">
                          {formatCurrencyBRL(spotTotal)}
                        </span>
                      </span>
                    </div>
                    <span className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                      {formatCurrencyBRL(paymentTotal)}
                    </span>
                  </div>

                  <div className="max-h-48 space-y-2.5 overflow-y-auto pr-1">
                    {paymentItems.map((item, idx) => {
                      const color =
                        item.card_color ||
                        FALLBACK_COLORS[idx % FALLBACK_COLORS.length];
                      const width = Math.max(4, Math.min(100, item.percentage));
                      const label = formatPaymentMethodLabel(
                        item.payment_method,
                        item.card_name,
                      );

                      return (
                        <div
                          key={`${item.payment_method}-${item.card_id ?? "none"}`}
                          className="space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="flex min-w-0 items-center gap-2 text-slate-200">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: color }}
                              />
                              <span className="truncate">{label}</span>
                              <span className="font-mono text-[10px] text-slate-500">
                                ({item.transaction_count})
                              </span>
                            </span>
                            <span className="shrink-0 font-mono font-medium text-slate-100 tabular-nums">
                              {formatCurrencyBRL(item.total)}{" "}
                              <span className="text-[11px] text-slate-400">
                                · {item.percentage.toFixed(1)}%
                              </span>
                            </span>
                          </div>
                          <div className="bg-well h-1.5 w-full overflow-hidden rounded-full">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${width}%`,
                                backgroundColor: color,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )
            ) : breakdownItems.length === 0 ? (
              <p className="py-10 text-xs text-slate-500">
                Nenhum lançamento de{" "}
                {breakdownKind === "expense" ? "despesa" : "receita"} nos
                últimos {months} meses.
              </p>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-baseline justify-between pb-1">
                  <span className="text-xs text-slate-400">Total acumulado</span>
                  <span className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                    {formatCurrencyBRL(breakdownTotal)}
                  </span>
                </div>

                <div className="max-h-48 space-y-2.5 overflow-y-auto pr-1">
                  {breakdownItems.map((item, idx) => {
                    const color =
                      item.color ||
                      FALLBACK_COLORS[idx % FALLBACK_COLORS.length];
                    const width = Math.max(4, Math.min(100, item.percentage));

                    return (
                      <div
                        key={item.category_id ?? `uncategorized-${idx}`}
                        className="space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="flex min-w-0 items-center gap-2 text-slate-200">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: color }}
                            />
                            <span className="truncate">
                              {item.category_name}
                            </span>
                            <span className="font-mono text-[10px] text-slate-500">
                              ({item.transaction_count})
                            </span>
                          </span>
                          <span className="shrink-0 font-mono font-medium text-slate-100 tabular-nums">
                            {formatCurrencyBRL(item.total)}{" "}
                            <span className="text-[11px] text-slate-400">
                              · {item.percentage.toFixed(1)}%
                            </span>
                          </span>
                        </div>
                        <div className="bg-well h-1.5 w-full overflow-hidden rounded-full">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${width}%`,
                              backgroundColor: color,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
