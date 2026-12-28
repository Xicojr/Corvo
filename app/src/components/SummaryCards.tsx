import { formatCurrencyBRL, toNumericAmount } from "../lib/formatters";
import type { FinancialSummary } from "../types/finance";

interface SummaryCardsProps {
  summary: FinancialSummary;
}

export function SummaryCards({ summary }: SummaryCardsProps) {
  const income = toNumericAmount(summary.total_income);
  const expense = toNumericAmount(summary.total_expense);
  const balance = toNumericAmount(summary.balance);
  const scheduledIncome = toNumericAmount(summary.scheduled_income ?? 0);
  const scheduledExpense = toNumericAmount(summary.scheduled_expense ?? 0);
  const scheduledCount = summary.scheduled_count ?? 0;
  const invContributions = toNumericAmount(
    summary.investment_contributions ?? 0,
  );
  const invRedemptions = toNumericAmount(summary.investment_redemptions ?? 0);
  const accountBalances = summary.account_balances ?? [];
  const projectedBalance = balance + scheduledIncome - scheduledExpense;
  const balancePositive = balance >= 0;
  const committedPct =
    income > 0 ? Math.min(999, Math.round((expense / income) * 100)) : null;

  return (
    <section
      aria-label="Resumo financeiro"
      className="divide-hairline border-hairline grid grid-cols-1 divide-y border-y sm:grid-cols-3 sm:divide-x sm:divide-y-0"
    >
      <div className="py-4 sm:pr-6">
        <p className="text-xs font-medium text-slate-400">Receitas</p>
        <p className="mt-1.5 font-mono text-xl font-semibold text-emerald-400 tabular-nums sm:text-2xl">
          +{formatCurrencyBRL(summary.total_income)}
        </p>
        <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
          {invRedemptions > 0
            ? `+${formatCurrencyBRL(invRedemptions)} resgatado de investimentos`
            : scheduledIncome > 0
              ? `+${formatCurrencyBRL(scheduledIncome)} a receber`
              : "Entradas realizadas no filtro"}
        </p>
      </div>

      <div className="py-4 sm:px-6">
        <p className="text-xs font-medium text-slate-400">Despesas</p>
        <p className="mt-1.5 font-mono text-xl font-semibold text-rose-400 tabular-nums sm:text-2xl">
          -{formatCurrencyBRL(summary.total_expense)}
        </p>
        <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
          {invContributions > 0
            ? `-${formatCurrencyBRL(invContributions)} aportado em investimentos`
            : scheduledExpense > 0
              ? `-${formatCurrencyBRL(scheduledExpense)} a pagar`
              : committedPct !== null
                ? `${committedPct}% das receitas comprometidas`
                : "Saídas realizadas no filtro"}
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
          {scheduledCount > 0
            ? `Previsto c/ futuros: ${projectedBalance >= 0 ? "+" : ""}${formatCurrencyBRL(projectedBalance)}`
            : `${summary.transaction_count} lançamento(s) efetivado(s)`}
        </p>
      </div>

      {accountBalances.length > 0 && (
        <div className="border-hairline col-span-full flex flex-wrap items-center gap-2 border-t py-3">
          <span className="text-[11px] font-medium text-slate-500">
            Saldo por conta:
          </span>
          {accountBalances.map((acc) => {
            const val = toNumericAmount(acc.balance);
            return (
              <span
                key={acc.card_id}
                className="border-hairline bg-well inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs"
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: acc.color ?? "#75889E" }}
                />
                <span className="font-medium text-slate-300">{acc.name}</span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    val >= 0 ? "text-slate-100" : "text-rose-400"
                  }`}
                >
                  {formatCurrencyBRL(val)}
                </span>
              </span>
            );
          })}
        </div>
      )}
    </section>
  );
}
