import { useMemo, useState } from "react";
import {
  AlertCircle,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Trash2,
  Zap,
} from "lucide-react";

import {
  currentYearMonth,
  formatCurrencyBRL,
  formatDateBR,
  formatInvoiceMonthBR,
  formatInvoiceMonthShortBR,
  parsePtBrAmount,
  shiftYearMonth,
  toNumericAmount,
} from "../lib/formatters";
import {
  formatPaymentMethodLabel,
  type RecurringBillRegisterPayload,
  type RecurringEntry,
  type RecurringMonthItem,
  type RecurringOverview,
} from "../types/finance";

type RecurringFilter =
  | "all"
  | "fixed"
  | "variable"
  | "notifications"
  | "paused";

interface RecurringViewProps {
  overview: RecurringOverview | null;
  month: string;
  loading: boolean;
  onMonthChange: (nextMonth: string) => void;
  onOpenNew: () => void;
  onEdit: (entry: RecurringEntry) => void;
  onTogglePauseEntry: (entry: RecurringEntry) => Promise<void>;
  onDeleteEntry: (entry: RecurringEntry) => Promise<void>;
  onRegisterBill: (
    item: RecurringMonthItem,
    payload: RecurringBillRegisterPayload,
  ) => Promise<void>;
  onSkipMonth: (item: RecurringMonthItem) => Promise<void>;
}

