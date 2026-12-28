import { useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Landmark,
  Repeat,
  Search,
  Trash2,
} from "lucide-react";

import {
  currentYearMonth,
  formatCurrencyBRL,
  formatDateBR,
  formatInvoiceMonthBR,
  formatInvoiceMonthShortBR,
  shiftYearMonth,
} from "../lib/formatters";
import {
  formatPaymentMethodLabel,
  PAYMENT_METHOD_META,
  PAYMENT_METHOD_ORDER,
  type FinancialCard,
  type FinancialKind,
  type PaymentMethod,
  type Transaction,
} from "../types/finance";

interface TransactionListProps {
  transactions: Transaction[];
  cards: FinancialCard[];
  loading: boolean;
  activeMonth: string | null;
  activeFilter: FinancialKind | null;
  activePaymentMethod: PaymentMethod | null;
  activeCardId: string | null;
  deletingId: string | null;
  confirmingScheduledId: string | null;
  onMonthChange: (nextMonth: string | null) => void;
  onFilterChange: (kind: FinancialKind | null) => void;
  onPaymentMethodChange: (method: PaymentMethod | null) => void;
  onCardFilterChange: (cardId: string | null) => void;
  onConfirmScheduled: (tx: Transaction) => void;
  onDelete: (tx: Transaction) => void;
}

const FILTERS: Array<{ label: string; value: FinancialKind | null }> = [
  { label: "Todos", value: null },
  { label: "Receitas", value: "income" },
  { label: "Despesas", value: "expense" },
];

