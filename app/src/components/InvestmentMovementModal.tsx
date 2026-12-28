import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Coins,
  ShieldCheck,
  X,
} from "lucide-react";

import { parsePtBrAmount, todayIsoDate } from "../lib/formatters";
import type {
  InvestmentAsset,
  InvestmentMovementCreate,
  InvestmentMovementType,
} from "../types/finance";

interface InvestmentMovementModalProps {
  open: boolean;
  asset: InvestmentAsset | null;
  onClose: () => void;
  onSubmit: (assetId: string, payload: InvestmentMovementCreate) => Promise<void>;
}

export function InvestmentMovementModal({
  open,
  asset,
  onClose,
  onSubmit,
}: InvestmentMovementModalProps) {
  const [movementType, setMovementType] =
    useState<InvestmentMovementType>("contribution");
  const [amountRaw, setAmountRaw] = useState("");
  const [occurredOn, setOccurredOn] = useState(todayIsoDate());
  const [notes, setNotes] = useState("");
  const [syncToLedger, setSyncToLedger] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setMovementType("contribution");
    setAmountRaw("");
    setOccurredOn(todayIsoDate());
    setNotes("");
    setSyncToLedger(true);
    setError(null);
  }, [open, asset?.id]);

  const handleSelectType = (nextType: InvestmentMovementType) => {
    setMovementType(nextType);
    setSyncToLedger(nextType === "contribution" || nextType === "redemption");
  };

  if (!open || !asset) {
    return null;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsedAmount = parsePtBrAmount(amountRaw);
    if (parsedAmount === null || parsedAmount <= 0) {
      setError("Informe um valor maior que zero.");
      return;
    }
    if (!occurredOn) {
      setError("Informe a data da movimentação.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(asset.id, {
        movement_type: movementType,
        amount: parsedAmount,
        occurred_on: occurredOn,
        notes: notes.trim() || null,
        sync_to_ledger: syncToLedger,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao registrar movimentação.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inv-mov-modal-title"
    >
      <div className="bg-panel border-hairline corvo-surface-enter flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border shadow-2xl sm:rounded-2xl">
        <div className="border-hairline flex items-center justify-between border-b px-5 py-4">
          <div className="min-w-0">
            <h2
              id="inv-mov-modal-title"
              className="truncate text-base font-bold text-slate-50"
            >
              Movimentar · {asset.name}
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

        <form onSubmit={handleSubmit} className="space-y-3.5 p-5">
          <div className="bg-well border-edge grid grid-cols-3 gap-1 rounded-lg border p-1">
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSelectType("contribution")}
              className={`flex items-center justify-center gap-1 rounded-md py-1.5 text-xs font-semibold transition ${
                movementType === "contribution"
                  ? "bg-emerald-500/18 text-emerald-400 ring-1 ring-emerald-500/35"
                  : "text-slate-400 hover:text-slate-100"
              }`}
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              Aporte
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSelectType("redemption")}
              className={`flex items-center justify-center gap-1 rounded-md py-1.5 text-xs font-semibold transition ${
                movementType === "redemption"
                  ? "bg-rose-500/18 text-rose-400 ring-1 ring-rose-500/35"
                  : "text-slate-400 hover:text-slate-100"
              }`}
            >
              <ArrowDownLeft className="h-3.5 w-3.5" />
              Resgate
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSelectType("dividend")}
              className={`flex items-center justify-center gap-1 rounded-md py-1.5 text-xs font-semibold transition ${
                movementType === "dividend"
                  ? "bg-brand-soft text-brand-soft-fg ring-brand-soft-edge ring-1"
                  : "text-slate-400 hover:text-slate-100"
              }`}
            >
              <Coins className="h-3.5 w-3.5" />
              Provento
            </button>
          </div>

          <label className="border-hairline bg-well flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={syncToLedger}
              onChange={(e) => setSyncToLedger(e.target.checked)}
              disabled={submitting}
              className="mt-0.5 rounded border-slate-600 bg-slate-900"
            />
            <span className="space-y-0.5">
              <span className="flex items-center gap-1.5 font-semibold text-slate-100">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                {movementType === "contribution"
                  ? "Debitar do saldo do Extrato"
                  : movementType === "redemption"
                    ? "Devolver ao saldo do Extrato"
                    : "Creditar provento no Extrato"}
              </span>
              <span className="block text-slate-400">
                {movementType === "contribution"
                  ? "Sai do saldo livre em conta sem inflar os gráficos de despesas de consumo."
                  : movementType === "redemption"
                    ? "Volta para o saldo livre em conta sem inflar as receitas do mês."
                    : "Deixe desmarcado se o rendimento ficar reinvestido na própria caixinha."}
              </span>
            </span>
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="inv-mov-amount"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                Valor (R$)
              </label>
              <input
                id="inv-mov-amount"
                type="text"
                inputMode="decimal"
                value={amountRaw}
                onChange={(e) => setAmountRaw(e.target.value)}
                placeholder="500,00"
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums placeholder:text-slate-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="inv-mov-date"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                Data
              </label>
              <input
                id="inv-mov-date"
                type="date"
                value={occurredOn}
                onChange={(e) => setOccurredOn(e.target.value)}
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="inv-mov-notes"
              className="mb-1 block text-xs font-medium text-slate-400"
            >
              Observações (opcional)
            </label>
            <input
              id="inv-mov-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Aporte do salário, dividendo mensal"
              disabled={submitting}
              className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
          </div>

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
              type="submit"
              disabled={submitting}
              className="bg-brand hover:bg-brand-hover text-brand-fg rounded-lg px-5 py-2 text-xs font-bold transition-colors disabled:opacity-50"
            >
              {submitting ? "Salvando…" : "Registrar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
