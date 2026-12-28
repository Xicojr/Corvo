import { useEffect, useState, type FormEvent } from "react";
import { CreditCard, Pencil, ShieldCheck, Trash2, X } from "lucide-react";

import {
  formatCurrencyBRL,
  parsePtBrAmount,
  toNumericAmount,
} from "../lib/formatters";
import type {
  FinancialCard,
  FinancialCardCreate,
  FinancialCardUpdate,
} from "../types/finance";

interface CardsModalProps {
  open: boolean;
  cards: FinancialCard[];
  loading: boolean;
  onClose: () => void;
  onCreate: (payload: FinancialCardCreate) => Promise<void>;
  onUpdate: (id: string, payload: FinancialCardUpdate) => Promise<void>;
  onDelete: (card: FinancialCard) => Promise<void>;
}

const CARD_PRESETS: Array<{ name: string; color: string }> = [
  { name: "Nubank", color: "#820AD1" },
  { name: "Inter", color: "#FF7A00" },
  { name: "C6", color: "#475569" },
  { name: "Itaú", color: "#EC7000" },
  { name: "Bradesco", color: "#CC092F" },
  { name: "Santander", color: "#EA1D25" },
  { name: "BB", color: "#D4A017" },
  { name: "Mercado Pago", color: "#009EE3" },
];