export function TransactionList({
  transactions,
  cards,
  loading,
  activeMonth,
  activeFilter,
  activePaymentMethod,
  activeCardId,
  deletingId,
  confirmingScheduledId,
  onMonthChange,
  onFilterChange,
  onPaymentMethodChange,
  onCardFilterChange,
  onConfirmScheduled,
  onDelete,
}: TransactionListProps) {
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const thisMonth = currentYearMonth();

  const visibleTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return transactions;
    }
    return transactions.filter((tx) => {
      const paymentLabel = formatPaymentMethodLabel(
        tx.payment_method,
        tx.card_name,
      ).toLowerCase();
      return (
        tx.description.toLowerCase().includes(q) ||
        (tx.category_name ?? "").toLowerCase().includes(q) ||
        (tx.notes ?? "").toLowerCase().includes(q) ||
        paymentLabel.includes(q)
      );
    });
  }, [searchQuery, transactions]);

  return (
    <section aria-label="Lançamentos" className="space-y-3">
      <div className="border-hairline flex flex-col gap-3 border-b pb-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-200">
              Extrato
            </h2>
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  onMonthChange(shiftYearMonth(activeMonth ?? thisMonth, -1))
                }
                aria-label="Mês anterior"
                className="border-edge bg-well hover:bg-hover rounded-lg border p-1.5 text-slate-300 transition-colors"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[126px] text-center font-mono text-xs font-semibold text-slate-100 tabular-nums">
                {activeMonth ? formatInvoiceMonthBR(activeMonth) : "Todo o período"}
              </span>
              <button
                type="button"
                onClick={() =>
                  onMonthChange(shiftYearMonth(activeMonth ?? thisMonth, 1))
                }
                aria-label="Próximo mês"
                className="border-edge bg-well hover:bg-hover rounded-lg border p-1.5 text-slate-300 transition-colors"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              {activeMonth !== null ? (
                <button
                  type="button"
                  onClick={() => onMonthChange(null)}
                  className="text-accent hover:text-accent-hover ml-1 text-[11px] font-semibold"
                >
                  Ver tudo
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onMonthChange(thisMonth)}
                  className="text-accent hover:text-accent-hover ml-1 text-[11px] font-semibold"
                >
                  Mês atual
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-[200px] flex-1 sm:w-56 sm:flex-initial">
              <span className="sr-only">Buscar lançamento</span>
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar descrição, categoria ou cartão…"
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

        {/* Payment method & card filters */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar por meio de pagamento"
            value={activePaymentMethod ?? ""}
            onChange={(e) =>
              onPaymentMethodChange(
                (e.target.value || null) as PaymentMethod | null,
              )
            }
            className="border-edge bg-well focus:border-accent rounded-lg border px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none"
          >
            <option value="">Todos os meios</option>
            {PAYMENT_METHOD_ORDER.map((method) => (
              <option key={method} value={method}>
                {PAYMENT_METHOD_META[method].label}
              </option>
            ))}
          </select>

          {cards.length > 0 && (
            <select
              aria-label="Filtrar por cartão ou conta"
              value={activeCardId ?? ""}
              onChange={(e) => onCardFilterChange(e.target.value || null)}
              className="border-edge bg-well focus:border-accent rounded-lg border px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none"
            >
              <option value="">Todos os cartões</option>
              {cards.map((card) => (
                <option key={card.id} value={card.id}>
                  {card.name}
                  {card.is_active ? "" : " (inativo)"}
                </option>
              ))}
            </select>
          )}

          {(activePaymentMethod || activeCardId) && (
            <button
              type="button"
              onClick={() => {
                onPaymentMethodChange(null);
                onCardFilterChange(null);
              }}
              className="text-accent hover:text-accent-hover text-xs font-semibold"
            >
              Limpar filtros
            </button>
          )}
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
            const isPaused = tx.status === "paused";
            const isScheduled = tx.status === "scheduled";
            const isRecurring = Boolean(tx.recurring_entry_id);
            const amountPrefix = isIncome ? "+" : "-";
            const isConfirming = confirmingId === tx.id;

            return (
              <li
                key={tx.id}
                className={`hover:bg-hover -mx-2 flex flex-wrap items-center justify-between gap-3 rounded-lg px-2 py-3 transition-colors ${
                  isPaused ? "opacity-75" : ""
                }`}
              >
                <div className="flex min-w-0 flex-1 items-baseline gap-3">
                  <span className="w-11 shrink-0 font-mono text-xs text-slate-500 tabular-nums">
                    {formatDateBR(tx.occurred_on).slice(0, 5)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p
                        className={`truncate text-sm font-medium ${
                          isPaused
                            ? "text-slate-400 line-through"
                            : "text-slate-100"
                        }`}
                      >
                        {tx.description}
                      </p>
                      {isScheduled && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                            isIncome
                              ? "border-sky-500/35 bg-sky-500/12 text-sky-400"
                              : "border-amber-500/35 bg-amber-500/12 text-amber-400"
                          }`}
                        >
                          <Clock className="h-2.5 w-2.5" />
                          {isIncome ? "A receber" : "A pagar"}
                        </span>
                      )}
                      {isPaused && (
                        <span className="rounded-md border border-amber-500/35 bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">
                          Pausada
                        </span>
                      )}
                      {isRecurring && !isPaused && (
                        <span className="border-edge bg-well inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                          <Repeat className="h-2.5 w-2.5 text-slate-400" />
                          Recorrente
                        </span>
                      )}
                      {tx.source === "investment" && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                          <Landmark className="h-2.5 w-2.5" />
                          {isIncome ? "Resgate" : "Aporte"}
                        </span>
                      )}
                      {tx.paid_by_third_party && (
                        <span className="border-edge bg-well rounded-md border px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                          {tx.paid_by_name
                            ? `Pago por ${tx.paid_by_name}`
                            : "Pago por terceiros"}
                        </span>
                      )}
                      {tx.category_name && (
                        <span className="border-tag-edge bg-tag text-tag-fg rounded-md border px-1.5 py-0.5 text-[10px]">
                          {tx.category_name}
                        </span>
                      )}
                      <span className="border-hairline bg-well inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                        {tx.card_name && (
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor: tx.card_color ?? "#75889E",
                            }}
                          />
                        )}
                        {formatPaymentMethodLabel(
                          tx.payment_method,
                          tx.card_name,
                        )}
                      </span>
                      {tx.installment_number && tx.installment_total && (
                        <span className="border-edge bg-well rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-300 tabular-nums">
                          {tx.installment_number}/{tx.installment_total}
                        </span>
                      )}
                      {tx.payment_method === "credit_card" &&
                        tx.invoice_month && (
                          <span className="border-hairline bg-well rounded-md border px-1.5 py-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                            Fat. {formatInvoiceMonthShortBR(tx.invoice_month)}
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

                <div className="flex shrink-0 items-center gap-2">
                  {isScheduled && (
                    <button
                      type="button"
                      disabled={confirmingScheduledId === tx.id}
                      onClick={() => onConfirmScheduled(tx)}
                      className="border-edge bg-well hover:bg-hover inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold text-emerald-400 transition-colors disabled:opacity-40"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {confirmingScheduledId === tx.id
                        ? "Confirmando…"
                        : isIncome
                          ? "Recebido"
                          : "Pago"}
                    </button>
                  )}

                  <span
                    className={`font-mono text-sm font-semibold whitespace-nowrap tabular-nums ${
                      isPaused
                        ? "text-slate-500 line-through"
                        : isScheduled
                          ? "text-slate-300"
                          : tx.source === "investment"
                            ? "text-sky-300"
                            : isIncome
                              ? "text-emerald-400"
                              : "text-rose-400"
                    }`}
                  >
                    {isPaused ? "" : amountPrefix}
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
                      onClick={() => {
                        if (isRecurring) {
                          onDelete(tx);
                        } else {
                          setConfirmingId(tx.id);
                        }
                      }}
                      aria-label={`Remover lançamento ${tx.description}`}
                      title={
                        isRecurring
                          ? "Opções da assinatura/recorrência"
                          : "Remover lançamento"
                      }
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
