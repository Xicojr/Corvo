import { useState } from "react";
import { Trash2 } from "lucide-react";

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
    <section aria-label="Lançamentos" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#212E28] pb-2.5">
        <h2 className="text-xs font-semibold text-slate-400">
          Histórico de lançamentos
        </h2>
        <div className="bg-cover inline-flex items-center gap-0.5 rounded-lg border border-slate-800 p-0.5">
          {FILTERS.map((item) => {
            const selected = activeFilter === item.value;
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => onFilterChange(item.value)}
                className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                  selected
                    ? "bg-pine-600 text-[#F2F7F4]"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="space-y-2 pt-2">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-11 animate-pulse rounded-lg bg-slate-900/60"
            />
          ))}
        </div>
      ) : transactions.length === 0 ? (
        <p className="py-10 text-center text-xs text-slate-500">
          Nenhum lançamento encontrado neste filtro.
        </p>
      ) : (
        <ul className="divide-y divide-[#1D2823]">
          {transactions.map((tx) => {
            const isIncome = tx.kind === "income";
            const amountPrefix = isIncome ? "+" : "-";
            const isConfirming = confirmingId === tx.id;

            return (
              <li
                key={tx.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 transition-colors hover:bg-[#18221E]/60"
              >
                <div className="flex min-w-0 flex-1 items-baseline gap-3">
                  <span className="shrink-0 font-mono text-xs text-slate-500 tabular-nums">
                    {formatDateBR(tx.occurred_on).slice(0, 5)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <p className="truncate text-sm font-medium text-slate-100">
                        {tx.description}
                      </p>
                      {tx.category_name && (
                        <span className="rounded-md border border-[#273830] bg-[#18221E] px-1.5 py-0.5 text-[10px] text-[#A4BDB2]">
                          {tx.category_name}
                        </span>
                      )}
                    </div>
                    {tx.notes && (
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {tx.notes}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  <span
                    className={`font-mono text-sm font-semibold whitespace-nowrap tabular-nums ${
                      isIncome ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {amountPrefix}
                    {formatCurrencyBRL(tx.amount)}
                  </span>

                  {isConfirming ? (
                    <div className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 p-0.5">
                      <button
                        type="button"
                        disabled={deletingId === tx.id}
                        onClick={() => {
                          setConfirmingId(null);
                          onDelete(tx);
                        }}
                        className="rounded-md bg-rose-500 px-2 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-rose-400 disabled:opacity-40"
                      >
                        Excluir
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingId(null)}
                        className="rounded-md px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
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
                      className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-[#1D2823] hover:text-rose-400 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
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
