import { useState } from "react";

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
  "#7BC49A",
  "#82B3AD",
  "#C8A86E",
  "#D97B73",
  "#94A89B",
  "#A9927D",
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
        <h2 className="text-xs font-semibold text-slate-400">
          Evolução & distribuição ({months} meses)
        </h2>

        <div className="bg-cover inline-flex items-center gap-0.5 rounded-lg border border-slate-800 p-0.5">
          {[3, 6, 12].map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => onMonthsChange(option)}
              className={`rounded-md px-2.5 py-1 font-mono text-xs font-semibold transition-colors ${
                months === option
                  ? "bg-pine-600 text-[#F2F7F4]"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {option}m
            </button>
          ))}
        </div>
      </div>

      {loading && !analytics ? (
        <div className="grid gap-8 lg:grid-cols-2">
          <div className="h-52 animate-pulse rounded-lg bg-slate-900/60" />
          <div className="h-52 animate-pulse rounded-lg bg-slate-900/60" />
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-2">
          {/* Open Monthly Comparison Chart (no outer card box) */}
          <div>
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#212E28] pb-2">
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
                        <div className="flex h-32 w-full items-end justify-center gap-1 border-b border-[#212E28] px-0.5 pb-1">
                          <div
                            title={`Receitas (${formatMonthLabel(point.month)}): ${formatCurrencyBRL(income)}`}
                            className={`w-full max-w-[14px] rounded-t-sm transition-all ${
                              income > 0 ? "bg-emerald-400/85" : "bg-slate-800"
                            }`}
                            style={{ height: `${incomeHeight}%` }}
                          />
                          <div
                            title={`Despesas (${formatMonthLabel(point.month)}): ${formatCurrencyBRL(expense)}`}
                            className={`w-full max-w-[14px] rounded-t-sm transition-all ${
                              expense > 0 ? "bg-rose-400/85" : "bg-slate-800"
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

          {/* Open Category Breakdown (no outer card box) */}
          <div>
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#212E28] pb-2">
              <h3 className="text-xs font-medium text-slate-300">
                Por categoria
              </h3>

              <div className="bg-cover inline-flex items-center gap-0.5 rounded-md border border-slate-800 p-0.5">
                <button
                  type="button"
                  onClick={() => setBreakdownKind("expense")}
                  className={`rounded px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                    breakdownKind === "expense"
                      ? "bg-[#261B1A] text-rose-300"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Despesas
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownKind("income")}
                  className={`rounded px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                    breakdownKind === "income"
                      ? "bg-pine-600 text-[#F2F7F4]"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Receitas
                </button>
              </div>
            </div>

            {breakdownItems.length === 0 ? (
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
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0E1412]">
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
