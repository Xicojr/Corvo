import { useMemo, useState } from "react";
import { Search, Trash2 } from "lucide-react";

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
  const [searchQuery, setSearchQuery] = useState("");

  const visibleTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return transactions;
    }
    return transactions.filter(
      (tx) =>
        tx.description.toLowerCase().includes(q) ||
        (tx.category_name ?? "").toLowerCase().includes(q) ||
        (tx.notes ?? "").toLowerCase().includes(q),
    );
  }, [searchQuery, transactions]);

  return (
    <section aria-label="Lançamentos" className="space-y-3">
      <div className="border-hairline flex flex-col gap-3 border-b pb-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-sm font-semibold text-slate-200">
          Histórico de lançamentos
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-[200px] flex-1 sm:w-56 sm:flex-initial">
            <span className="sr-only">Buscar lançamento</span>
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrar descrição ou categoria…"
              className="focus:border-accent border-edge bg-well w-full rounded-lg border py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
          </label>

          <div className="bg-cover border-edge inline-flex items-center gap-0.5 rounded-lg border p-0.5">
            {FILTERS.map((item) => {
              const selected = activeFilter === item.value;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onFilterChange(item.value)}
                  className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                    selected
                      ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                      : "border border-transparent text-slate-400 hover:text-slate-100"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="space-y-2 pt-2">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="bg-well h-12 animate-pulse rounded-lg"
            />
          ))}
        </div>
      ) : visibleTransactions.length === 0 ? (
        <p className="py-10 text-center text-xs text-slate-500">
          {transactions.length === 0
            ? "Nenhum lançamento encontrado neste filtro."
            : "Nenhum lançamento corresponde à busca."}
        </p>
      ) : (
        <ul className="divide-hairline divide-y">
          {visibleTransactions.map((tx) => {
            const isIncome = tx.kind === "income";
            const amountPrefix = isIncome ? "+" : "-";
            const isConfirming = confirmingId === tx.id;

            return (
              <li
                key={tx.id}
                className="hover:bg-hover -mx-2 flex flex-wrap items-center justify-between gap-3 rounded-lg px-2 py-3 transition-colors"
              >
                <div className="flex min-w-0 flex-1 items-baseline gap-3">
                  <span className="w-11 shrink-0 font-mono text-xs text-slate-500 tabular-nums">
                    {formatDateBR(tx.occurred_on).slice(0, 5)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <p className="truncate text-sm font-medium text-slate-100">
                        {tx.description}
                      </p>
                      {tx.category_name && (
                        <span className="border-tag-edge bg-tag text-tag-fg rounded-md border px-1.5 py-0.5 text-[10px]">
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
                        className="rounded-md bg-rose-500 px-2 py-1 text-[11px] font-semibold text-white transition-colors hover:opacity-90 disabled:opacity-40"
                      >
                        Excluir
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingId(null)}
                        className="hover:bg-hover rounded-md px-2 py-1 text-[11px] text-slate-300"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={deletingId === tx.id}
                      onClick={() => setConfirmingId(tx.id)}
                      aria-label={`Remover lançamento ${tx.description}`}
                      title="Remover lançamento"
                      className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-40"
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
