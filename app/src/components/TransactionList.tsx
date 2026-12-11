import { ArrowDownLeft, ArrowUpRight, Receipt, Trash2 } from "lucide-react";

import { formatCurrencyBRL, formatDateBR } from "../lib/formatters";
import type { FinancialKind, Transaction } from "../types/finance";

interface TransactionListProps {
  transactions: Transaction[];
  loading: boolean;
  activeFilter: FinancialKind | null;
  deletingId: string | null;
  onFilterChange: (kind: FinancialKind | null) => void;
  onDelete: (tx: Transaction) => void;
}

const FILTERS: Array<{ label: string; value: FinancialKind | null }> = [
  { label: "Todos", value: null },
  { label: "Receitas", value: "income" },
  { label: "Despesas", value: "expense" },
];

export function TransactionList({
  transactions,
  loading,
  activeFilter,
  deletingId,
  onFilterChange,
  onDelete,
}: TransactionListProps) {
  return (
    <section aria-label="Lançamentos" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-100">Lançamentos</h2>
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((item) => {
            const selected = activeFilter === item.value;
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => onFilterChange(item.value)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  selected
                    ? "bg-emerald-500 text-slate-950"
                    : "border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/60 py-14">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-700 border-t-emerald-400" />
        </div>
      ) : transactions.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/60 px-6 py-12 text-center">
          <Receipt className="mb-3 h-9 w-9 text-slate-500" />
          <p className="text-sm font-semibold text-slate-200">
            Nenhum lançamento encontrado.
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Toque em &ldquo;Novo lançamento&rdquo; para registrar sua primeira
            receita ou despesa.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-800 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80">
          {transactions.map((tx) => {
            const isIncome = tx.kind === "income";
            const Icon = isIncome ? ArrowUpRight : ArrowDownLeft;
            const amountPrefix = isIncome ? "+" : "-";
            const subtitle = [
              formatDateBR(tx.occurred_on),
              tx.category_name,
            ]
              .filter(Boolean)
              .join(" • ");

            return (
              <li
                key={tx.id}
                className="flex items-center justify-between gap-3 px-4 py-3.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                      isIncome
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-rose-500/15 text-rose-400"
                    }`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-100">
                      {tx.description}
                    </p>
                    <p className="truncate text-xs text-slate-400">
                      {subtitle}
                    </p>
                    {tx.notes && (
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {tx.notes}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`text-sm font-bold whitespace-nowrap ${
                      isIncome ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {amountPrefix} {formatCurrencyBRL(tx.amount)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remover ${tx.description}`}
                    disabled={deletingId === tx.id}
                    onClick={() => onDelete(tx)}
                    className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-rose-400 disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
