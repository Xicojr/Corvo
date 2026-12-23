import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CreditCard,
  Repeat,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";

import {
  currentYearMonth,
  formatCurrencyBRL,
  formatDateBR,
  formatInvoiceMonthBR,
  shiftYearMonth,
  toNumericAmount,
} from "../lib/formatters";
import {
  INVOICE_STATUS_META,
  type CardInvoice,
  type CardInvoicesOverview,
  type Transaction,
} from "../types/finance";

interface InvoicesViewProps {
  overview: CardInvoicesOverview | null;
  month: string;
  loading: boolean;
  busyCardId: string | null;
  deletingTxId: string | null;
  onMonthChange: (nextMonth: string) => void;
  onPayInvoice: (invoice: CardInvoice) => Promise<void>;
  onReopenInvoice: (invoice: CardInvoice) => Promise<void>;
  onDeleteTransaction: (tx: Transaction) => void;
  onOpenCards: () => void;
  onOpenNewTransaction: () => void;
}

export function InvoicesView({
  overview,
  month,
  loading,
  busyCardId,
  deletingTxId,
  onMonthChange,
  onPayInvoice,
  onReopenInvoice,
  onDeleteTransaction,
  onOpenCards,
  onOpenNewTransaction,
}: InvoicesViewProps) {
  const [collapsedCardIds, setCollapsedCardIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [confirmingTxId, setConfirmingTxId] = useState<string | null>(null);

  const thisMonth = currentYearMonth();
  const isCurrentMonth = month === thisMonth;
  const invoices = overview?.invoices ?? [];
  const summary = overview?.summary;

  const toggleCollapse = (cardId: string) => {
    setCollapsedCardIds((prev) => {
      const next = new Set(prev);
      if (next.has(cardId)) {
        next.delete(cardId);
      } else {
        next.add(cardId);
      }
      return next;
    });
  };

  const totalAmount = summary ? toNumericAmount(summary.total_amount) : 0;
  const pendingAmount = summary ? toNumericAmount(summary.pending_amount) : 0;
  const paidAmount = summary ? toNumericAmount(summary.paid_amount) : 0;
  const pendingCount = summary
    ? summary.open_count + summary.closed_count + summary.overdue_count
    : 0;

  return (
    <section aria-label="Faturas dos cartões" className="space-y-6">
      {/* 1. Month Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => onMonthChange(shiftYearMonth(month, -1))}
            aria-label="Mês anterior"
            className="border-edge bg-well hover:bg-hover inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Mês anterior</span>
          </button>

          <span className="min-w-[148px] px-3 text-center font-mono text-sm font-bold text-slate-50 tabular-nums">
            {formatInvoiceMonthBR(month)}
          </span>

          <button
            type="button"
            onClick={() => onMonthChange(shiftYearMonth(month, 1))}
            aria-label="Próximo mês"
            className="border-edge bg-well hover:bg-hover inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors"
          >
            <span className="hidden sm:inline">Próximo mês</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>

          {!isCurrentMonth && (
            <button
              type="button"
              onClick={() => onMonthChange(thisMonth)}
              className="text-accent hover:text-accent-hover ml-2 text-xs font-semibold"
            >
              Mês atual
            </button>
          )}
        </div>

        <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          Dar baixa na fatura não duplica despesas nas análises.
        </p>
      </div>

      {/* 2. Flat Editorial Summary Strip */}
      <div className="border-hairline divide-hairline grid grid-cols-1 divide-y border-y sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="py-4 sm:pr-6">
          <p className="text-xs font-medium text-slate-400">Total das faturas</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-slate-50 tabular-nums sm:text-2xl">
            {formatCurrencyBRL(totalAmount)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
            {invoices.length} cartão(ões) em {formatInvoiceMonthBR(month)}
          </p>
        </div>

        <div className="py-4 sm:px-6">
          <p className="text-xs font-medium text-slate-400">
            Em aberto / Fechadas
          </p>
          <p
            className={`mt-1.5 font-mono text-xl font-semibold tabular-nums sm:text-2xl ${
              summary && summary.overdue_count > 0
                ? "text-rose-400"
                : pendingAmount > 0
                  ? "text-accent"
                  : "text-slate-300"
            }`}
          >
            {formatCurrencyBRL(pendingAmount)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
            {pendingCount} pendente(s)
            {summary && summary.overdue_count > 0
              ? ` · ${summary.overdue_count} vencida(s)`
              : ""}
          </p>
        </div>

        <div className="py-4 sm:pl-6">
          <p className="text-xs font-medium text-slate-400">Pagas</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-emerald-400 tabular-nums sm:text-2xl">
            {formatCurrencyBRL(paidAmount)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
            {summary?.paid_count ?? 0} fatura(s) baixada(s)
          </p>
        </div>
      </div>

      {/* 3. Per-Card Invoice Sections */}
      {loading && !overview ? (
        <div className="space-y-3">
          {[0, 1].map((idx) => (
            <div key={idx} className="bg-well h-28 animate-pulse rounded-lg" />
          ))}
        </div>
      ) : invoices.length === 0 ? (
        <div className="border-hairline border-b py-12 text-center">
          <CreditCard className="mx-auto h-7 w-7 text-slate-500" />
          <p className="mt-3 text-sm font-semibold text-slate-200">
            Nenhum cartão cadastrado para controlar faturas
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Cadastre apenas apelido, dia de fechamento e vencimento (sem número
            nem CVV).
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <button
              type="button"
              onClick={onOpenCards}
              className="bg-brand hover:bg-brand-hover text-brand-fg rounded-lg px-4 py-2 text-xs font-bold transition-colors"
            >
              Cadastrar cartão
            </button>
          </div>
        </div>
      ) : (
        <div className="divide-hairline divide-y">
          {invoices.map((invoice) => {
            const { card, items, status, payment } = invoice;
            const statusMeta = INVOICE_STATUS_META[status];
            const cardTotal = toNumericAmount(invoice.total_amount);
            const committed = toNumericAmount(invoice.committed_amount);
            const limitValue =
              card.credit_limit !== null
                ? toNumericAmount(card.credit_limit)
                : null;
            const limitPct = invoice.limit_usage_percent;
            const isBusy = busyCardId === card.id;
            const isCollapsed = collapsedCardIds.has(card.id);
            const barPct =
              limitPct !== null ? Math.min(100, Math.max(0, limitPct)) : 0;
            const barColorClass =
              limitPct !== null && limitPct >= 100
                ? "bg-rose-400"
                : limitPct !== null && limitPct >= 80
                  ? "bg-accent"
                  : "bg-emerald-400";

            return (
              <article
                key={card.id}
                aria-label={`Fatura ${card.name}`}
                className="space-y-4 py-5 first:pt-2"
              >
                {/* Card Header Row */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span
                        className="h-3 w-3 shrink-0 rounded-full"
                        style={{ backgroundColor: card.color ?? "#75889E" }}
                      />
                      <h2 className="text-base font-bold text-slate-50">
                        {card.name}
                      </h2>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}
                      >
                        {statusMeta.label}
                      </span>
                      {!card.is_active && (
                        <span className="border-edge bg-well rounded-md border px-1.5 py-0.5 text-[10px] text-slate-400">
                          Inativo
                        </span>
                      )}
                    </div>

                    <p className="font-mono text-xs text-slate-400 tabular-nums">
                      Fecha {formatDateBR(invoice.closing_date).slice(0, 5)} ·
                      Vence {formatDateBR(invoice.due_date).slice(0, 5)} ·{" "}
                      {invoice.transaction_count} item(ns)
                      {payment
                        ? ` · Paga em ${formatDateBR(payment.paid_at).slice(0, 5)}`
                        : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 sm:justify-end">
                    <div className="text-left sm:text-right">
                      <p className="font-mono text-xl font-bold text-slate-50 tabular-nums">
                        {formatCurrencyBRL(cardTotal)}
                      </p>
                      {payment &&
                        Math.abs(
                          toNumericAmount(payment.paid_amount) - cardTotal,
                        ) >= 0.01 && (
                          <p className="font-mono text-[11px] text-emerald-400 tabular-nums">
                            Baixado: {formatCurrencyBRL(payment.paid_amount)}
                          </p>
                        )}
                    </div>

                    {status === "paid" ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void onReopenInvoice(invoice)}
                        className="border-edge hover:bg-hover inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {isBusy ? "Reabrindo…" : "Reabrir fatura"}
                      </button>
                    ) : cardTotal > 0 ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void onPayInvoice(invoice)}
                        className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {isBusy ? "Salvando…" : "Marcar como paga"}
                      </button>
                    ) : (
                      <span className="border-hairline bg-well rounded-lg border px-3 py-1.5 text-xs text-slate-500">
                        Sem gastos
                      </span>
                    )}
                  </div>
                </div>

                {/* Informative Credit Limit Usage Bar */}
                {limitValue !== null && limitPct !== null && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-400">
                        Limite comprometido (faturas não pagas)
                      </span>
                      <span className="font-mono text-slate-200 tabular-nums">
                        {formatCurrencyBRL(committed)} /{" "}
                        {formatCurrencyBRL(limitValue)}{" "}
                        <span className="text-slate-400">
                          ({limitPct.toFixed(1).replace(".", ",")}%)
                        </span>
                      </span>
                    </div>
                    <div className="bg-well h-1.5 w-full overflow-hidden rounded-full">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${barColorClass}`}
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Items List */}
                {items.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Nenhum lançamento no crédito nesta competência.{" "}
                    <button
                      type="button"
                      onClick={onOpenNewTransaction}
                      className="text-accent hover:text-accent-hover font-semibold underline"
                    >
                      Registrar compra
                    </button>
                  </p>
                ) : (
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => toggleCollapse(card.id)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 transition-colors hover:text-slate-200"
                    >
                      {isCollapsed ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronUp className="h-3.5 w-3.5" />
                      )}
                      {isCollapsed
                        ? `Mostrar ${items.length} lançamento(s)`
                        : `Ocultar lançamentos (${items.length})`}
                    </button>

                    {!isCollapsed && (
                      <ul className="divide-hairline border-hairline divide-y border-t pt-1">
                        {items.map((tx) => {
                          const isConfirming = confirmingTxId === tx.id;
                          const isPaused = tx.status === "paused";
                          const isRecurring = Boolean(tx.recurring_entry_id);
                          return (
                            <li
                              key={tx.id}
                              className={`hover:bg-hover -mx-2 flex flex-wrap items-center justify-between gap-3 rounded-lg px-2 py-2.5 transition-colors ${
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
                                    {tx.installment_number &&
                                      tx.installment_total && (
                                        <span className="border-edge bg-well rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-300 tabular-nums">
                                          {tx.installment_number}/
                                          {tx.installment_total}
                                        </span>
                                      )}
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

                              <div className="flex shrink-0 items-center gap-2">
                                <span
                                  className={`font-mono text-sm font-semibold whitespace-nowrap tabular-nums ${
                                    isPaused
                                      ? "text-slate-500 line-through"
                                      : "text-rose-400"
                                  }`}
                                >
                                  {isPaused ? "" : "-"}
                                  {formatCurrencyBRL(tx.amount)}
                                </span>

                                {isConfirming ? (
                                  <div className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 p-0.5">
                                    <button
                                      type="button"
                                      disabled={deletingTxId === tx.id}
                                      onClick={() => {
                                        setConfirmingTxId(null);
                                        onDeleteTransaction(tx);
                                      }}
                                      className="rounded-md bg-rose-500 px-2 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-40"
                                    >
                                      Excluir
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmingTxId(null)}
                                      className="hover:bg-hover rounded-md px-2 py-1 text-[11px] text-slate-300"
                                    >
                                      Cancelar
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={deletingTxId === tx.id}
                                    onClick={() => {
                                      if (isRecurring) {
                                        onDeleteTransaction(tx);
                                      } else {
                                        setConfirmingTxId(tx.id);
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
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
