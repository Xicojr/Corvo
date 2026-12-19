import { useState } from "react";
import { BarChart3, PieChart } from "lucide-react";

import { formatCurrencyBRL } from "../lib/formatters";
import type { FinanceAnalytics, FinancialKind } from "../types/finance";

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
  "#10B981",
  "#38BDF8",
  "#F59E0B",
  "#F43F5E",
  "#A855F7",
  "#EC4899",
  "#14B8A6",
  "#6366F1",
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

  const breakdownTotal = breakdownItems.reduce(
    (sum, item) => sum + Number(item.total),
    0,
  );

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-100">
            Análise do período
          </h2>
          <p className="text-xs text-slate-400">
            Comparativo mensal e distribuição por categoria
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1">
          {[3, 6, 12].map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => onMonthsChange(option)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                months === option
                  ? "bg-slate-800 text-slate-100"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {option}m
            </button>
          ))}
        </div>
      </div>

      {loading && !analytics ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="h-64 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60" />
          <div className="h-64 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60" />
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Monthly Comparison Bar Chart */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-emerald-400" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Comparativo mensal
                </h3>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  Receitas
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-rose-400" />
                  Despesas
                </span>
              </div>
            </div>

            {trend.length === 0 ? (
              <p className="py-12 text-center text-xs text-slate-500">
                Sem movimentações no período selecionado.
              </p>
            ) : (
              <div className="overflow-x-auto pb-1">
                <div
                  className="grid min-w-[280px] items-end gap-2"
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
                        <div className="flex h-36 w-full items-end justify-center gap-1 border-b border-slate-800/80 px-0.5 pb-1">
                          <div
                            title={`Receitas (${formatMonthLabel(point.month)}): ${formatCurrencyBRL(income)}`}
                            className={`w-full max-w-[16px] rounded-t-md transition-all ${
                              income > 0 ? "bg-emerald-400/90" : "bg-slate-800"
                            }`}
                            style={{ height: `${incomeHeight}%` }}
                          />
                          <div
                            title={`Despesas (${formatMonthLabel(point.month)}): ${formatCurrencyBRL(expense)}`}
                            className={`w-full max-w-[16px] rounded-t-md transition-all ${
                              expense > 0 ? "bg-rose-400/90" : "bg-slate-800"
                            }`}
                            style={{ height: `${expenseHeight}%` }}
                          />
                        </div>
                        <span className="text-[10px] font-medium text-slate-400">
                          {formatMonthLabel(point.month)}
                        </span>
                        <span
                          className={`text-[10px] font-semibold ${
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

          {/* Category Breakdown Chart */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PieChart className="h-4 w-4 text-sky-400" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Por categoria ({months}m)
                </h3>
              </div>

              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-0.5">
                <button
                  type="button"
                  onClick={() => setBreakdownKind("expense")}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                    breakdownKind === "expense"
                      ? "bg-rose-500/20 text-rose-200"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Despesas
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownKind("income")}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                    breakdownKind === "income"
                      ? "bg-emerald-500/20 text-emerald-200"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Receitas
                </button>
              </div>
            </div>

            {breakdownItems.length === 0 ? (
              <p className="py-12 text-center text-xs text-slate-500">
                Nenhum lançamento de{" "}
                {breakdownKind === "expense" ? "despesa" : "receita"} nos
                últimos {months} meses.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="flex items-baseline justify-between border-b border-slate-800/80 pb-2">
                  <span className="text-xs text-slate-400">Total no período</span>
                  <span className="font-mono text-sm font-bold text-slate-100 tabular-nums">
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
                          <span className="flex min-w-0 items-center gap-2 font-medium text-slate-200">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: color }}
                            />
                            <span className="truncate">
                              {item.category_name}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              ({item.transaction_count})
                            </span>
                          </span>
                          <span className="shrink-0 font-mono font-semibold text-slate-100 tabular-nums">
                            {formatCurrencyBRL(item.total)}{" "}
                            <span className="text-[11px] font-normal text-slate-400">
                              · {item.percentage.toFixed(1)}%
                            </span>
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-950">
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