export function CardsModal({
  open,
  cards,
  loading,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: CardsModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState("#820AD1");
  const [closingDay, setClosingDay] = useState("3");
  const [dueDay, setDueDay] = useState("10");
  const [creditLimitRaw, setCreditLimitRaw] = useState("");
  const [initialBalanceRaw, setInitialBalanceRaw] = useState("");
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setError(null);
    setConfirmingDeleteId(null);
  }, [open]);

  if (!open) {
    return null;
  }

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setColor("#820AD1");
    setClosingDay("3");
    setDueDay("10");
    setCreditLimitRaw("");
    setInitialBalanceRaw("");
    setError(null);
  };

  const handleStartEdit = (card: FinancialCard) => {
    setEditingId(card.id);
    setName(card.name);
    setColor(card.color ?? "#820AD1");
    setClosingDay(String(card.closing_day));
    setDueDay(String(card.due_day));
    setCreditLimitRaw(
      card.credit_limit !== null
        ? toNumericAmount(card.credit_limit).toFixed(2).replace(".", ",")
        : "",
    );
    setInitialBalanceRaw(
      card.initial_balance !== undefined && toNumericAmount(card.initial_balance) !== 0
        ? toNumericAmount(card.initial_balance).toFixed(2).replace(".", ",")
        : "",
    );
    setConfirmingDeleteId(null);
    setError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedName = name.trim();
    if (!cleanedName) {
      setError("Informe o apelido do cartão ou conta.");
      return;
    }

    const parsedClosing = Number(closingDay);
    const parsedDue = Number(dueDay);
    if (
      !Number.isInteger(parsedClosing) ||
      parsedClosing < 1 ||
      parsedClosing > 31
    ) {
      setError("Dia de fechamento deve estar entre 1 e 31.");
      return;
    }
    if (!Number.isInteger(parsedDue) || parsedDue < 1 || parsedDue > 31) {
      setError("Dia de vencimento deve estar entre 1 e 31.");
      return;
    }

    let parsedLimit: number | null = null;
    if (creditLimitRaw.trim()) {
      const value = parsePtBrAmount(creditLimitRaw);
      if (value === null || value <= 0) {
        setError("Limite informativo deve ser maior que zero.");
        return;
      }
      parsedLimit = value;
    }

    let parsedInitialBalance = 0;
    if (initialBalanceRaw.trim()) {
      const val = parsePtBrAmount(initialBalanceRaw);
      if (val === null) {
        setError("Saldo inicial inválido.");
        return;
      }
      parsedInitialBalance = val;
    }

    const normalizedColor = /^#[0-9A-Fa-f]{6}$/.test(color.trim())
      ? color.trim().toUpperCase()
      : null;

    setSubmitting(true);
    setError(null);
    try {
      if (editingId) {
        await onUpdate(editingId, {
          name: cleanedName,
          color: normalizedColor,
          closing_day: parsedClosing,
          due_day: parsedDue,
          credit_limit: parsedLimit,
          initial_balance: parsedInitialBalance,
        });
      } else {
        await onCreate({
          name: cleanedName,
          color: normalizedColor,
          closing_day: parsedClosing,
          due_day: parsedDue,
          credit_limit: parsedLimit,
          initial_balance: parsedInitialBalance,
        });
      }
      resetForm();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao salvar cartão/conta.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (card: FinancialCard) => {
    setTogglingId(card.id);
    setError(null);
    try {
      await onUpdate(card.id, { is_active: !card.is_active });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao atualizar status.",
      );
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async (card: FinancialCard) => {
    setError(null);
    try {
      await onDelete(card);
      setConfirmingDeleteId(null);
      if (editingId === card.id) {
        resetForm();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao remover cartão/conta.",
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cards-modal-title"
    >
      <div className="bg-panel border-hairline corvo-surface-enter flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border shadow-2xl sm:rounded-2xl">
        <div className="border-hairline flex items-center justify-between border-b px-5 py-4">
          <div className="flex items-center gap-2.5">
            <CreditCard className="text-accent h-4.5 w-4.5" />
            <h2
              id="cards-modal-title"
              className="text-base font-bold text-slate-50"
            >
              Cartões & Contas
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar cartões"
            className="hover:bg-hover rounded-lg p-1.5 text-slate-400 transition-colors hover:text-slate-100"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto overscroll-contain p-5">
          <p className="border-hairline bg-well flex items-start gap-2 rounded-lg border px-3 py-2 text-xs text-slate-400">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span>
              Sem dados sensíveis: não solicitamos número, CVV nem validade —
              apenas apelido, cor, datas de fatura e limite informativo.
            </span>
          </p>

          {/* Quick presets */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-slate-400">
              Atalhos rápidos
            </span>
            <div className="flex flex-wrap gap-1.5">
              {CARD_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setName(preset.name);
                    setColor(preset.color);
                  }}
                  className="border-edge bg-well hover:bg-hover inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium text-slate-200 transition-colors disabled:opacity-50"
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: preset.color }}
                  />
                  {preset.name}
                </button>
              ))}
            </div>
          </div>

          {/* Create / Edit form */}
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
              <div>
                <label
                  htmlFor="card-name"
                  className="mb-1 block text-xs font-medium text-slate-400"
                >
                  Apelido do cartão / conta
                </label>
                <input
                  id="card-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Nubank, Inter"
                  maxLength={80}
                  disabled={submitting}
                  className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="card-color"
                  className="mb-1 block text-xs font-medium text-slate-400"
                >
                  Cor
                </label>
                <div className="border-edge bg-well flex items-center gap-2 rounded-lg border px-2 py-1.5">
                  <input
                    id="card-color"
                    type="color"
                    value={/^#[0-9A-Fa-f]{6}$/.test(color) ? color : "#820AD1"}
                    onChange={(e) => setColor(e.target.value.toUpperCase())}
                    disabled={submitting}
                    className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <span className="font-mono text-xs text-slate-300 uppercase">
                    {color.slice(0, 7)}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div>
                <label
                  htmlFor="card-initial-balance"
                  className="mb-1 block text-xs font-medium text-slate-400"
                >
                  Saldo inicial (R$)
                </label>
                <input
                  id="card-initial-balance"
                  type="text"
                  inputMode="decimal"
                  value={initialBalanceRaw}
                  onChange={(e) => setInitialBalanceRaw(e.target.value)}
                  placeholder="0,00"
                  disabled={submitting}
                  className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="card-closing-day"
                  className="mb-1 block text-xs font-medium text-slate-400"
                >
                  Fechamento
                </label>
                <input
                  id="card-closing-day"
                  type="number"
                  min={1}
                  max={31}
                  value={closingDay}
                  onChange={(e) => setClosingDay(e.target.value)}
                  disabled={submitting}
                  className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="card-due-day"
                  className="mb-1 block text-xs font-medium text-slate-400"
                >
                  Vencimento
                </label>
                <input
                  id="card-due-day"
                  type="number"
                  min={1}
                  max={31}
                  value={dueDay}
                  onChange={(e) => setDueDay(e.target.value)}
                  disabled={submitting}
                  className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="card-limit"
                  className="mb-1 block text-xs font-medium text-slate-400"
                >
                  Limite (opc.)
                </label>
                <input
                  id="card-limit"
                  type="text"
                  inputMode="decimal"
                  value={creditLimitRaw}
                  onChange={(e) => setCreditLimitRaw(e.target.value)}
                  placeholder="5.000,00"
                  disabled={submitting}
                  className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums placeholder:text-slate-500 focus:outline-none"
                />
              </div>
            </div>

            {error && (
              <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  disabled={submitting}
                  className="border-edge hover:bg-hover rounded-lg border px-3 py-2 text-xs font-semibold text-slate-300 transition-colors"
                >
                  Cancelar edição
                </button>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="bg-brand hover:bg-brand-hover text-brand-fg rounded-lg px-4 py-2 text-xs font-bold transition-colors disabled:opacity-50"
              >
                {submitting
                  ? "Salvando…"
                  : editingId
                    ? "Salvar alterações"
                    : "Adicionar cartão"}
              </button>
            </div>
          </form>

          {/* Registered cards list */}
          <div className="border-hairline border-t pt-3">
            <h3 className="mb-2 text-xs font-semibold text-slate-300">
              Cadastrados ({cards.length})
            </h3>

            {loading && cards.length === 0 ? (
              <div className="space-y-2 py-2">
                <div className="bg-well h-12 animate-pulse rounded-lg" />
                <div className="bg-well h-12 animate-pulse rounded-lg" />
              </div>
            ) : cards.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Nenhum cartão ou conta cadastrado ainda.
              </p>
            ) : (
              <ul className="divide-hairline divide-y">
                {cards.map((card) => {
                  const isConfirming = confirmingDeleteId === card.id;
                  const swatch = card.color ?? "#75889E";

                  return (
                    <li
                      key={card.id}
                      className={`flex flex-wrap items-center justify-between gap-2 py-3 ${
                        card.is_active ? "" : "opacity-60"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="h-3 w-3 shrink-0 rounded-full"
                          style={{ backgroundColor: swatch }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-semibold text-slate-100">
                              {card.name}
                            </p>
                            {!card.is_active && (
                              <span className="border-edge bg-well rounded border px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                                Inativo
                              </span>
                            )}
                          </div>
                          <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                            Fecha dia {String(card.closing_day).padStart(2, "0")}{" "}
                            · Vence dia {String(card.due_day).padStart(2, "0")}
                            {card.credit_limit !== null
                              ? ` · Limite ${formatCurrencyBRL(card.credit_limit)}`
                              : ""}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {isConfirming ? (
                          <div className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 p-0.5">
                            <button
                              type="button"
                              onClick={() => void handleConfirmDelete(card)}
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
                              disabled={togglingId === card.id}
                              onClick={() => void handleToggleActive(card)}
                              className="border-edge hover:bg-hover rounded-md border px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors disabled:opacity-40"
                            >
                              {card.is_active ? "Pausar" : "Ativar"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartEdit(card)}
                              aria-label={`Editar cartão ${card.name}`}
                              title="Editar cartão"
                              className="hover:bg-hover rounded-md p-1.5 text-slate-400 transition-colors hover:text-slate-100"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmingDeleteId(card.id)}
                              aria-label={`Remover cartão ${card.name}`}
                              title="Remover cartão (mantém histórico)"
                              className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-rose-500/15 hover:text-rose-400"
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
        </div>

        <div className="border-hairline flex justify-end border-t px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="border-edge hover:bg-hover rounded-lg border px-4 py-2 text-xs font-semibold text-slate-300 transition-colors"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
