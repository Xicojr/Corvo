import { ArrowDownLeft, ArrowUpRight, Wallet } from "lucide-react";

import { formatCurrencyBRL, toNumericAmount } from "../lib/formatters";
import type { FinancialSummary } from "../types/finance";

interface SummaryCardsProps {
  summary: FinancialSummary;
}

export function SummaryCards({ summary }: SummaryCardsProps) {
  const balancePositive = toNumericAmount(summary.balance) >= 0;

  const cards = [
    {
      label: "Receitas",
      value: formatCurrencyBRL(summary.total_income),
      icon: ArrowUpRight,
      accentClass: "text-emerald-400",
      badgeClass: "bg-emerald-500/15 text-emerald-400",
    },
    {
      label: "Despesas",
      value: formatCurrencyBRL(summary.total_expense),
      icon: ArrowDownLeft,
      accentClass: "text-rose-400",
      badgeClass: "bg-rose-500/15 text-rose-400",
    },
    {
      label: `Saldo (${summary.transaction_count} lanç.)`,
      value: formatCurrencyBRL(summary.balance),
      icon: Wallet,
      accentClass: balancePositive ? "text-emerald-300" : "text-rose-400",
      badgeClass: balancePositive
        ? "bg-emerald-500/15 text-emerald-300"
        : "bg-rose-500/15 text-rose-400",
    },
  ];

  return (
    <section
      aria-label="Resumo financeiro"
      className="grid grid-cols-1 gap-3 sm:grid-cols-3"
    >
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.label}
            className="flex items-center gap-3.5 rounded-2xl border border-slate-800 bg-slate-900/80 p-4"
          >
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${card.badgeClass}`}
            >
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-slate-400">
                {card.label}
              </p>
              <p
                className={`truncate font-mono text-lg font-bold tabular-nums ${card.accentClass}`}
              >
                {card.value}
              </p>
            </div>
          </div>
        );
      })}
    </section>
  );
}
