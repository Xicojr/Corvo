import { formatCurrencyBRL, toNumericAmount } from "../lib/formatters";
import type { FinancialSummary } from "../types/finance";

interface SummaryCardsProps {
  summary: FinancialSummary;
}

export function SummaryCards({ summary }: SummaryCardsProps) {
  const income = toNumericAmount(summary.total_income);
  const expense = toNumericAmount(summary.total_expense);
  const balance = toNumericAmount(summary.balance);
  const balancePositive = balance >= 0;
  const committedPct =
    income > 0 ? Math.min(999, Math.round((expense / income) * 100)) : null;

  return (
    <section
      aria-label="Resumo financeiro"
      className="grid grid-cols-1 divide-y divide-[#212E28] border-y border-[#212E28] sm:grid-cols-3 sm:divide-x sm:divide-y-0"
    >
      <div className="py-4 sm:pr-6">
        <p className="text-xs font-medium text-slate-400">Receitas</p>
        <p className="mt-1.5 font-mono text-xl font-semibold text-emerald-400 tabular-nums sm:text-2xl">
          +{formatCurrencyBRL(summary.total_income)}
        </p>
        <p className="mt-1 text-[11px] text-slate-500">
          Entradas acumuladas no filtro
        </p>
      </div>

      <div className="py-4 sm:px-6">
        <p className="text-xs font-medium text-slate-400">Despesas</p>
        <p className="mt-1.5 font-mono text-xl font-semibold text-rose-400 tabular-nums sm:text-2xl">
          -{formatCurrencyBRL(summary.total_expense)}
        </p>
        <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
          {committedPct !== null
            ? `${committedPct}% das receitas comprometidas`
            : "Saídas acumuladas no filtro"}
        </p>
      </div>

      <div className="py-4 sm:pl-6">
        <p className="text-xs font-medium text-slate-400">Saldo líquido</p>
        <p
          className={`mt-1.5 font-mono text-xl font-semibold tabular-nums sm:text-2xl ${
            balancePositive ? "text-slate-50" : "text-rose-400"
          }`}
        >
          {balancePositive ? "+" : ""}
          {formatCurrencyBRL(summary.balance)}
        </p>
        <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
          {summary.transaction_count} lançamento(s) registrado(s)
        </p>
      </div>
    </section>
  );
}
