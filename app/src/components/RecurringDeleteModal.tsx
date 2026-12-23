import { useEffect, useState } from "react";
import { PauseCircle, PlayCircle, Repeat, Trash2, X, XCircle } from "lucide-react";

import {
  formatCurrencyBRL,
  formatInvoiceMonthBR,
} from "../lib/formatters";
import type {
  RecurringDeleteAction,
  Transaction,
} from "../types/finance";

interface RecurringDeleteModalProps {
  open: boolean;
  transaction: Transaction | null;
  onClose: () => void;
  onConfirm: (
    transaction: Transaction,
    action: RecurringDeleteAction,
  ) => Promise<void>;
}

export function RecurringDeleteModal({
  open,
  transaction,
  onClose,
  onConfirm,
}: RecurringDeleteModalProps) {
  const isAlreadyPaused = transaction?.status === "paused";
  const [selectedAction, setSelectedAction] = useState<RecurringDeleteAction>(
    isAlreadyPaused ? "delete_single" : "pause",
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !transaction) {
      return;
    }
    setSelectedAction(
      transaction.status === "paused" ? "delete_single" : "pause",
    );
    setError(null);
  }, [open, transaction]);

  if (!open || !transaction) {
    return null;
  }

  const competenceLabel = transaction.recurring_competence_month
    ? formatInvoiceMonthBR(transaction.recurring_competence_month)
    : formatInvoiceMonthBR(transaction.occurred_on.slice(0, 7));

  const options: Array<{
    value: RecurringDeleteAction;
    title: string;
    description: string;
    icon: typeof PauseCircle;
    accentClass: string;
  }> = isAlreadyPaused
    ? [
        {
          value: "resume",
          title: "Reativar assinatura neste mês",
          description:
            "Remove a pausa e volta a contabilizar este lançamento nas despesas, saldo e fatura.",
          icon: PlayCircle,
          accentClass: "text-emerald-400",
        },
        {
          value: "delete_single",
          title: "Excluir somente este lançamento do mês",
          description: `Remove apenas o registro de ${competenceLabel}.`,
          icon: Trash2,
          accentClass: "text-slate-300",
        },
        {
          value: "cancel_future",
          title: "Excluir este e encerrar todos os próximos",
          description:
            "Remove este lançamento e cancela definitivamente a recorrência.",
          icon: XCircle,
          accentClass: "text-rose-400",
        },
      ]
    : [
        {
          value: "pause",
          title: "Foi pausada",
          description:
            "Pausa a assinatura e mantém o lançamento visível neste mês, riscado com selo 'Pausada' e fora da soma de despesas, fatura e saldo.",
          icon: PauseCircle,
          accentClass: "text-amber-400",
        },
        {
          value: "delete_single",
          title: "Excluir somente este lançamento do mês",
          description: `Remove apenas a cobrança de ${competenceLabel}; os próximos meses continuam ativos.`,
          icon: Trash2,
          accentClass: "text-slate-300",
        },
        {
          value: "cancel_future",
          title: "Excluir este e encerrar todos os próximos",
          description:
            "Remove este lançamento e cancela a recorrência para os meses seguintes.",
          icon: XCircle,
          accentClass: "text-rose-400",
        },
      ];

  const handleConfirm = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm(transaction, selectedAction);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível aplicar a ação na recorrência.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rec-del-title"
    >
      <div className="bg-panel border-hairline corvo-surface-enter flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border shadow-2xl sm:rounded-2xl">
        <div className="border-hairline flex items-center justify-between border-b px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Repeat className="text-accent h-4.5 w-4.5" />
            <h2
              id="rec-del-title"
              className="text-base font-bold text-slate-50"
            >
              Lançamento recorrente
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fechar modal"
            className="hover:bg-hover rounded-lg p-1.5 text-slate-400 transition-colors hover:text-slate-100"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto overscroll-contain p-5">
          <div className="border-hairline border-b pb-3">
            <p className="text-sm font-semibold text-slate-100">
              {transaction.description}
            </p>
            <p className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
              {competenceLabel} · {formatCurrencyBRL(transaction.amount)}
            </p>
          </div>

          <fieldset className="space-y-2">
            <legend className="mb-1 text-xs font-medium text-slate-400">
              Como deseja tratar esta recorrência?
            </legend>
            {options.map((opt) => {
              const Icon = opt.icon;
              const checked = selectedAction === opt.value;
              return (
                <label
                  key={opt.value}
                  className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                    checked
                      ? "bg-brand-soft border-brand-soft-edge"
                      : "border-edge bg-well hover:bg-hover"
                  }`}
                >
                  <input
                    type="radio"
                    name="recurring-delete-action"
                    value={opt.value}
                    checked={checked}
                    disabled={submitting}
                    onChange={() => setSelectedAction(opt.value)}
                    className="mt-0.5 accent-amber-500"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <Icon className={`h-3.5 w-3.5 shrink-0 ${opt.accentClass}`} />
                      <span className="text-xs font-bold text-slate-100">
                        {opt.title}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                      {opt.description}
                    </p>
                  </div>
                </label>
              );
            })}
          </fieldset>

          {error && (
            <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="border-edge hover:bg-hover rounded-lg border px-4 py-2 text-xs font-semibold text-slate-300 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleConfirm()}
              className={`rounded-lg px-5 py-2 text-xs font-bold transition-colors disabled:opacity-50 ${
                selectedAction === "cancel_future"
                  ? "bg-rose-500 text-white hover:opacity-90"
                  : "bg-brand hover:bg-brand-hover text-brand-fg"
              }`}
            >
              {submitting ? "Aplicando…" : "Confirmar"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
