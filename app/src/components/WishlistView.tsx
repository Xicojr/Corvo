import { useMemo, useState } from "react";
import {
  BellRing,
  Check,
  ExternalLink,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  TrendingDown,
  X,
} from "lucide-react";

import {
  formatCurrencyBRL,
  formatDateBR,
  todayIsoDate,
  toNumericAmount,
} from "../lib/formatters";
import {
  WISHLIST_IMPORTANCE_META,
  WISHLIST_IMPORTANCE_ORDER,
  type Category,
  type WishlistImportance,
  type WishlistItem,
  type WishlistPurchasePayload,
  type WishlistSummary,
} from "../types/finance";

type FilterTab = "planned" | WishlistImportance | "purchased";

interface WishlistViewProps {
  items: WishlistItem[];
  summary: WishlistSummary;
  categories: Category[];
  loading: boolean;
  onOpenNewItem: () => void;
  onEditItem: (item: WishlistItem) => void;
  onPurchaseItem: (
    item: WishlistItem,
    payload: WishlistPurchasePayload,
  ) => Promise<void>;
}

export function WishlistView({
  items,
  summary,
  categories,
  loading,
  onOpenNewItem,
  onEditItem,
  onPurchaseItem,
}: WishlistViewProps) {
  const [activeFilter, setActiveFilter] = useState<FilterTab>("planned");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [purchasingItemId, setPurchasingItemId] = useState<string | null>(null);
  const [paidAmountInput, setPaidAmountInput] = useState("");
  const [purchaseDateInput, setPurchaseDateInput] = useState(todayIsoDate());
  const [submittingPurchase, setSubmittingPurchase] = useState(false);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.kind === "expense"),
    [categories],
  );

  const visibleItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items.filter((item) => {
      if (activeFilter === "purchased") {
        if (item.status !== "purchased") {
          return false;
        }
      } else {
        if (item.status !== "planned") {
          return false;
        }
        if (activeFilter !== "planned" && item.importance !== activeFilter) {
          return false;
        }
      }

      if (categoryFilter !== "all" && item.category_id !== categoryFilter) {
        return false;
      }

      if (!q) {
        return true;
      }
      return (
        item.name.toLowerCase().includes(q) ||
        (item.category_name ?? "").toLowerCase().includes(q) ||
        (item.store_name ?? "").toLowerCase().includes(q) ||
        (item.notes ?? "").toLowerCase().includes(q)
      );
    });
  }, [activeFilter, categoryFilter, items, searchTerm]);

  function openInlinePurchase(item: WishlistItem) {
    setPurchasingItemId(item.id);
    setPaidAmountInput(
      toNumericAmount(item.current_price).toFixed(2).replace(".", ","),
    );
    setPurchaseDateInput(todayIsoDate());
  }

  async function submitInlinePurchase(item: WishlistItem) {
    const normalized = Number(
      paidAmountInput.replace(/\./g, "").replace(",", "."),
    );
    const amount =
      Number.isFinite(normalized) && normalized > 0
        ? normalized
        : toNumericAmount(item.current_price);
    setSubmittingPurchase(true);
    try {
      await onPurchaseItem(item, {
        paid_amount: amount,
        occurred_on: purchaseDateInput || todayIsoDate(),
      });
      setPurchasingItemId(null);
    } finally {
      setSubmittingPurchase(false);
    }
  }

  const totalPlanned = toNumericAmount(summary.total_planned_amount);
  const priorityPlanned = toNumericAmount(summary.priority_planned_amount);

  return (
    <section aria-label="Compras futuras planejadas" className="space-y-6">
      {/* 1. Flat Editorial Summary Strip */}
      <div className="border-hairline divide-hairline grid grid-cols-2 divide-y border-y sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="py-3.5 pr-4">
          <p className="text-xs text-slate-400">Planejado ({summary.planned_count})</p>
          <p className="mt-1 font-mono text-lg font-bold text-slate-50 tabular-nums">
            {formatCurrencyBRL(totalPlanned)}
          </p>
        </div>

        <div className="py-3.5 sm:px-4">
          <p className="text-xs text-slate-400">Essencial + Importante</p>
          <p className="text-accent mt-1 font-mono text-lg font-bold tabular-nums">
            {formatCurrencyBRL(priorityPlanned)}
          </p>
        </div>

        <div className="py-3.5 pr-4 sm:px-4">
          <p className="text-xs text-slate-400">No preço-alvo</p>
          <p
            className={`mt-1 font-mono text-lg font-bold tabular-nums ${
              summary.target_reached_count > 0
                ? "text-emerald-400"
                : "text-slate-300"
            }`}
          >
            {summary.target_reached_count}{" "}
            <span className="font-sans text-xs font-normal text-slate-400">
              item(ns)
            </span>
          </p>
        </div>

        <div className="py-3.5 sm:pl-4">
          <p className="text-xs text-slate-400">Prontos p/ Price Tracker</p>
          <p className="mt-1 font-mono text-lg font-bold text-slate-200 tabular-nums">
            {summary.tracked_count}{" "}
            <span className="font-sans text-xs font-normal text-slate-400">
              monitorado(s)
            </span>
          </p>
        </div>
      </div>

      {/* 2. Filter Rail + Search + Primary CTA */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveFilter("planned")}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              activeFilter === "planned"
                ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                : "hover:bg-hover border border-transparent text-slate-400 hover:text-slate-100"
            }`}
          >
            Planejadas ({summary.planned_count})
          </button>

          {WISHLIST_IMPORTANCE_ORDER.map((imp) => {
            const meta = WISHLIST_IMPORTANCE_META[imp];
            const active = activeFilter === imp;
            return (
              <button
                key={imp}
                type="button"
                onClick={() => setActiveFilter(imp)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                    : "hover:bg-hover border border-transparent text-slate-400 hover:text-slate-100"
                }`}
              >
                {meta.shortLabel}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setActiveFilter("purchased")}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              activeFilter === "purchased"
                ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                : "hover:bg-hover border border-transparent text-slate-400 hover:text-slate-100"
            }`}
          >
            Compradas ({summary.purchased_count})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {expenseCategories.length > 0 && (
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filtrar compras futuras por categoria"
              className="border-edge bg-well focus:border-accent rounded-lg border px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none"
            >
              <option value="all">Todas as categorias</option>
              {expenseCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          )}

          <div className="relative min-w-[180px] flex-1 sm:flex-initial">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar item ou loja…"
              className="border-edge bg-well focus:border-accent w-full rounded-lg border py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={onOpenNewItem}
            className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Nova compra futura
          </button>
        </div>
      </div>

      {/* 3. Flat Hairline List */}
      {loading && items.length === 0 ? (
        <div className="space-y-2.5 py-4">
          <div className="bg-well h-14 animate-pulse rounded-lg" />
          <div className="bg-well h-14 animate-pulse rounded-lg" />
          <div className="bg-well h-14 animate-pulse rounded-lg" />
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="border-hairline flex flex-col items-center justify-center rounded-xl border border-dashed py-12 text-center">
          <ShoppingBag className="text-accent mb-2 h-6 w-6 opacity-80" />
          <p className="text-sm font-semibold text-slate-200">
            {items.length === 0
              ? "Nenhuma compra futura cadastrada ainda"
              : "Nenhum item corresponde a este filtro"}
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-400">
            Planeje aquisições com preço atual, preço-alvo, link da loja,
            categoria e nível de importância — já preparado para histórico de
            preços.
          </p>
          {items.length === 0 && (
            <button
              type="button"
              onClick={onOpenNewItem}
              className="bg-brand hover:bg-brand-hover text-brand-fg mt-4 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Adicionar primeira compra futura
            </button>
          )}
        </div>
      ) : (
        <div className="divide-hairline border-hairline divide-y border-y">
          {visibleItems.map((item) => {
            const meta = WISHLIST_IMPORTANCE_META[item.importance];
            const currentPrice = toNumericAmount(item.current_price);
            const targetPrice =
              item.target_price !== null
                ? toNumericAmount(item.target_price)
                : null;
            const lowestPrice = toNumericAmount(item.lowest_observed_price);
            const hitTarget =
              item.status === "planned" &&
              targetPrice !== null &&
              currentPrice <= targetPrice;
            const hasDropped = lowestPrice < currentPrice;
            const isPurchasing = purchasingItemId === item.id;
            const isPurchased = item.status === "purchased";

            return (
              <div key={item.id} className="py-3.5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>

                      {item.category_name && (
                        <span className="border-tag-edge bg-tag text-tag-fg inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium">
                          {item.category_color && (
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: item.category_color }}
                            />
                          )}
                          {item.category_name}
                        </span>
                      )}

                      {hitTarget && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-semibold text-emerald-400">
                          <Sparkles className="h-3 w-3" />
                          No preço-alvo!
                        </span>
                      )}

                      {item.price_track_enabled && item.status === "planned" && (
                        <span
                          title="Marcado para monitoramento de preço (Price Tracker)"
                          className="text-accent inline-flex items-center gap-1 text-[11px] font-medium"
                        >
                          <BellRing className="h-3 w-3" />
                          Tracker ativo
                        </span>
                      )}

                      {isPurchased && item.purchased_at && (
                        <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-400 tabular-nums">
                          Comprado em {formatDateBR(item.purchased_at.slice(0, 10))}
                        </span>
                      )}
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-baseline gap-2.5">
                      <button
                        type="button"
                        onClick={() => onEditItem(item)}
                        className={`hover:text-accent text-left text-sm font-semibold transition-colors ${
                          isPurchased
                            ? "text-slate-400 line-through"
                            : "text-slate-50"
                        }`}
                      >
                        {item.name}
                      </button>

                      {item.url && (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-accent hover:text-accent-hover inline-flex items-center gap-1 text-xs font-medium transition-colors"
                        >
                          <span>{item.store_name || "Abrir link"}</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>

                    {item.notes && (
                      <p className="mt-1 line-clamp-1 text-xs text-slate-400">
                        {item.notes}
                      </p>
                    )}
                  </div>

                  {/* Right Rail: Price + Target/Lowest + Purchase Action */}
                  <div className="flex items-center justify-between gap-4 sm:justify-end">
                    <div className="text-left sm:text-right">
                      <p className="font-mono text-base font-bold text-slate-50 tabular-nums">
                        {formatCurrencyBRL(currentPrice)}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400 tabular-nums sm:justify-end">
                        {targetPrice !== null && (
                          <span
                            className={
                              hitTarget ? "font-semibold text-emerald-400" : ""
                            }
                          >
                            Alvo {formatCurrencyBRL(targetPrice)}
                          </span>
                        )}
                        {(hasDropped || item.price_snapshots_count > 1) && (
                          <span className="inline-flex items-center gap-0.5 text-emerald-400">
                            <TrendingDown className="h-3 w-3" />
                            Mín {formatCurrencyBRL(lowestPrice)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {!isPurchased && !isPurchasing && (
                        <button
                          type="button"
                          onClick={() => openInlinePurchase(item)}
                          title="Marcar como comprado e lançar despesa nas Finanças"
                          className="border-edge bg-panel hover:border-accent/60 hover:bg-hover inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors"
                        >
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          Comprei
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onEditItem(item)}
                        className="hover:bg-hover rounded-lg px-2 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:text-slate-100"
                      >
                        Editar
                      </button>
                    </div>
                  </div>
                </div>

                {/* Inline 1-step purchase confirmation */}
                {isPurchasing && (
                  <div className="border-edge bg-well mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-lg border px-3 py-2.5">
                    <span className="text-xs font-medium text-slate-200">
                      Confirmar compra e lançar despesa no extrato:
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1.5 text-xs text-slate-400">
                        <span>Valor pago (R$)</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={paidAmountInput}
                          onChange={(e) => setPaidAmountInput(e.target.value)}
                          className="border-edge bg-panel focus:border-accent w-28 rounded-md border px-2 py-1 font-mono text-xs text-slate-100 tabular-nums focus:outline-none"
                        />
                      </label>
                      <input
                        type="date"
                        value={purchaseDateInput}
                        onChange={(e) => setPurchaseDateInput(e.target.value)}
                        aria-label="Data da compra"
                        className="border-edge bg-panel focus:border-accent rounded-md border px-2 py-1 font-mono text-xs text-slate-100 tabular-nums focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={submittingPurchase}
                        onClick={() => void submitInlinePurchase(item)}
                        className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1 rounded-md px-3 py-1 text-xs font-bold transition-colors disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {submittingPurchase ? "Lançando…" : "Confirmar"}
                      </button>
                      <button
                        type="button"
                        disabled={submittingPurchase}
                        onClick={() => setPurchasingItemId(null)}
                        aria-label="Cancelar confirmação de compra"
                        className="hover:bg-hover rounded-md p-1 text-slate-400 hover:text-slate-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
