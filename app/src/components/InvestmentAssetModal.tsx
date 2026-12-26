import { useEffect, useState, type FormEvent } from "react";
import { Landmark, X } from "lucide-react";

import {
  parsePtBrAmount,
  todayIsoDate,
  toNumericAmount,
} from "../lib/formatters";
import {
  INVESTMENT_CLASS_META,
  INVESTMENT_CLASS_ORDER,
  INVESTMENT_INDEXER_META,
  type InvestmentAsset,
  type InvestmentAssetClass,
  type InvestmentAssetCreate,
  type InvestmentAssetUpdate,
  type InvestmentIndexer,
} from "../types/finance";

interface InvestmentAssetModalProps {
  open: boolean;
  asset: InvestmentAsset | null;
  onClose: () => void;
  onCreate: (payload: InvestmentAssetCreate) => Promise<void>;
  onUpdate: (id: string, payload: InvestmentAssetUpdate) => Promise<void>;
}

const ASSET_PRESETS: Array<{
  label: string;
  name: string;
  assetClass: InvestmentAssetClass;
  institution: string;
  indexer: InvestmentIndexer;
  rate: string;
  taxExempt: boolean;
  liquidity: string;
}> = [
  {
    label: "Caixinha 100% CDI",
    name: "Caixinha Reserva",
    assetClass: "emergency_reserve",
    institution: "Nubank",
    indexer: "cdi",
    rate: "100",
    taxExempt: false,
    liquidity: "Diária",
  },
  {
    label: "CDB 110% CDI",
    name: "CDB 110% CDI",
    assetClass: "fixed_income",
    institution: "Inter",
    indexer: "cdi",
    rate: "110",
    taxExempt: false,
    liquidity: "Diária",
  },
  {
    label: "LCI/LCA Isento",
    name: "LCI 92% CDI",
    assetClass: "fixed_income",
    institution: "",
    indexer: "cdi",
    rate: "92",
    taxExempt: true,
    liquidity: "No vencimento",
  },
  {
    label: "Tesouro Selic",
    name: "Tesouro Selic",
    assetClass: "emergency_reserve",
    institution: "Tesouro Direto",
    indexer: "selic",
    rate: "100",
    taxExempt: false,
    liquidity: "D+1",
  },
  {
    label: "Poupança",
    name: "Poupança",
    assetClass: "emergency_reserve",
    institution: "",
    indexer: "poupanca",
    rate: "",
    taxExempt: true,
    liquidity: "Imediata",
  },
  {
    label: "FIIs",
    name: "Carteira FIIs",
    assetClass: "fiis",
    institution: "",
    indexer: "manual",
    rate: "",
    taxExempt: true,
    liquidity: "D+2",
  },
  {
    label: "Ações",
    name: "Carteira Ações",
    assetClass: "stocks",
    institution: "",
    indexer: "manual",
    rate: "",
    taxExempt: false,
    liquidity: "D+2",
  },
];

const INDEXER_OPTIONS: InvestmentIndexer[] = [
  "cdi",
  "selic",
  "poupanca",
  "ipca",
  "prefixado",
  "manual",
];

