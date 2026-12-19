import { useState, type FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, Trash2, X } from "lucide-react";

import type { Category, CategoryCreate, FinancialKind } from "../types/finance";

interface CategoriesModalProps {
  open: boolean;
  categories: Category[];
  loading: boolean;
  onClose: () => void;
  onCreate: (payload: CategoryCreate) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function CategoriesModal({
  open,
  categories,
  loading,
  onClose,
  onCreate,
  onDelete,
}: CategoriesModalProps) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<FinancialKind>("expense");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return null;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim();
    if (!cleaned) {
      setError("Informe o nome da categoria.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onCreate({ name: cleaned, kind });
      setName("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao criar categoria.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await onDelete(id);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao remover categoria.",
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cat-modal-title"
    >
      <div className="w-full max-w-md rounded-t-3xl border border-slate-800 bg-slate-900 p-5 shadow-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="cat-modal-title" className="text-lg font-bold text-slate-100">
            Categorias financeiras
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar categorias"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nova categoria"
            disabled={submitting}
            className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as FinancialKind)}
            disabled={submitting}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
          >
            <option value="expense">Despesa</option>
            <option value="income">Receita</option>
          </select>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-50"
          >
            Adicionar
          </button>
        </form>

        {error && (
          <p className="mt-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </p>
        )}

        <div className="mt-4 max-h-72 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/60">
          {loading ? (
            <div className="flex justify-center py-8">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-slate-700 border-t-emerald-400" />
            </div>
          ) : categories.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-slate-400">
              Nenhuma categoria cadastrada ainda.
            </p>
          ) : (
            <ul className="divide-y divide-slate-800">
              {categories.map((cat) => {
                const isIncome = cat.kind === "income";
                const Icon = isIncome ? ArrowUpRight : ArrowDownLeft;
                return (
                  <li
                    key={cat.id}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isIncome ? "text-emerald-400" : "text-rose-400"
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-100">
                          {cat.name}
                        </p>
                        <p className="text-xs text-slate-400">
                          {isIncome ? "Receita" : "Despesa"}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remover categoria ${cat.name}`}
                      onClick={() => handleDelete(cat.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-300 hover:bg-slate-800"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
