import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  BellRing,
  History,
  Link2,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";

import {
  formatCurrencyBRL,
  formatDateBR,
  toNumericAmount,
} from "../lib/formatters";
import { financeApi } from "../services/api";
import {
  WISHLIST_IMPORTANCE_META,
  WISHLIST_IMPORTANCE_ORDER,
  type Category,
  type CategoryCreate,
  type WishlistImportance,
  type WishlistItem,
  type WishlistItemCreate,
  type WishlistItemUpdate,
  type WishlistPriceSnapshot,
} from "../types/finance";

interface WishlistModalProps {
  open: boolean;
  item: WishlistItem | null;
  categories: Category[];
  onClose: () => void;
  onCreate: (payload: WishlistItemCreate) => Promise<void>;
  onUpdate: (id: string, payload: WishlistItemUpdate) => Promise<void>;
  onDelete: (item: WishlistItem) => Promise<void>;
  onQuickCreateCategory: (payload: CategoryCreate) => Promise<Category>;
  onPriceSnapshotRecorded: () => Promise<void>;
}

const QUICK_CATEGORY_PRESETS: Array<{ name: string; color: string }> = [
  { name: "Casa", color: "#EE9B1B" },
  { name: "Lazer", color: "#38BDF8" },
  { name: "Setup", color: "#10B981" },
  { name: "Estudos", color: "#F59E0B" },
  { name: "Saúde", color: "#FB7185" },
  { name: "Vestuário", color: "#93A2B2" },
];

function parseBrlNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (!cleaned) {
    return null;
  }
  const normalized = cleaned.includes(",")
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : cleaned;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function WishlistModal({
  open,
  item,
  categories,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
  onQuickCreateCategory,
  onPriceSnapshotRecorded,
}: WishlistModalProps) {
  const isEditing = Boolean(item);

  const [name, setName] = useState("");
  const [currentPrice, setCurrentPrice] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [url, setUrl] = useState("");
  const [storeName, setStoreName] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [importance, setImportance] =
    useState<WishlistImportance>("buy_when_possible");
  const [priceTrackEnabled, setPriceTrackEnabled] = useState(false);
  const [notes, setNotes] = useState("");

  const [priceHistory, setPriceHistory] = useState<WishlistPriceSnapshot[]>([]);
  const [newSnapshotInput, setNewSnapshotInput] = useState("");
  const [recordingSnapshot, setRecordingSnapshot] = useState(false);
  const [creatingPreset, setCreatingPreset] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.kind === "expense"),
    [categories],
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    setError(null);
    setConfirmingDelete(false);
    setNewSnapshotInput("");

    if (item) {
      setName(item.name);
      setCurrentPrice(
        toNumericAmount(item.current_price).toFixed(2).replace(".", ","),
      );
      setTargetPrice(
        item.target_price !== null
          ? toNumericAmount(item.target_price).toFixed(2).replace(".", ",")
          : "",
      );
      setUrl(item.url ?? "");
      setStoreName(item.store_name ?? "");
      setCategoryId(item.category_id ?? "");
      setImportance(item.importance);
      setPriceTrackEnabled(item.price_track_enabled);
      setNotes(item.notes ?? "");
      void financeApi
        .listWishlistPriceHistory(item.id)
        .then(setPriceHistory)
        .catch(() => setPriceHistory([]));
    } else {
      setName("");
      setCurrentPrice("");
      setTargetPrice("");
      setUrl("");
      setStoreName("");
      setCategoryId("");
      setImportance("buy_when_possible");
      setPriceTrackEnabled(false);
      setNotes("");
      setPriceHistory([]);
    }
  }, [item, open]);

  if (!open) {
    return null;
  }

  async function handlePresetClick(preset: { name: string; color: string }) {
    const existing = expenseCategories.find(
      (c) => c.name.trim().toLowerCase() === preset.name.toLowerCase(),
    );
    if (existing) {
      setCategoryId(existing.id);
      return;
    }
    setCreatingPreset(preset.name);
    setError(null);
    try {
      const created = await onQuickCreateCategory({
        name: preset.name,
        kind: "expense",
        color: preset.color,
      });
      setCategoryId(created.id);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível criar a categoria.",
      );
    } finally {
      setCreatingPreset(null);
    }
  }

  async function handleRecordSnapshot() {
    if (!item) {
      return;
    }
    const parsed = parseBrlNumber(newSnapshotInput);
    if (!parsed) {
      setError("Informe um valor válido para registrar no histórico de preço.");
      return;
    }
    setRecordingSnapshot(true);
    setError(null);
    try {
      const refreshed = await financeApi.recordWishlistPriceSnapshot(
        item.id,
        parsed,
        "manual",
      );
      setCurrentPrice(
        toNumericAmount(refreshed.current_price).toFixed(2).replace(".", ","),
      );
      setNewSnapshotInput("");
      const history = await financeApi.listWishlistPriceHistory(item.id);
      setPriceHistory(history);
      await onPriceSnapshotRecorded();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao registrar preço.",
      );
    } finally {
      setRecordingSnapshot(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanedName = name.trim();
    if (!cleanedName) {
      setError("Informe o nome do item.");
      return;
    }
    const parsedCurrent = parseBrlNumber(currentPrice);
    if (!parsedCurrent) {
      setError("Informe o preço atual do item (maior que zero).");
      return;
    }
    const parsedTarget = targetPrice.trim()
      ? parseBrlNumber(targetPrice)
      : null;
    if (targetPrice.trim() && !parsedTarget) {
      setError("O preço-alvo informado é inválido.");
      return;
    }

    const cleanedUrl = url.trim() || null;
    const cleanedStore = storeName.trim() || null;
    const cleanedNotes = notes.trim() || null;

    setSubmitting(true);
    setError(null);
    try {
      if (item) {
        await onUpdate(item.id, {
          name: cleanedName,
          current_price: parsedCurrent,
          target_price: parsedTarget,
          url: cleanedUrl,
          store_name: cleanedStore,
          category_id: categoryId || null,
          importance,
          price_track_enabled: Boolean(cleanedUrl) && priceTrackEnabled,
          notes: cleanedNotes,
        });
      } else {
        await onCreate({
          name: cleanedName,
          current_price: parsedCurrent,
          target_price: parsedTarget,
          url: cleanedUrl,
          store_name: cleanedStore,
          category_id: categoryId || null,
          importance,
          price_track_enabled: Boolean(cleanedUrl) && priceTrackEnabled,
          notes: cleanedNotes,
        });
      }
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao salvar compra futura.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!item) {
      return;
    }
    setSubmitting(true);
    try {
      await onDelete(item);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao excluir item.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wishlist-modal-title"
    >
      <div className="border-edge bg-panel max-h-[92vh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-2xl border p-5 shadow-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingBag className="text-accent h-5 w-5" />
            <h2
              id="wishlist-modal-title"
              className="text-lg font-bold text-slate-50"
            >
              {isEditing ? "Editar compra futura" : "Nova compra futura"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fechar modal"
            className="hover:bg-hover rounded-lg p-1.5 text-slate-400 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">
              Item / Produto
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Monitor 27'' 4K, Aspirador robô, Jogo PS5"
              disabled={submitting}
              className="border-edge bg-well focus:border-accent w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">
                Preço atual (R$)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={currentPrice}
                onChange={(e) => setCurrentPrice(e.target.value)}
                placeholder="Ex.: 1.499,90"
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-xl border px-3.5 py-2 font-mono text-sm text-slate-100 tabular-nums placeholder:text-slate-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">
                Preço-alvo / bom preço (opcional)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={targetPrice}
                onChange={(e) => setTargetPrice(e.target.value)}
                placeholder="Ex.: 1.250,00"
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-xl border px-3.5 py-2 font-mono text-sm text-slate-100 tabular-nums placeholder:text-slate-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-400">
                <Link2 className="h-3.5 w-3.5" />
                Link do produto (opcional)
              </label>
              <input
                type="url"
                value={url}
                onChange={(e) => {
                  const next = e.target.value;
                  setUrl(next);
                  if (next.trim() && !isEditing && !priceTrackEnabled) {
                    setPriceTrackEnabled(true);
                  }
                }}
                placeholder="https://..."
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-xl border px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">
                Loja (opcional)
              </label>
              <input
                type="text"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="Auto pelo link"
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-xl border px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Categoria + Atalhos rápidos (Casa, Lazer, Setup, etc.) */}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">
              Categoria
            </label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              disabled={submitting}
              className="border-edge bg-well focus:border-accent w-full rounded-xl border px-3.5 py-2 text-sm text-slate-100 focus:outline-none"
            >
              <option value="">Sem categoria</option>
              {expenseCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500">Atalhos:</span>
              {QUICK_CATEGORY_PRESETS.map((preset) => {
                const matched = expenseCategories.find(
                  (c) =>
                    c.name.trim().toLowerCase() === preset.name.toLowerCase(),
                );
                const selected = Boolean(matched && categoryId === matched.id);
                return (
                  <button
                    key={preset.name}
                    type="button"
                    disabled={submitting || creatingPreset !== null}
                    onClick={() => void handlePresetClick(preset)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      selected
                        ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge"
                        : "border-tag-edge bg-tag text-tag-fg hover:border-accent/50"
                    }`}
                  >
                    {!matched && <Plus className="h-2.5 w-2.5" />}
                    {creatingPreset === preset.name
                      ? "Criando…"
                      : preset.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Nível de Importância */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-400">
              Nível de importância
            </label>
            <div className="flex flex-wrap gap-1.5">
              {WISHLIST_IMPORTANCE_ORDER.map((imp) => {
                const meta = WISHLIST_IMPORTANCE_META[imp];
                const active = importance === imp;
                return (
                  <button
                    key={imp}
                    type="button"
                    disabled={submitting}
                    onClick={() => setImportance(imp)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? meta.badgeClass
                        : "border-edge bg-well text-slate-400 hover:text-slate-100"
                    }`}
                  >
                    {meta.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Price Tracker Toggle */}
          <label
            className={`border-edge bg-well flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
              url.trim() ? "cursor-pointer" : "opacity-60"
            }`}
          >
            <span className="flex items-center gap-2 text-slate-200">
              <BellRing className="text-accent h-4 w-4 shrink-0" />
              <span>
                Deixar marcado para monitoramento de preço{" "}
                <span className="text-slate-400">(Price Tracker via link)</span>
              </span>
            </span>
            <input
              type="checkbox"
              checked={Boolean(url.trim()) && priceTrackEnabled}
              onChange={(e) => setPriceTrackEnabled(e.target.checked)}
              disabled={!url.trim() || submitting}
              className="accent-amber-500 h-4 w-4 rounded"
            />
          </label>

          {/* Histórico de preços (visível ao editar) */}
          {isEditing && item && (
            <div className="border-hairline space-y-2.5 rounded-xl border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <History className="text-accent h-3.5 w-3.5" />
                  Histórico de preços ({priceHistory.length})
                </span>
                <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
                  Menor visto:{" "}
                  {formatCurrencyBRL(toNumericAmount(item.lowest_observed_price))}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  value={newSnapshotInput}
                  onChange={(e) => setNewSnapshotInput(e.target.value)}
                  placeholder="Registrar novo preço observado (R$)…"
                  disabled={recordingSnapshot}
                  className="border-edge bg-well focus:border-accent flex-1 rounded-lg border px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums placeholder:text-slate-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={recordingSnapshot || !newSnapshotInput.trim()}
                  onClick={() => void handleRecordSnapshot()}
                  className="border-edge bg-panel hover:bg-hover rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors disabled:opacity-50"
                >
                  {recordingSnapshot ? "Salvando…" : "Registrar"}
                </button>
              </div>

              {priceHistory.length > 0 && (
                <ul className="divide-hairline max-h-28 divide-y overflow-y-auto text-xs">
                  {priceHistory.slice(0, 6).map((snap) => (
                    <li
                      key={snap.id}
                      className="flex items-center justify-between py-1 font-mono text-[11px] tabular-nums"
                    >
                      <span className="text-slate-400">
                        {formatDateBR(snap.observed_at.slice(0, 10))} ·{" "}
                        {snap.source === "tracker" ? "Tracker" : "Manual"}
                      </span>
                      <span className="font-semibold text-slate-200">
                        {formatCurrencyBRL(toNumericAmount(snap.observed_price))}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">
              Observações (opcional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Modelo exato, cupom esperado, especificações…"
              disabled={submitting}
              className="border-edge bg-well focus:border-accent w-full rounded-xl border px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
            >
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {isEditing ? (
              confirmingDelete ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleConfirmDelete()}
                    className="rounded-lg bg-rose-500 px-3 py-2 text-xs font-bold text-white hover:bg-rose-600 disabled:opacity-50"
                  >
                    Confirmar exclusão
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setConfirmingDelete(false)}
                    className="border-edge rounded-lg border px-2.5 py-2 text-xs text-slate-300"
                  >
                    Não
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmingDelete(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-400 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Excluir
                </button>
              )
            ) : (
              <span />
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="border-edge hover:bg-hover rounded-xl border px-4 py-2 text-sm font-semibold text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="bg-brand hover:bg-brand-hover text-brand-fg rounded-xl px-5 py-2 text-sm font-bold transition-colors disabled:opacity-50"
              >
                {submitting
                  ? "Salvando…"
                  : isEditing
                    ? "Salvar alterações"
                    : "Salvar"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
