import { formatCurrencyBRL, toNumericAmount } from "../lib/formatters";
import type { FinancialSummary } from "../types/finance";

interface SummaryCardsProps {
  summary: FinancialSummary;
}

export function SummaryCards({ summary }: SummaryCardsProps) {
  const balancePositive = toNumericAmount(summary.balance) >= 0;

  return (
    <section
      aria-label="Resumo financeiro"
      className="grid grid-cols-1 divide-y divide-[#212E28] border-y border-[#212E28] sm:grid-cols-3 sm:divide-x sm:divide-y-0"
    >
      <div className="py-3.5 sm:pr-5">
        <p className="text-xs text-slate-400">Receitas</p>
        <p className="mt-1 font-mono text-lg font-semibold text-emerald-400 tabular-nums">
          +{formatCurrencyBRL(summary.total_income)}
        </p>
      </div>

      <div className="py-3.5 sm:px-5">
        <p className="text-xs text-slate-400">Despesas</p>
        <p className="mt-1 font-mono text-lg font-semibold text-rose-400 tabular-nums">
          -{formatCurrencyBRL(summary.total_expense)}
        </p>
      </div>

      <div className="py-3.5 sm:pl-5">
        <p className="text-xs text-slate-400">
          Saldo ({summary.transaction_count} lanç.)
        </p>
        <p
          className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
            balancePositive ? "text-slate-50" : "text-rose-400"
          }`}
        >
          {balancePositive ? "+" : ""}
          {formatCurrencyBRL(summary.balance)}
        </p>
      </div>
    </section>
  );
}
