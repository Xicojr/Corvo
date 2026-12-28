import { useState, type FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, CreditCard, X } from "lucide-react";

import {
  computeInvoiceMonthForPurchase,
  formatCurrencyBRL,
  formatInvoiceMonthShortBR,
  parsePtBrAmount,
  todayIsoDate,
} from "../lib/formatters";
import {
  PAYMENT_METHOD_META,
  PAYMENT_METHOD_ORDER,
  type Category,
  type FinancialCard,
  type FinancialKind,
  type PaymentMethod,
  type TransactionCreate,
} from "../types/finance";

interface TransactionModalProps {
  open: boolean;
  categories: Category[];
  cards: FinancialCard[];
  onClose: () => void;
  onSubmit: (payload: TransactionCreate) => Promise<void>;
  onOpenCards?: () => void;
}

export function TransactionModal({
  open,
  categories,
  cards,
  onClose,
  onSubmit,
  onOpenCards,
}: TransactionModalProps) {
  const [kind, setKind] = useState<FinancialKind>("expense");
  const [description, setDescription] = useState("");
  const [amountRaw, setAmountRaw] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("pix");
  const [cardId, setCardId] = useState<string>("");
  const [paidByName, setPaidByName] = useState<string>("");
  const [installments, setInstallments] = useState<number>(1);
  const [occurredOn, setOccurredOn] = useState<string>(todayIsoDate());
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return null;
  }

  const availableCategories = categories.filter((c) => c.kind === kind);
  const activeCards = cards.filter((c) => c.is_active);
  const supportsCard = PAYMENT_METHOD_META[paymentMethod].supportsCard;
  const availableMethods =
    kind === "income"
      ? PAYMENT_METHOD_ORDER.filter((m) => m !== "credit_card")
      : PAYMENT_METHOD_ORDER;

  const handleKindChange = (nextKind: FinancialKind) => {
    setKind(nextKind);
    setCategoryId("");
    if (nextKind === "income" && paymentMethod === "credit_card") {
      setPaymentMethod("pix");
      setCardId("");
    }
  };

  const handlePaymentMethodChange = (nextMethod: PaymentMethod) => {
    setPaymentMethod(nextMethod);
    if (!PAYMENT_METHOD_META[nextMethod].supportsCard) {
      setCardId("");
    }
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

    const isThirdParty = kind === "expense" && cardId === "__third_party__";

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        kind,
        description: cleanedDesc,
        amount: parsedAmount,
        category_id: categoryId || null,
        payment_method: paymentMethod,
        card_id: supportsCard && cardId && !isThirdParty ? cardId : null,
        installments,
        occurred_on: occurredOn,
        notes: notes.trim() || null,
        source: "manual",
        paid_by_third_party: isThirdParty,
        paid_by_name: isThirdParty ? paidByName.trim() || null : null,
      });
      setDescription("");
      setAmountRaw("");
      setCategoryId("");
      setPaymentMethod("pix");
      setCardId("");
      setPaidByName("");
      setInstallments(1);
      setNotes("");
      setOccurredOn(todayIsoDate());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar lançamento.");
    } finally {
      setSubmitting(false);
    }
  };

  const selectedCard = activeCards.find((c) => c.id === cardId);
  const parsedAmountPreview = parsePtBrAmount(amountRaw);
  const estimatedInvoiceMonth =
    selectedCard && paymentMethod === "credit_card"
      ? computeInvoiceMonthForPurchase(occurredOn, selectedCard.closing_day)
      : null;
  const installmentPreview =
    installments > 1 &&
    parsedAmountPreview !== null &&
    parsedAmountPreview > 0
      ? parsedAmountPreview / installments
      : null;
  const isFutureScheduled =
    occurredOn > todayIsoDate() && paymentMethod !== "credit_card";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-modal-title"
    >
      <div className="bg-panel border-hairline corvo-surface-enter flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border shadow-2xl sm:rounded-2xl">
        <div className="border-hairline flex items-center justify-between border-b px-5 py-4">
          <h2 id="tx-modal-title" className="text-base font-bold text-slate-50">
            Novo lançamento
          </h2>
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
          <div className="bg-well border-edge grid grid-cols-2 gap-1 rounded-lg border p-1">
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleKindChange("expense")}
              className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition ${
                kind === "expense"
                  ? "bg-rose-500/18 text-rose-400 ring-1 ring-rose-500/35"
                  : "text-slate-400 hover:text-slate-100"
              }`}
            >
              <ArrowDownLeft className="h-3.5 w-3.5" />
              Despesa
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleKindChange("income")}
              className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition ${
                kind === "income"
                  ? "bg-emerald-500/18 text-emerald-400 ring-1 ring-emerald-500/35"
                  : "text-slate-400 hover:text-slate-100"
              }`}
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              Receita
            </button>
          </div>

          <div>
            <label
              htmlFor="tx-description"
              className="mb-1 block text-xs font-medium text-slate-400"
            >
              Descrição
            </label>
            <input
              id="tx-description"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex.: Supermercado, Salário"
              disabled={submitting}
              className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="tx-amount"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                Valor (R$)
              </label>
              <input
                id="tx-amount"
                type="text"
                inputMode="decimal"
                value={amountRaw}
                onChange={(e) => setAmountRaw(e.target.value)}
                placeholder="125,50"
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums placeholder:text-slate-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="tx-date"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                Data
              </label>
              <input
                id="tx-date"
                type="date"
                value={occurredOn}
                onChange={(e) => setOccurredOn(e.target.value)}
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 focus:outline-none"
              />
            </div>
          </div>

          {/* Payment method selector */}
          <div>
            <span className="mb-1.5 block text-xs font-medium text-slate-400">
              {kind === "income" ? "Como recebeu" : "Como foi pago"}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {availableMethods.map((method) => {
                const selected = paymentMethod === method;
                return (
                  <button
                    key={method}
                    type="button"
                    disabled={submitting}
                    onClick={() => handlePaymentMethodChange(method)}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      selected
                        ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge"
                        : "border-edge bg-well hover:bg-hover text-slate-400 hover:text-slate-100"
                    }`}
                  >
                    {PAYMENT_METHOD_META[method].shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Card / Account selector for Credit / Debit */}
          {supportsCard && (
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label
                  htmlFor="tx-card"
                  className="text-xs font-medium text-slate-400"
                >
                  Cartão / Conta (opcional)
                </label>
                {onOpenCards && (
                  <button
                    type="button"
                    onClick={onOpenCards}
                    className="text-accent hover:text-accent-hover inline-flex items-center gap-1 text-[11px] font-semibold"
                  >
                    <CreditCard className="h-3 w-3" />
                    Gerenciar cartões
                  </button>
                )}
              </div>
              <select
                id="tx-card"
                value={cardId}
                onChange={(e) => setCardId(e.target.value)}
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-sm text-slate-100 focus:outline-none"
              >
                <option value="">Sem conta / cartão específico</option>
                {activeCards.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                {kind === "expense" && (
                  <option value="__third_party__">
                    Outra pessoa (não desconta do meu saldo)
                  </option>
                )}
              </select>
              {kind === "expense" && cardId === "__third_party__" && (
                <div className="mt-2">
                  <input
                    type="text"
                    value={paidByName}
                    onChange={(e) => setPaidByName(e.target.value)}
                    placeholder="Quem pagou? (opcional, ex.: Marina)"
                    disabled={submitting}
                    className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
              )}
              {selectedCard && paymentMethod === "credit_card" && (
                <p className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-400 tabular-nums">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: selectedCard.color ?? "#75889E",
                    }}
                  />
                  Fecha dia {String(selectedCard.closing_day).padStart(2, "0")}{" "}
                  · Vence dia {String(selectedCard.due_day).padStart(2, "0")}
                  {estimatedInvoiceMonth
                    ? ` · Fatura ${formatInvoiceMonthShortBR(estimatedInvoiceMonth)}`
                    : ""}
                </p>
              )}
            </div>
          )}

          {/* Optional Installments selector for all payment methods & incomes */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[120px_1fr] sm:items-end">
            <div>
              <label
                htmlFor="tx-installments"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                Parcelas
              </label>
              <select
                id="tx-installments"
                value={installments}
                onChange={(e) => setInstallments(Number(e.target.value))}
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:outline-none"
              >
                {Array.from({ length: 24 }, (_, idx) => idx + 1).map((num) => (
                  <option key={num} value={num}>
                    {num}x
                  </option>
                ))}
              </select>
            </div>
            <p className="pb-2 font-mono text-[11px] text-slate-400 tabular-nums">
              {installments === 1
                ? paymentMethod === "credit_card"
                  ? "À vista na fatura"
                  : "Lançamento único"
                : installmentPreview !== null
                  ? `${installments}x de ~${formatCurrencyBRL(installmentPreview)}${
                      estimatedInvoiceMonth
                        ? ` · 1ª em ${formatInvoiceMonthShortBR(estimatedInvoiceMonth)}`
                        : " · mensais consecutivas"
                    }`
                  : `${installments} parcelas mensais consecutivas`}
            </p>
          </div>

          {isFutureScheduled && (
            <p className="border-hairline bg-well rounded-lg border px-3 py-2 text-[11px] text-slate-300">
              Data futura: será salvo como{" "}
              <strong className="text-accent font-semibold">
                {kind === "income"
                  ? "A receber (Previsto)"
                  : "A pagar (Previsto)"}
              </strong>{" "}
              e não entra no saldo atual até você confirmar.
            </p>
          )}

          <div>
            <label
              htmlFor="tx-category"
              className="mb-1 block text-xs font-medium text-slate-400"
            >
              Categoria (opcional)
            </label>
            <select
              id="tx-category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              disabled={submitting}
              className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-sm text-slate-100 focus:outline-none"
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
            <label
              htmlFor="tx-notes"
              className="mb-1 block text-xs font-medium text-slate-400"
            >
              Observações (opcional)
            </label>
            <textarea
              id="tx-notes"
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
              {submitting ? "Salvando…" : "Salvar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