export function RecurringView({
  overview,
  month,
  loading,
  onMonthChange,
  onOpenNew,
  onEdit,
  onTogglePauseEntry,
  onDeleteEntry,
  onRegisterBill,
  onSkipMonth,
}: RecurringViewProps) {
  const [filter, setFilter] = useState<RecurringFilter>("all");
  const [billInputs, setBillInputs] = useState<Record<string, string>>({});
  const [busyEntryId, setBusyEntryId] = useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null,
  );
  const [inlineError, setInlineError] = useState<string | null>(null);

  const thisMonth = currentYearMonth();
  const isCurrentMonth = month === thisMonth;
  const items = useMemo(() => overview?.items ?? [], [overview]);
  const summary = overview?.summary;

  const pendingVariableItems = useMemo(
    () => items.filter((item) => item.month_status === "pending_value"),
    [items],
  );

  const notificationItems = useMemo(
    () =>
      items.filter(
        (item) =>
          item.entry.status === "active" &&
          !item.entry.auto_debit &&
          item.entry.payment_method !== "credit_card",
      ),
    [items],
  );

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (filter === "notifications") {
        return (
          item.entry.status === "active" &&
          !item.entry.auto_debit &&
          item.entry.payment_method !== "credit_card"
        );
      }
      if (filter === "paused") {
        return (
          item.month_status === "paused" || item.entry.status === "paused"
        );
      }
      if (filter === "fixed") {
        return item.entry.mode === "fixed";
      }
      if (filter === "variable") {
        return item.entry.mode === "variable";
      }
      return true;
    });
  }, [filter, items]);

  const getBillInputValue = (item: RecurringMonthItem): string => {
    if (billInputs[item.entry.id] !== undefined) {
      return billInputs[item.entry.id];
    }
    if (item.entry.expected_amount !== null) {
      return toNumericAmount(item.entry.expected_amount)
        .toFixed(2)
        .replace(".", ",");
    }
    return "";
  };

  const handleRegisterVariable = async (item: RecurringMonthItem) => {
    const raw = getBillInputValue(item);
    const parsed = parsePtBrAmount(raw);
    if (parsed === null || parsed <= 0) {
      setInlineError(
        `Informe um valor válido maior que zero para "${item.entry.name}".`,
      );
      return;
    }
    setBusyEntryId(item.entry.id);
    setInlineError(null);
    try {
      await onRegisterBill(item, {
        amount: parsed,
        occurred_on: item.due_date,
      });
      setBillInputs((prev) => {
        const next = { ...prev };
        delete next[item.entry.id];
        return next;
      });
    } catch (err) {
      setInlineError(
        err instanceof Error ? err.message : "Erro ao registrar conta.",
      );
    } finally {
      setBusyEntryId(null);
    }
  };

  const handleQuickPostFixed = async (item: RecurringMonthItem) => {
    setBusyEntryId(item.entry.id);
    setInlineError(null);
    try {
      await onRegisterBill(item, { occurred_on: item.due_date });
    } catch (err) {
      setInlineError(
        err instanceof Error ? err.message : "Erro ao lançar assinatura.",
      );
    } finally {
      setBusyEntryId(null);
    }
  };

  const handleSkip = async (item: RecurringMonthItem) => {
    setBusyEntryId(item.entry.id);
    setInlineError(null);
    try {
      await onSkipMonth(item);
    } catch (err) {
      setInlineError(
        err instanceof Error ? err.message : "Erro ao dispensar mês.",
      );
    } finally {
      setBusyEntryId(null);
    }
  };

  const handleTogglePause = async (entry: RecurringEntry) => {
    setBusyEntryId(entry.id);
    setInlineError(null);
    try {
      await onTogglePauseEntry(entry);
    } catch (err) {
      setInlineError(
        err instanceof Error ? err.message : "Erro ao atualizar status.",
      );
    } finally {
      setBusyEntryId(null);
    }
  };

  const fixedTotal = summary
    ? toNumericAmount(summary.fixed_posted_total) +
      toNumericAmount(summary.fixed_scheduled_total)
    : 0;
  const variablePosted = summary
    ? toNumericAmount(summary.variable_posted_total)
    : 0;
  const variableEstimated = summary
    ? toNumericAmount(summary.variable_estimated_pending_total)
    : 0;

  return (
    <section
      aria-label="Contas recorrentes e assinaturas"
      className="space-y-6"
    >
      {/* 1. Month Navigation */}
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

        <p className="text-[11px] text-slate-400">
          Fixas lançam sozinhas no dia · Variáveis pedem o valor que veio no mês
        </p>
      </div>

      {/* 2. Flat Editorial Summary Strip */}
      <div className="border-hairline divide-hairline grid grid-cols-1 divide-y border-y sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="py-4 sm:pr-6">
          <p className="text-xs font-medium text-slate-400">
            Assinaturas & Fixas
          </p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-slate-50 tabular-nums sm:text-2xl">
            {formatCurrencyBRL(fixedTotal)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
            Lançadas {formatCurrencyBRL(summary?.fixed_posted_total ?? 0)} ·
            Agendadas {formatCurrencyBRL(summary?.fixed_scheduled_total ?? 0)}
          </p>
        </div>

        <div className="py-4 sm:px-6">
          <p className="text-xs font-medium text-slate-400">
            Contas Variáveis (Casa)
          </p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-slate-50 tabular-nums sm:text-2xl">
            {formatCurrencyBRL(variablePosted)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
            {variableEstimated > 0
              ? `+ ~${formatCurrencyBRL(variableEstimated)} estimado pendente`
              : "Valores registrados na competência"}
          </p>
        </div>

        <div className="py-4 sm:pl-6">
          <p className="text-xs font-medium text-slate-400">
            Aguardando valor no mês
          </p>
          <p
            className={`mt-1.5 font-mono text-xl font-semibold tabular-nums sm:text-2xl ${
              summary && summary.overdue_variable_count > 0
                ? "text-rose-400"
                : summary && summary.pending_variable_count > 0
                  ? "text-accent"
                  : "text-emerald-400"
            }`}
          >
            {summary?.pending_variable_count ?? 0}{" "}
            <span className="font-sans text-xs font-normal text-slate-400">
              conta(s)
            </span>
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
            {summary && summary.overdue_variable_count > 0
              ? `${summary.overdue_variable_count} após o dia de vencimento`
              : summary && summary.paused_count > 0
                ? `${summary.paused_count} pausada(s) fora do saldo`
                : "Tudo em dia"}
          </p>
        </div>
      </div>

      {inlineError && (
        <p className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{inlineError}</span>
        </p>
      )}

      {/* 3. Monthly Variable Bills Prompt (Luz, Água, Gás, Condomínio) */}
      {pendingVariableItems.length > 0 && (
        <div className="border-hairline space-y-3 border-b pb-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-xs font-bold tracking-wide text-slate-200 uppercase">
              <Zap className="text-accent h-3.5 w-3.5" />
              Registrar valor que veio em {formatInvoiceMonthBR(month)} (
              {pendingVariableItems.length})
            </h2>
          </div>

          <ul className="divide-hairline divide-y">
            {pendingVariableItems.map((item) => {
              const { entry } = item;
              const isBusy = busyEntryId === entry.id;
              return (
                <li
                  key={entry.id}
                  className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-100">
                        {entry.name}
                      </span>
                      <span
                        className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                          item.is_overdue
                            ? "border-rose-500/35 bg-rose-500/12 text-rose-400"
                            : "border-amber-500/35 bg-amber-500/12 text-amber-400"
                        }`}
                      >
                        {item.is_overdue ? "Venceu " : "Vence "}
                        {formatDateBR(item.due_date).slice(0, 5)}
                      </span>
                      <span className="border-hairline bg-well inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] text-slate-300">
                        {entry.card_name && (
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{
                              backgroundColor: entry.card_color ?? "#75889E",
                            }}
                          />
                        )}
                        {formatPaymentMethodLabel(
                          entry.payment_method,
                          entry.card_name,
                        )}
                      </span>
                    </div>
                    {entry.expected_amount !== null && (
                      <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                        Referência: {formatCurrencyBRL(entry.expected_amount)}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-32">
                      <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 font-mono text-xs text-slate-500">
                        R$
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Valor de ${entry.name} em ${formatInvoiceMonthBR(month)}`}
                        value={getBillInputValue(item)}
                        onChange={(e) =>
                          setBillInputs((prev) => ({
                            ...prev,
                            [entry.id]: e.target.value,
                          }))
                        }
                        placeholder="0,00"
                        disabled={isBusy}
                        className="border-edge bg-well focus:border-accent w-full rounded-lg border py-1.5 pr-2.5 pl-8 font-mono text-xs text-slate-100 tabular-nums focus:outline-none"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRegisterVariable(item)}
                      className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Registrar
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSkip(item)}
                      className="hover:bg-hover rounded-lg px-2 py-1.5 text-[11px] font-medium text-slate-400 transition-colors hover:text-slate-200"
                    >
                      Sem cobrança
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* 4. Filter Rail & All Recurring Entries */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: `Todas (${items.length})` },
                { id: "fixed", label: "Fixas / Assinaturas" },
                { id: "variable", label: "Variáveis (Casa)" },
                {
                  id: "notifications",
                  label: `Notificações (${notificationItems.length})`,
                },
                { id: "paused", label: "Pausadas" },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                      : "hover:bg-hover border border-transparent text-slate-400 hover:text-slate-100"
                  }`}
                >
                  {tab.id === "notifications" && (
                    <Bell className="h-3.5 w-3.5" />
                  )}
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {filter === "notifications" && (
          <p className="border-hairline bg-well flex items-center gap-2 rounded-lg border px-3 py-2 text-xs text-slate-400">
            <Bell className="text-accent h-3.5 w-3.5 shrink-0" />
            <span>
              Contas de pagamento manual (sem débito automático). O Corvo envia
              notificações Push nos dias configurados enquanto a conta estiver
              pendente no mês; ao pagar, o lembrete fica armado para o próximo
              mês.
            </span>
          </p>
        )}

        {loading && !overview ? (
          <div className="space-y-2 pt-2">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="bg-well h-14 animate-pulse rounded-lg"
              />
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-10 text-center">
            <Repeat className="mx-auto h-7 w-7 text-slate-500" />
            <p className="mt-3 text-sm font-semibold text-slate-200">
              {items.length === 0
                ? "Nenhuma assinatura ou conta recorrente cadastrada"
                : "Nenhum item neste filtro"}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Cadastre assinaturas fixas (lançamento automático) e contas da
              casa variáveis (luz, água, gás, condomínio).
            </p>
            {items.length === 0 && (
              <button
                type="button"
                onClick={onOpenNew}
                className="bg-brand hover:bg-brand-hover text-brand-fg mt-4 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                Nova recorrência
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-hairline divide-y">
            {filteredItems.map((item) => {
              const { entry, transaction, month_status } = item;
              const isPaused =
                month_status === "paused" || entry.status === "paused";
              const isBusy = busyEntryId === entry.id;
              const isConfirming = confirmingDeleteId === entry.id;
              const displayAmount = transaction
                ? transaction.amount
                : entry.expected_amount;

              return (
                <li
                  key={entry.id}
                  className={`hover:bg-hover -mx-2 flex flex-wrap items-center justify-between gap-3 rounded-lg px-2 py-3 transition-colors ${
                    isPaused ? "opacity-75" : ""
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-baseline gap-3">
                    <span className="w-11 shrink-0 font-mono text-xs text-slate-500 tabular-nums">
                      Dia {String(entry.billing_day).padStart(2, "0")}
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
                          {entry.name}
                        </p>

                        <span className="border-edge bg-well rounded-md border px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                          {entry.mode === "fixed" ? "Fixa" : "Variável"}
                        </span>

                        {entry.category_name && (
                          <span className="border-tag-edge bg-tag text-tag-fg rounded-md border px-1.5 py-0.5 text-[10px]">
                            {entry.category_name}
                          </span>
                        )}

                        <span className="border-hairline bg-well inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                          {entry.card_name && (
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor: entry.card_color ?? "#75889E",
                              }}
                            />
                          )}
                          {formatPaymentMethodLabel(
                            entry.payment_method,
                            entry.card_name,
                          )}
                        </span>

                        {entry.auto_debit &&
                          entry.payment_method !== "credit_card" && (
                            <span className="border-hairline bg-well rounded-md border px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                              Débito automático
                            </span>
                          )}

                        {!entry.auto_debit &&
                          entry.payment_method !== "credit_card" &&
                          entry.reminder_days &&
                          entry.reminder_days.length > 0 && (
                            <span className="border-brand-soft-edge bg-brand-soft text-brand-soft-fg inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums">
                              <Bell className="h-2.5 w-2.5" />
                              Dias{" "}
                              {entry.reminder_days
                                .map((d) => String(d).padStart(2, "0"))
                                .join(", ")}
                            </span>
                          )}

                        {month_status === "posted" && (
                          <span className="rounded-md border border-emerald-500/35 bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                            {filter === "notifications"
                              ? "Paga · armada p/ próximo mês"
                              : "Lançada"}
                            {filter !== "notifications" &&
                            transaction?.invoice_month
                              ? ` · Fat. ${formatInvoiceMonthShortBR(transaction.invoice_month)}`
                              : ""}
                          </span>
                        )}

                        {month_status === "scheduled" && (
                          <span className="rounded-md border border-sky-500/35 bg-sky-500/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-400 tabular-nums">
                            Automática em {formatDateBR(item.due_date).slice(0, 5)}
                          </span>
                        )}

                        {month_status === "pending_value" && (
                          <span
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                              item.is_overdue
                                ? "border-rose-500/35 bg-rose-500/12 text-rose-400"
                                : "border-amber-500/35 bg-amber-500/12 text-amber-400"
                            }`}
                          >
                            Aguardando valor
                          </span>
                        )}

                        {month_status === "paused" && (
                          <span className="rounded-md border border-amber-500/35 bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">
                            Pausada
                          </span>
                        )}

                        {month_status === "skipped" && (
                          <span className="border-hairline bg-well rounded-md border px-1.5 py-0.5 text-[10px] text-slate-400">
                            Dispensada neste mês
                          </span>
                        )}
                      </div>

                      {entry.notes && (
                        <p className="mt-0.5 truncate text-xs text-slate-500">
                          {entry.notes}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {displayAmount !== null ? (
                      <span
                        className={`font-mono text-sm font-semibold whitespace-nowrap tabular-nums ${
                          isPaused
                            ? "text-slate-500 line-through"
                            : month_status === "posted"
                              ? "text-rose-400"
                              : "text-slate-200"
                        }`}
                      >
                        {entry.mode === "variable" && !transaction ? "~" : ""}
                        {formatCurrencyBRL(displayAmount)}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500">Variável</span>
                    )}

                    {(month_status === "scheduled" ||
                      month_status === "skipped") &&
                      entry.mode === "fixed" &&
                      entry.status === "active" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleQuickPostFixed(item)}
                          className="border-edge hover:bg-hover rounded-md border px-2 py-1 text-[11px] font-semibold text-slate-200 transition-colors disabled:opacity-40"
                        >
                          Lançar agora
                        </button>
                      )}

                    {isConfirming ? (
                      <div className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 p-0.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmingDeleteId(null);
                            void onDeleteEntry(entry);
                          }}
                          className="rounded-md bg-rose-500 px-2 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                        >
                          Remover
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingDeleteId(null)}
                          className="hover:bg-hover rounded-md px-2 py-1 text-[11px] text-slate-300"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleTogglePause(entry)}
                          title={
                            entry.status === "paused"
                              ? "Reativar assinatura"
                              : "Pausar assinatura"
                          }
                          className="border-edge hover:bg-hover inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors disabled:opacity-40"
                        >
                          {entry.status === "paused" ? (
                            <>
                              <Play className="h-3 w-3 text-emerald-400" />
                              Reativar
                            </>
                          ) : (
                            <>
                              <Pause className="h-3 w-3 text-amber-400" />
                              Pausar
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => onEdit(entry)}
                          aria-label={`Editar ${entry.name}`}
                          title="Editar"
                          className="hover:bg-hover rounded-md p-1.5 text-slate-400 transition-colors hover:text-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => setConfirmingDeleteId(entry.id)}
                          aria-label={`Remover ${entry.name}`}
                          title="Remover recorrência"
                          className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-rose-500/15 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
