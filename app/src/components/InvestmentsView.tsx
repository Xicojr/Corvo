import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Coins,
  Landmark,
  Pencil,
  Plus,
  Trash2,
  TrendingUp,
} from "lucide-react";

import {
  formatCurrencyBRL,
  formatDateBR,
  formatInvoiceMonthShortBR,
  toNumericAmount,
} from "../lib/formatters";
import {
  formatIndexerBadge,
  INVESTMENT_CLASS_META,
  INVESTMENT_CLASS_ORDER,
  type InvestmentAsset,
  type InvestmentAssetClass,
  type InvestmentMovement,
  type InvestmentsOverview,
} from "../types/finance";

interface InvestmentsViewProps {
  overview: InvestmentsOverview | null;
  loading: boolean;
  onOpenNewAsset: () => void;
  onEditAsset: (asset: InvestmentAsset) => void;
  onDeleteAsset: (asset: InvestmentAsset) => Promise<void>;
  onOpenMovement: (asset: InvestmentAsset) => void;
  onDeleteMovement: (movement: InvestmentMovement) => Promise<void>;
}

function formatRatePct(value: string | number | null): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const num = toNumericAmount(value);
  return `${num.toFixed(2).replace(".", ",")}%`;
}

export function InvestmentsView({
  overview,
  loading,
  onOpenNewAsset,
  onEditAsset,
  onDeleteAsset,
  onOpenMovement,
  onDeleteMovement,
}: InvestmentsViewProps) {
  const [classFilter, setClassFilter] = useState<InvestmentAssetClass | "all">(
    "all",
  );
  const [confirmDeleteAssetId, setConfirmDeleteAssetId] = useState<
    string | null
  >(null);
  const [confirmDeleteMovId, setConfirmDeleteMovId] = useState<string | null>(
    null,
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  const assets = useMemo(() => overview?.assets ?? [], [overview]);
  const allocation = useMemo(() => overview?.allocation ?? [], [overview]);
  const evolution = useMemo(
    () => overview?.monthly_evolution ?? [],
    [overview],
  );
  const recentMovements = useMemo(
    () => overview?.recent_movements ?? [],
    [overview],
  );
  const summary = overview?.summary;
  const indicators = overview?.indicators;

  const visibleAssets = useMemo(() => {
    if (classFilter === "all") {
      return assets;
    }
    return assets.filter((a) => a.asset_class === classFilter);
  }, [assets, classFilter]);

  const maxEvolutionBalance = useMemo(() => {
    return Math.max(
      1,
      ...evolution.map((pt) =>
        Math.max(
          toNumericAmount(pt.total_balance),
          toNumericAmount(pt.net_invested),
        ),
      ),
    );
  }, [evolution]);

  const totalGross = summary ? toNumericAmount(summary.total_gross_balance) : 0;
  const totalNet = summary ? toNumericAmount(summary.total_net_balance) : 0;
  const totalInvested = summary
    ? toNumericAmount(summary.total_net_invested)
    : 0;
  const totalYield = summary ? toNumericAmount(summary.total_gross_yield) : 0;
  const totalReturnPct = summary?.total_return_pct ?? 0;
  const monthContribs = summary
    ? toNumericAmount(summary.month_contributions)
    : 0;
  const monthRedemptions = summary
    ? toNumericAmount(summary.month_redemptions)
    : 0;

  const cdiLabel = formatRatePct(indicators?.cdi_annual ?? null);
  const selicLabel = formatRatePct(indicators?.selic_annual ?? null);
  const poupancaLabel = formatRatePct(indicators?.poupanca_monthly ?? null);
  const ipcaLabel = formatRatePct(indicators?.ipca_monthly ?? null);

  const handleConfirmDeleteAsset = async (asset: InvestmentAsset) => {
    setBusyId(asset.id);
    try {
      await onDeleteAsset(asset);
      setConfirmDeleteAssetId(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDeleteMovement = async (mov: InvestmentMovement) => {
    setBusyId(mov.id);
    try {
      await onDeleteMovement(mov);
      setConfirmDeleteMovId(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section aria-label="Investimentos e patrimônio" className="space-y-6">
      {/* 1. Passive Automatic BCB Indicators Strip (zero manual refresh button) */}
      {(cdiLabel || selicLabel || poupancaLabel || ipcaLabel) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
            {cdiLabel && (
              <span>
                CDI <strong className="text-slate-200">{cdiLabel} a.a.</strong>
              </span>
            )}
            {selicLabel && (
              <span>
                Selic{" "}
                <strong className="text-slate-200">{selicLabel} a.a.</strong>
              </span>
            )}
            {poupancaLabel && (
              <span>
                Poupança{" "}
                <strong className="text-slate-200">{poupancaLabel} a.m.</strong>
              </span>
            )}
            {ipcaLabel && (
              <span>
                IPCA{" "}
                <strong className="text-slate-200">{ipcaLabel} a.m.</strong>
              </span>
            )}
          </div>
          <span className="text-slate-500">
            Banco Central · atualização diária automática
          </span>
        </div>
      )}

      {/* 2. Flat Editorial Patrimonial Summary Strip */}
      <div className="border-hairline divide-hairline grid grid-cols-2 divide-y border-y lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <div className="py-4 pr-4">
          <p className="text-xs font-medium text-slate-400">Patrimônio bruto</p>
          <p className="mt-1.5 font-mono text-xl font-bold text-slate-50 tabular-nums sm:text-2xl">
            {formatCurrencyBRL(totalGross)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
            {totalGross - totalNet >= 0.01
              ? `Líquido est. ${formatCurrencyBRL(totalNet)}`
              : `${summary?.active_assets_count ?? 0} ativo(s) ativo(s)`}
          </p>
        </div>

        <div className="py-4 pl-4 lg:px-5">
          <p className="text-xs font-medium text-slate-400">Total aportado</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-slate-200 tabular-nums sm:text-2xl">
            {formatCurrencyBRL(totalInvested)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Principal líquido de resgates
          </p>
        </div>

        <div className="py-4 pr-4 lg:px-5">
          <p className="text-xs font-medium text-slate-400">
            Rendimento acumulado
          </p>
          <p
            className={`mt-1.5 font-mono text-xl font-semibold tabular-nums sm:text-2xl ${
              totalYield >= 0 ? "text-emerald-400" : "text-rose-400"
            }`}
          >
            {totalYield >= 0 ? "+" : ""}
            {formatCurrencyBRL(totalYield)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
            {totalReturnPct >= 0 ? "+" : ""}
            {totalReturnPct.toFixed(2).replace(".", ",")}% sobre o aportado
          </p>
        </div>

        <div className="py-4 pl-4 lg:pl-5">
          <p className="text-xs font-medium text-slate-400">Aportes no mês</p>
          <p className="text-accent mt-1.5 font-mono text-xl font-semibold tabular-nums sm:text-2xl">
            +{formatCurrencyBRL(monthContribs)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
            {monthRedemptions > 0
              ? `Resgates: ${formatCurrencyBRL(monthRedemptions)}`
              : "Fora dos gráficos de gastos"}
          </p>
        </div>
      </div>

      {/* 3. Allocation by Asset Class + Monthly Patrimony Evolution */}
      {assets.length > 0 && (
        <div className="border-hairline grid grid-cols-1 gap-8 border-b pb-6 lg:grid-cols-2">
          {/* Asset Class Allocation */}
          <div className="space-y-3">
            <h2 className="text-xs font-bold tracking-wide text-slate-300 uppercase">
              Alocação por classe
            </h2>

            {totalGross > 0 ? (
              <>
                <div className="bg-well flex h-2.5 w-full overflow-hidden rounded-full">
                  {allocation.map((item) => {
                    const meta = INVESTMENT_CLASS_META[item.asset_class];
                    return (
                      <div
                        key={item.asset_class}
                        title={`${meta.label}: ${formatCurrencyBRL(item.total_balance)} (${item.percentage}%)`}
                        style={{
                          width: `${Math.max(item.percentage, 1)}%`,
                          backgroundColor: meta.color,
                        }}
                        className="h-full transition-all duration-300"
                      />
                    );
                  })}
                </div>

                <ul className="divide-hairline divide-y">
                  {allocation.map((item) => {
                    const meta = INVESTMENT_CLASS_META[item.asset_class];
                    return (
                      <li
                        key={item.asset_class}
                        className="flex items-center justify-between gap-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: meta.color }}
                          />
                          <span className="truncate font-medium text-slate-200">
                            {meta.label}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                            ({item.asset_count})
                          </span>
                        </div>
                        <div className="flex shrink-0 items-baseline gap-2.5 font-mono tabular-nums">
                          <span className="font-semibold text-slate-100">
                            {formatCurrencyBRL(item.total_balance)}
                          </span>
                          <span className="w-11 text-right text-[11px] text-slate-400">
                            {item.percentage.toFixed(1).replace(".", ",")}%
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <p className="py-4 text-xs text-slate-500">
                Registre o primeiro aporte em um ativo para ver a alocação.
              </p>
            )}
          </div>

          {/* Monthly Evolution */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold tracking-wide text-slate-300 uppercase">
                Evolução patrimonial (6 meses)
              </h2>
              <span className="flex items-center gap-3 text-[10px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <span className="bg-brand h-2 w-2 rounded-xs" />
                  Patrimônio
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="bg-slate-500/60 h-2 w-2 rounded-xs" />
                  Aportado
                </span>
              </span>
            </div>

            <div className="grid h-40 grid-cols-6 items-end gap-2 pt-4">
              {evolution.map((pt) => {
                const bal = toNumericAmount(pt.total_balance);
                const inv = toNumericAmount(pt.net_invested);
                const balH = Math.max(
                  bal > 0 ? 6 : 2,
                  Math.round((bal / maxEvolutionBalance) * 100),
                );
                const invH = Math.max(
                  inv > 0 ? 4 : 0,
                  Math.round((inv / maxEvolutionBalance) * 100),
                );
                return (
                  <div
                    key={pt.month}
                    title={`${formatInvoiceMonthShortBR(pt.month)} · Patrimônio ${formatCurrencyBRL(bal)} · Aportado ${formatCurrencyBRL(inv)}`}
                    className="flex h-full flex-col items-center justify-end gap-1.5"
                  >
                    <div className="flex h-28 w-full items-end justify-center gap-1">
                      <div
                        className="bg-slate-500/50 w-2.5 rounded-t-sm transition-all duration-300"
                        style={{ height: `${invH}%` }}
                      />
                      <div
                        className="bg-brand w-3.5 rounded-t-sm transition-all duration-300"
                        style={{ height: `${balH}%` }}
                      />
                    </div>
                    <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                      {formatInvoiceMonthShortBR(pt.month)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 4. Assets & Caixinhas Portfolio List */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setClassFilter("all")}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                classFilter === "all"
                  ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                  : "hover:bg-hover border border-transparent text-slate-400 hover:text-slate-100"
              }`}
            >
              Todos ({assets.length})
            </button>
            {INVESTMENT_CLASS_ORDER.filter((cls) =>
              assets.some((a) => a.asset_class === cls),
            ).map((cls) => {
              const meta = INVESTMENT_CLASS_META[cls];
              const active = classFilter === cls;
              return (
                <button
                  key={cls}
                  type="button"
                  onClick={() => setClassFilter(cls)}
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
          </div>
        </div>

        {loading && !overview ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="bg-well h-16 animate-pulse rounded-lg" />
            ))}
          </div>
        ) : visibleAssets.length === 0 ? (
          <div className="border-hairline border-b py-12 text-center">
            <Landmark className="mx-auto h-7 w-7 text-slate-500" />
            <p className="mt-3 text-sm font-semibold text-slate-200">
              Nenhum ativo ou caixinha cadastrado ainda
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Cadastre caixinhas 100% CDI, CDBs 110% CDI, LCI/LCA, Tesouro, FIIs
              ou Ações com atualização automática pelo Banco Central.
            </p>
            <button
              type="button"
              onClick={onOpenNewAsset}
              className="bg-brand hover:bg-brand-hover text-brand-fg mt-4 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Novo ativo / caixinha
            </button>
          </div>
        ) : (
          <ul className="divide-hairline divide-y">
            {visibleAssets.map((asset) => {
              const meta = INVESTMENT_CLASS_META[asset.asset_class];
              const gross = toNumericAmount(asset.gross_balance);
              const net = toNumericAmount(asset.estimated_net_balance);
              const invested = toNumericAmount(asset.net_invested);
              const yld = toNumericAmount(asset.gross_yield);
              const isConfirming = confirmDeleteAssetId === asset.id;

              return (
                <li
                  key={asset.id}
                  className="hover:bg-hover -mx-2 flex flex-col gap-3 rounded-lg px-2 py-3.5 transition-colors sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: asset.color ?? meta.color }}
                      />
                      <p className="truncate text-sm font-semibold text-slate-100">
                        {asset.name}
                      </p>
                      {asset.ticker && (
                        <span className="border-edge bg-well rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-200">
                          {asset.ticker}
                        </span>
                      )}
                      <span className="border-tag-edge bg-tag text-tag-fg rounded-md border px-1.5 py-0.5 text-[10px]">
                        {meta.shortLabel}
                      </span>
                      <span className="border-edge bg-well rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-300 tabular-nums">
                        {formatIndexerBadge(asset.indexer, asset.indexer_rate)}
                      </span>
                      {asset.tax_exempt && (
                        <span className="rounded-md border border-emerald-500/35 bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                          Isento IR
                        </span>
                      )}
                    </div>

                    <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                      Aportado {formatCurrencyBRL(invested)}
                      {asset.institution ? ` · ${asset.institution}` : ""}
                      {asset.liquidity_label
                        ? ` · Liquidez ${asset.liquidity_label}`
                        : ""}
                      {asset.maturity_date
                        ? ` · Vence ${formatDateBR(asset.maturity_date)}`
                        : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                    <div className="text-left sm:text-right">
                      <p className="font-mono text-base font-bold text-slate-50 tabular-nums">
                        {formatCurrencyBRL(gross)}
                      </p>
                      <p
                        className={`font-mono text-[11px] tabular-nums ${
                          yld >= 0 ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {yld >= 0 ? "+" : ""}
                        {formatCurrencyBRL(yld)} (
                        {asset.return_pct >= 0 ? "+" : ""}
                        {asset.return_pct.toFixed(2).replace(".", ",")}%)
                        {gross - net >= 0.01
                          ? ` · Líq. ${formatCurrencyBRL(net)}`
                          : ""}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {isConfirming ? (
                        <div className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 p-0.5">
                          <button
                            type="button"
                            disabled={busyId === asset.id}
                            onClick={() => void handleConfirmDeleteAsset(asset)}
                            className="rounded-md bg-rose-500 px-2 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                          >
                            Remover
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteAssetId(null)}
                            className="hover:bg-hover rounded-md px-2 py-1 text-[11px] text-slate-300"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenMovement(asset)}
                            className="border-edge bg-well hover:bg-hover inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition-colors"
                          >
                            <TrendingUp className="text-accent h-3 w-3" />
                            Aporte / Resgate
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditAsset(asset)}
                            aria-label={`Editar ${asset.name}`}
                            title="Editar ativo ou calibrar saldo"
                            className="hover:bg-hover rounded-md p-1.5 text-slate-400 transition-colors hover:text-slate-100"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteAssetId(asset.id)}
                            aria-label={`Remover ${asset.name}`}
                            title="Remover ativo"
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-rose-500/15 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* 5. Recent Investment Movements */}
      {recentMovements.length > 0 && (
        <div className="border-hairline space-y-3 border-t pt-5">
          <h2 className="text-xs font-bold tracking-wide text-slate-300 uppercase">
            Últimos aportes, resgates e proventos
          </h2>

          <ul className="divide-hairline divide-y">
            {recentMovements.map((mov) => {
              const isConfirming = confirmDeleteMovId === mov.id;
              const isRedemption = mov.movement_type === "redemption";
              const isDividend = mov.movement_type === "dividend";
              const Icon = isRedemption
                ? ArrowDownLeft
                : isDividend
                  ? Coins
                  : ArrowUpRight;

              return (
                <li
                  key={mov.id}
                  className="hover:bg-hover -mx-2 flex flex-wrap items-center justify-between gap-3 rounded-lg px-2 py-2.5 transition-colors"
                >
                  <div className="flex min-w-0 flex-1 items-baseline gap-3">
                    <span className="w-11 shrink-0 font-mono text-xs text-slate-500 tabular-nums">
                      {formatDateBR(mov.occurred_on).slice(0, 5)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-slate-100">
                          {mov.asset_name}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                            isRedemption
                              ? "border-rose-500/35 bg-rose-500/12 text-rose-400"
                              : isDividend
                                ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge"
                                : "border-emerald-500/35 bg-emerald-500/12 text-emerald-400"
                          }`}
                        >
                          <Icon className="h-2.5 w-2.5" />
                          {isRedemption
                            ? "Resgate"
                            : isDividend
                              ? "Provento"
                              : "Aporte"}
                        </span>
                      </div>
                      {mov.notes && (
                        <p className="mt-0.5 truncate text-xs text-slate-500">
                          {mov.notes}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums ${
                        isRedemption ? "text-rose-400" : "text-emerald-400"
                      }`}
                    >
                      {isRedemption ? "-" : "+"}
                      {formatCurrencyBRL(mov.amount)}
                    </span>

                    {isConfirming ? (
                      <div className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 p-0.5">
                        <button
                          type="button"
                          disabled={busyId === mov.id}
                          onClick={() => void handleConfirmDeleteMovement(mov)}
                          className="rounded-md bg-rose-500 px-2 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                        >
                          Excluir
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteMovId(null)}
                          className="hover:bg-hover rounded-md px-2 py-1 text-[11px] text-slate-300"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteMovId(mov.id)}
                        aria-label={`Excluir movimentação de ${mov.asset_name}`}
                        title="Excluir movimentação"
                        className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-rose-500/15 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
