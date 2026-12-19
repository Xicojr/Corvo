import { useState } from "react";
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
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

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
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  selected
                    ? "bg-amber-500 text-slate-950"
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
        <div className="space-y-2.5">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-16 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60"
            />
          ))}
        </div>
      ) : transactions.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/60 px-6 py-12 text-center">
          <Receipt className="mb-3 h-9 w-9 text-slate-500" />
          <p className="text-sm font-semibold text-slate-200">
            Nenhum lançamento encontrado.
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Use &ldquo;Novo lançamento&rdquo; para registrar sua primeira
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
              .join(" · ");
            const isConfirming = confirmingId === tx.id;

            return (
              <li
                key={tx.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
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
                    <p className="truncate text-xs text-slate-400 tabular-nums">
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
                    className={`font-mono text-sm font-bold whitespace-nowrap tabular-nums ${
                      isIncome ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {amountPrefix} {formatCurrencyBRL(tx.amount)}
                  </span>

                  {isConfirming ? (
                    <div className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 p-1">
                      <button
                        type="button"
                        disabled={deletingId === tx.id}
                        onClick={() => {
                          setConfirmingId(null);
                          onDelete(tx);
                        }}
                        className="rounded-lg bg-rose-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 transition-colors hover:bg-rose-400 disabled:opacity-40"
                      >
                        Excluir
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingId(null)}
                        className="rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-300 hover:bg-slate-800"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Remover ${tx.description}`}
                      disabled={deletingId === tx.id}
                      onClick={() => setConfirmingId(tx.id)}
                      className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-rose-400 disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
