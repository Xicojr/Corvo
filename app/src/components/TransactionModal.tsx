import { useState, type FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, X } from "lucide-react";

import { parsePtBrAmount, todayIsoDate } from "../lib/formatters";
import type {
  Category,
  FinancialKind,
  TransactionCreate,
} from "../types/finance";

interface TransactionModalProps {
  open: boolean;
  categories: Category[];
  onClose: () => void;
  onSubmit: (payload: TransactionCreate) => Promise<void>;
}

export function TransactionModal({
  open,
  categories,
  onClose,
  onSubmit,
}: TransactionModalProps) {
  const [kind, setKind] = useState<FinancialKind>("expense");
  const [description, setDescription] = useState("");
  const [amountRaw, setAmountRaw] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [occurredOn, setOccurredOn] = useState<string>(todayIsoDate());
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return null;
  }

  const availableCategories = categories.filter((c) => c.kind === kind);

  const handleKindChange = (nextKind: FinancialKind) => {
    setKind(nextKind);
    setCategoryId("");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedDesc = description.trim();
    if (!cleanedDesc) {
      setError("Informe uma descrição.");
      return;
    }

    const parsedAmount = parsePtBrAmount(amountRaw);
    if (parsedAmount === null || parsedAmount <= 0) {
      setError("Informe um valor maior que zero.");
      return;
    }

    if (!occurredOn) {
      setError("Informe a data do lançamento.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        kind,
        description: cleanedDesc,
        amount: parsedAmount,
        category_id: categoryId || null,
        occurred_on: occurredOn,
        notes: notes.trim() || null,
        source: "manual",
      });
      setDescription("");
      setAmountRaw("");
      setCategoryId("");
      setNotes("");
      setOccurredOn(todayIsoDate());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar lançamento.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-modal-title"
    >
      <div className="w-full max-w-md rounded-t-3xl border border-slate-800 bg-slate-900 p-5 shadow-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="tx-modal-title" className="text-lg font-bold text-slate-100">
            Novo lançamento
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fechar modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-950 p-1">
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleKindChange("expense")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition ${
                kind === "expense"
                  ? "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <ArrowDownLeft className="h-4 w-4" />
              Despesa
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleKindChange("income")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition ${
                kind === "income"
                  ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <ArrowUpRight className="h-4 w-4" />
              Receita
            </button>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">
              Descrição
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex.: Supermercado, Salário"
              disabled={submitting}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">
                Valor (R$)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={amountRaw}
                onChange={(e) => setAmountRaw(e.target.value)}
                placeholder="125,50"
                disabled={submitting}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">
                Data
              </label>
              <input
                type="date"
                value={occurredOn}
                onChange={(e) => setOccurredOn(e.target.value)}
                disabled={submitting}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">
              Categoria (opcional)
            </label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              disabled={submitting}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="">Sem categoria</option>
              {availableCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">
              Observações (opcional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={submitting}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-300 hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-50"
            >
              {submitting ? "Salvando…" : "Salvar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