export function InvestmentAssetModal({
  open,
  asset,
  onClose,
  onCreate,
  onUpdate,
}: InvestmentAssetModalProps) {
  const [name, setName] = useState("");
  const [assetClass, setAssetClass] =
    useState<InvestmentAssetClass>("emergency_reserve");
  const [institution, setInstitution] = useState("");
  const [ticker, setTicker] = useState("");
  const [indexer, setIndexer] = useState<InvestmentIndexer>("cdi");
  const [indexerRateRaw, setIndexerRateRaw] = useState("100");
  const [taxExempt, setTaxExempt] = useState(false);
  const [liquidityLabel, setLiquidityLabel] = useState("Diária");
  const [maturityDate, setMaturityDate] = useState("");
  const [initialAmountRaw, setInitialAmountRaw] = useState("");
  const [initialDate, setInitialDate] = useState(todayIsoDate());
  const [manualBalanceRaw, setManualBalanceRaw] = useState("");
  const [manualBalanceOn, setManualBalanceOn] = useState(todayIsoDate());
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    if (asset) {
      setName(asset.name);
      setAssetClass(asset.asset_class);
      setInstitution(asset.institution ?? "");
      setTicker(asset.ticker ?? "");
      setIndexer(asset.indexer);
      setIndexerRateRaw(
        asset.indexer_rate !== null
          ? String(toNumericAmount(asset.indexer_rate)).replace(".", ",")
          : "",
      );
      setTaxExempt(asset.tax_exempt);
      setLiquidityLabel(asset.liquidity_label ?? "");
      setMaturityDate(asset.maturity_date ?? "");
      setManualBalanceRaw(
        asset.manual_balance !== null
          ? toNumericAmount(asset.manual_balance).toFixed(2).replace(".", ",")
          : "",
      );
      setManualBalanceOn(asset.manual_balance_on ?? todayIsoDate());
      setInitialAmountRaw("");
      setInitialDate(todayIsoDate());
      setNotes(asset.notes ?? "");
    } else {
      setName("");
      setAssetClass("emergency_reserve");
      setInstitution("");
      setTicker("");
      setIndexer("cdi");
      setIndexerRateRaw("100");
      setTaxExempt(false);
      setLiquidityLabel("Diária");
      setMaturityDate("");
      setInitialAmountRaw("");
      setInitialDate(todayIsoDate());
      setManualBalanceRaw("");
      setManualBalanceOn(todayIsoDate());
      setNotes("");
    }
    setError(null);
  }, [asset, open]);

  if (!open) {
    return null;
  }

  const indexerMeta = INVESTMENT_INDEXER_META[indexer];

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedName = name.trim();
    if (!cleanedName) {
      setError("Informe o nome do ativo ou caixinha.");
      return;
    }

    let parsedRate: number | null = null;
    if (indexer !== "manual" && indexer !== "poupanca") {
      if (indexerRateRaw.trim()) {
        parsedRate = parsePtBrAmount(indexerRateRaw);
        if (parsedRate === null || parsedRate <= 0) {
          setError("Informe uma taxa válida maior que zero.");
          return;
        }
      } else if (indexerMeta.needsRate) {
        setError(`Informe ${indexerMeta.rateLabel.toLowerCase()}.`);
        return;
      }
    }

    setSubmitting(true);
    setError(null);
    try {
      if (asset) {
        let parsedManualBal: number | null = null;
        if (manualBalanceRaw.trim()) {
          parsedManualBal = parsePtBrAmount(manualBalanceRaw);
          if (parsedManualBal === null || parsedManualBal < 0) {
            setError("Saldo real calibrado deve ser maior ou igual a zero.");
            setSubmitting(false);
            return;
          }
        }
        await onUpdate(asset.id, {
          name: cleanedName,
          asset_class: assetClass,
          institution: institution.trim() || null,
          ticker: ticker.trim() || null,
          indexer,
          indexer_rate: parsedRate,
          tax_exempt: taxExempt,
          liquidity_label: liquidityLabel.trim() || null,
          maturity_date: maturityDate || null,
          manual_balance: parsedManualBal,
          manual_balance_on:
            parsedManualBal !== null ? manualBalanceOn || todayIsoDate() : null,
          notes: notes.trim() || null,
        });
      } else {
        let parsedInitial: number | null = null;
        if (initialAmountRaw.trim()) {
          parsedInitial = parsePtBrAmount(initialAmountRaw);
          if (parsedInitial === null || parsedInitial <= 0) {
            setError("Aporte inicial deve ser maior que zero.");
            setSubmitting(false);
            return;
          }
        }
        await onCreate({
          name: cleanedName,
          asset_class: assetClass,
          institution: institution.trim() || null,
          ticker: ticker.trim() || null,
          indexer,
          indexer_rate: parsedRate,
          tax_exempt: taxExempt,
          liquidity_label: liquidityLabel.trim() || null,
          maturity_date: maturityDate || null,
          notes: notes.trim() || null,
          initial_amount: parsedInitial,
          initial_date: parsedInitial !== null ? initialDate || todayIsoDate() : null,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar ativo.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inv-asset-modal-title"
    >
      <div className="bg-panel border-hairline corvo-surface-enter flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border shadow-2xl sm:rounded-2xl">
        <div className="border-hairline flex items-center justify-between border-b px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Landmark className="text-accent h-4.5 w-4.5" />
            <h2
              id="inv-asset-modal-title"
              className="text-base font-bold text-slate-50"
            >
              {asset ? "Editar ativo / posição" : "Novo ativo ou caixinha"}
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

        <form
          onSubmit={handleSubmit}
          className="space-y-3.5 overflow-y-auto overscroll-contain p-5"
        >
          {!asset && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-slate-400">
                Atalhos rápidos
              </span>
              <div className="flex flex-wrap gap-1.5">
                {ASSET_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setName(preset.name);
                      setAssetClass(preset.assetClass);
                      setInstitution(preset.institution);
                      setIndexer(preset.indexer);
                      setIndexerRateRaw(preset.rate);
                      setTaxExempt(preset.taxExempt);
                      setLiquidityLabel(preset.liquidity);
                    }}
                    className="border-edge bg-well hover:bg-hover rounded-md border px-2 py-1 text-[11px] font-medium text-slate-200 transition-colors"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="inv-name"
              className="mb-1 block text-xs font-medium text-slate-400"
            >
              Nome do ativo ou caixinha
            </label>
            <input
              id="inv-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Caixinha Nubank, CDB Inter 110% CDI, MXRF11"
              maxLength={140}
              disabled={submitting}
              className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="inv-class"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                Classe
              </label>
              <select
                id="inv-class"
                value={assetClass}
                onChange={(e) =>
                  setAssetClass(e.target.value as InvestmentAssetClass)
                }
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-sm text-slate-100 focus:outline-none"
              >
                {INVESTMENT_CLASS_ORDER.map((cls) => (
                  <option key={cls} value={cls}>
                    {INVESTMENT_CLASS_META[cls].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="inv-institution"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                Instituição (opc.)
              </label>
              <input
                id="inv-institution"
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                placeholder="Nubank, Inter, XP…"
                maxLength={100}
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="inv-ticker"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                Ticker (opc.)
              </label>
              <input
                id="inv-ticker"
                type="text"
                value={ticker}
                onChange={(e) => setTicker(e.target.value.toUpperCase())}
                placeholder="MXRF11, BTC…"
                maxLength={24}
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 uppercase placeholder:text-slate-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Indexer selector */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-400">
              Rentabilidade / Indexador (atualizado diariamente pelo BCB)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {INDEXER_OPTIONS.map((idxKey) => {
                const selected = indexer === idxKey;
                return (
                  <button
                    key={idxKey}
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setIndexer(idxKey);
                      if (idxKey === "cdi" && !indexerRateRaw) {
                        setIndexerRateRaw("100");
                      } else if (idxKey === "selic" && !indexerRateRaw) {
                        setIndexerRateRaw("100");
                      } else if (idxKey === "poupanca") {
                        setIndexerRateRaw("");
                        setTaxExempt(true);
                      } else if (idxKey === "manual") {
                        setIndexerRateRaw("");
                      }
                    }}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      selected
                        ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge"
                        : "border-edge bg-well hover:bg-hover text-slate-400 hover:text-slate-100"
                    }`}
                  >
                    {INVESTMENT_INDEXER_META[idxKey].label}
                  </button>
                );
              })}
            </div>
          </div>

          {indexer !== "manual" && indexer !== "poupanca" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
              <div>
                <label
                  htmlFor="inv-rate"
                  className="mb-1 block text-xs font-medium text-slate-400"
                >
                  {indexerMeta.rateLabel}
                </label>
                <input
                  id="inv-rate"
                  type="text"
                  inputMode="decimal"
                  value={indexerRateRaw}
                  onChange={(e) => setIndexerRateRaw(e.target.value)}
                  placeholder={indexerMeta.ratePlaceholder}
                  disabled={submitting}
                  className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <label className="border-edge bg-well flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={taxExempt}
                  onChange={(e) => setTaxExempt(e.target.checked)}
                  disabled={submitting}
                  className="accent-amber-500"
                />
                <span>Isento de IR (LCI / LCA / CRI)</span>
              </label>
            </div>
          )}

          {indexer === "poupanca" && (
            <p className="border-hairline bg-well rounded-lg border px-3 py-2 text-[11px] text-slate-400">
              Poupança (Série BCB 195): rende{" "}
              <strong className="text-slate-200">0,5% a.m. + TR</strong> quando
              a Selic está acima de 8,5% a.a. (ou 70% da Selic + TR abaixo
              disso), creditado no{" "}
              <strong className="text-slate-200">aniversário mensal</strong> e{" "}
              <strong className="text-emerald-400">isento de IR</strong>.
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="inv-liquidity"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                Liquidez (opc.)
              </label>
              <input
                id="inv-liquidity"
                type="text"
                value={liquidityLabel}
                onChange={(e) => setLiquidityLabel(e.target.value)}
                placeholder="Diária, D+1, No vencimento"
                maxLength={60}
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="inv-maturity"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                Vencimento (opc.)
              </label>
              <input
                id="inv-maturity"
                type="date"
                value={maturityDate}
                onChange={(e) => setMaturityDate(e.target.value)}
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:outline-none"
              />
            </div>
          </div>

          {!asset ? (
            <div className="border-hairline border-t pt-3">
              <p className="mb-2 text-xs font-semibold text-slate-300">
                Aporte inicial (opcional)
              </p>
              {indexer === "poupanca" && (
            <p className="border-hairline bg-well rounded-lg border px-3 py-2 text-[11px] text-slate-400">
              Poupança (Série BCB 195): rende{" "}
              <strong className="text-slate-200">0,5% a.m. + TR</strong> quando
              a Selic está acima de 8,5% a.a. (ou 70% da Selic + TR abaixo
              disso), creditado no{" "}
              <strong className="text-slate-200">aniversário mensal</strong> e{" "}
              <strong className="text-emerald-400">isento de IR</strong>.
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="inv-initial-amount"
                    className="mb-1 block text-xs font-medium text-slate-400"
                  >
                    Valor inicial (R$)
                  </label>
                  <input
                    id="inv-initial-amount"
                    type="text"
                    inputMode="decimal"
                    value={initialAmountRaw}
                    onChange={(e) => setInitialAmountRaw(e.target.value)}
                    placeholder="1.000,00"
                    disabled={submitting}
                    className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums placeholder:text-slate-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="inv-initial-date"
                    className="mb-1 block text-xs font-medium text-slate-400"
                  >
                    Data do aporte
                  </label>
                  <input
                    id="inv-initial-date"
                    type="date"
                    value={initialDate}
                    onChange={(e) => setInitialDate(e.target.value)}
                    disabled={submitting}
                    className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:outline-none"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="border-hairline border-t pt-3">
              <p className="mb-1 text-xs font-semibold text-slate-300">
                {indexer === "manual"
                  ? "Posição atual de mercado"
                  : "Calibração manual de saldo (opcional)"}
              </p>
              <p className="mb-2 text-[11px] text-slate-400">
                {indexer === "manual"
                  ? "Informe o saldo atualizado na corretora para acompanhar rentabilidade."
                  : "Deixe em branco para cálculo 100% automático pelos aportes, ou informe o saldo exato do banco para recalibrar o ponto de partida."}
              </p>
              {indexer === "poupanca" && (
            <p className="border-hairline bg-well rounded-lg border px-3 py-2 text-[11px] text-slate-400">
              Poupança (Série BCB 195): rende{" "}
              <strong className="text-slate-200">0,5% a.m. + TR</strong> quando
              a Selic está acima de 8,5% a.a. (ou 70% da Selic + TR abaixo
              disso), creditado no{" "}
              <strong className="text-slate-200">aniversário mensal</strong> e{" "}
              <strong className="text-emerald-400">isento de IR</strong>.
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="inv-manual-bal"
                    className="mb-1 block text-xs font-medium text-slate-400"
                  >
                    Saldo atual (R$)
                  </label>
                  <input
                    id="inv-manual-bal"
                    type="text"
                    inputMode="decimal"
                    value={manualBalanceRaw}
                    onChange={(e) => setManualBalanceRaw(e.target.value)}
                    placeholder="Ex.: 5.420,18"
                    disabled={submitting}
                    className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums placeholder:text-slate-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="inv-manual-date"
                    className="mb-1 block text-xs font-medium text-slate-400"
                  >
                    Data de referência
                  </label>
                  <input
                    id="inv-manual-date"
                    type="date"
                    value={manualBalanceOn}
                    onChange={(e) => setManualBalanceOn(e.target.value)}
                    disabled={submitting}
                    className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="inv-notes"
              className="mb-1 block text-xs font-medium text-slate-400"
            >
              Observações (opcional)
            </label>
            <textarea
              id="inv-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={submitting}
              className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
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
              {submitting ? "Salvando…" : asset ? "Salvar alterações" : "Salvar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
