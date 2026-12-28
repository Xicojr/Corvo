import { useEffect, useState, type FormEvent } from "react";
import { Bell, CreditCard, Plus, Repeat, Sparkles, X } from "lucide-react";

import {
  currentYearMonth,
  parsePtBrAmount,
  toNumericAmount,
} from "../lib/formatters";
import {
  PAYMENT_METHOD_META,
  PAYMENT_METHOD_ORDER,
  type Category,
  type FinancialCard,
  type PaymentMethod,
  type RecurringEntry,
  type RecurringEntryCreate,
  type RecurringEntryUpdate,
  type RecurringMode,
} from "../types/finance";

interface RecurringModalProps {
  open: boolean;
  entry: RecurringEntry | null;
  categories: Category[];
  cards: FinancialCard[];
  defaultStartMonth?: string;
  onClose: () => void;
  onCreate: (payload: RecurringEntryCreate) => Promise<void>;
  onUpdate: (id: string, payload: RecurringEntryUpdate) => Promise<void>;
  onOpenCards?: () => void;
}

const QUICK_PRESETS: Array<{
  name: string;
  mode: RecurringMode;
  paymentMethod: PaymentMethod;
  billingDay: number;
}> = [
  { name: "Conta de Luz", mode: "variable", paymentMethod: "pix", billingDay: 10 },
  { name: "Conta de Água", mode: "variable", paymentMethod: "pix", billingDay: 12 },
  { name: "Gás", mode: "variable", paymentMethod: "pix", billingDay: 15 },
  { name: "Condomínio", mode: "variable", paymentMethod: "boleto", billingDay: 10 },
  { name: "Internet", mode: "fixed", paymentMethod: "pix", billingDay: 15 },
  { name: "Streaming", mode: "fixed", paymentMethod: "credit_card", billingDay: 5 },
  { name: "Celular", mode: "fixed", paymentMethod: "credit_card", billingDay: 10 },
  { name: "Academia", mode: "fixed", paymentMethod: "credit_card", billingDay: 8 },
];

export function RecurringModal({
  open,
  entry,
  categories,
  cards,
  defaultStartMonth,
  onClose,
  onCreate,
  onUpdate,
  onOpenCards,
}: RecurringModalProps) {
  const [mode, setMode] = useState<RecurringMode>("fixed");
  const [name, setName] = useState("");
  const [amountRaw, setAmountRaw] = useState("");
  const [billingDay, setBillingDay] = useState("10");
  const [startMonth, setStartMonth] = useState(
    () => defaultStartMonth || currentYearMonth(),
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("credit_card");
  const [cardId, setCardId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [autoDebit, setAutoDebit] = useState(false);
  const [reminderDays, setReminderDays] = useState<number[]>([]);
  const [newReminderDay, setNewReminderDay] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    if (entry) {
      setMode(entry.mode);
      setName(entry.name);
      setAmountRaw(
        entry.expected_amount !== null
          ? toNumericAmount(entry.expected_amount).toFixed(2).replace(".", ",")
          : "",
      );
      setBillingDay(String(entry.billing_day));
      setStartMonth(entry.start_month);
      setPaymentMethod(entry.payment_method);
      setCardId(entry.card_id ?? "");
      setCategoryId(entry.category_id ?? "");
      setAutoDebit(entry.auto_debit);
      setReminderDays(entry.reminder_days ?? []);
      setNewReminderDay("");
      setNotes(entry.notes ?? "");
    } else {
      setMode("fixed");
      setName("");
      setAmountRaw("");
      setBillingDay("10");
      setStartMonth(defaultStartMonth || currentYearMonth());
      setPaymentMethod("credit_card");
      setCardId("");
      setCategoryId("");
      setAutoDebit(true);
      setReminderDays([]);
      setNewReminderDay("");
      setNotes("");
    }
    setError(null);
  }, [defaultStartMonth, entry, open]);

  if (!open) {
    return null;
  }

  const expenseCategories = categories.filter((c) => c.kind === "expense");
  const activeCards = cards.filter(
    (c) => c.is_active || (entry && c.id === entry.card_id),
  );
  const supportsCard = PAYMENT_METHOD_META[paymentMethod].supportsCard;

  const handlePaymentMethodChange = (nextMethod: PaymentMethod) => {
    setPaymentMethod(nextMethod);
    if (!PAYMENT_METHOD_META[nextMethod].supportsCard) {
      setCardId("");
    }
    if (nextMethod === "credit_card") {
      setAutoDebit(true);
      setReminderDays([]);
    }
  };

  const handleAddReminderDay = () => {
    const parsed = Number(newReminderDay);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 31) {
      setError("Informe um dia de lembrete entre 1 e 31.");
      return;
    }
    setError(null);
    setReminderDays((prev) =>
      prev.includes(parsed) ? prev : [...prev, parsed].sort((a, b) => a - b),
    );
    setNewReminderDay("");
  };

  const handleRemoveReminderDay = (day: number) => {
    setReminderDays((prev) => prev.filter((d) => d !== day));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedName = name.trim();
    if (!cleanedName) {
      setError("Informe o nome da assinatura ou conta recorrente.");
      return;
    }

    const parsedDay = Number(billingDay);
    if (!Number.isInteger(parsedDay) || parsedDay < 1 || parsedDay > 31) {
      setError("Dia de cobrança/vencimento deve estar entre 1 e 31.");
      return;
    }

    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(startMonth)) {
      setError("Informe o mês inicial no formato AAAA-MM.");
      return;
    }

    let parsedAmount: number | null = null;
    if (amountRaw.trim()) {
      parsedAmount = parsePtBrAmount(amountRaw);
      if (parsedAmount === null || parsedAmount <= 0) {
        setError("O valor informado deve ser maior que zero.");
        return;
      }
    } else if (mode === "fixed") {
      setError("Assinaturas e contas fixas exigem um valor mensal.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const effectiveAutoDebit =
        paymentMethod === "credit_card" ? true : autoDebit;
      const common = {
        name: cleanedName,
        mode,
        expected_amount: parsedAmount,
        category_id: categoryId || null,
        payment_method: paymentMethod,
        card_id: supportsCard && cardId ? cardId : null,
        billing_day: parsedDay,
        start_month: startMonth,
        auto_debit: effectiveAutoDebit,
        reminder_days: effectiveAutoDebit ? [] : reminderDays,
        notes: notes.trim() || null,
      };
      if (entry) {
        await onUpdate(entry.id, common);
      } else {
        await onCreate(common);
      }
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Erro ao salvar conta recorrente.",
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
      aria-labelledby="rec-modal-title"
    >
      <div className="bg-panel border-hairline corvo-surface-enter flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border shadow-2xl sm:rounded-2xl">
        <div className="border-hairline flex items-center justify-between border-b px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Repeat className="text-accent h-4.5 w-4.5" />
            <h2
              id="rec-modal-title"
              className="text-base font-bold text-slate-50"
            >
              {entry
                ? "Editar recorrência"
                : "Nova assinatura ou conta recorrente"}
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
          {/* Mode Toggle */}
          <div className="bg-well border-edge grid grid-cols-2 gap-1 rounded-lg border p-1">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setMode("fixed")}
              className={`rounded-md py-1.5 text-xs font-semibold transition ${
                mode === "fixed"
                  ? "bg-brand-soft text-brand-soft-fg ring-brand-soft-edge ring-1"
                  : "text-slate-400 hover:text-slate-100"
              }`}
            >
              Fixa / Assinatura
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setMode("variable")}
              className={`rounded-md py-1.5 text-xs font-semibold transition ${
                mode === "variable"
                  ? "bg-brand-soft text-brand-soft-fg ring-brand-soft-edge ring-1"
                  : "text-slate-400 hover:text-slate-100"
              }`}
            >
              Variável (Luz, Água…)
            </button>
          </div>

          <p className="border-hairline bg-well flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] text-slate-400">
            <Sparkles className="text-accent mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              {mode === "fixed"
                ? "Lançamento automático todo mês no dia da cobrança (se vinculada a um cartão no Crédito, entra direto na fatura)."
                : "Todo mês lembra você das contas pendentes e pede para registrar o valor exato que veio na fatura/boleto."}
            </span>
          </p>

          {!entry && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-slate-400">
                Atalhos rápidos
              </span>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setName(preset.name);
                      setMode(preset.mode);
                      handlePaymentMethodChange(preset.paymentMethod);
                      setAutoDebit(preset.paymentMethod === "credit_card");
                      setBillingDay(String(preset.billingDay));
                    }}
                    className="border-edge bg-well hover:bg-hover rounded-md border px-2 py-1 text-[11px] font-medium text-slate-200 transition-colors"
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="rec-name"
              className="mb-1 block text-xs font-medium text-slate-400"
            >
              Nome da assinatura / conta
            </label>
            <input
              id="rec-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                mode === "fixed"
                  ? "Ex.: Spotify, Netflix, Fibra"
                  : "Ex.: Conta de Luz, Água, Condomínio"
              }
              maxLength={160}
              disabled={submitting}
              className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="rec-amount"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                {mode === "fixed"
                  ? "Valor mensal (R$)"
                  : "Estimativa (opc.)"}
              </label>
              <input
                id="rec-amount"
                type="text"
                inputMode="decimal"
                value={amountRaw}
                onChange={(e) => setAmountRaw(e.target.value)}
                placeholder={mode === "fixed" ? "39,90" : "180,00"}
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums placeholder:text-slate-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="rec-day"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                Dia cobrança / venc.
              </label>
              <input
                id="rec-day"
                type="number"
                min={1}
                max={31}
                value={billingDay}
                onChange={(e) => setBillingDay(e.target.value)}
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="rec-start-month"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                Início
              </label>
              <input
                id="rec-start-month"
                type="month"
                value={startMonth}
                onChange={(e) => setStartMonth(e.target.value)}
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:outline-none"
              />
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-slate-400">
              Forma de pagamento
            </span>
            <div className="flex flex-wrap gap-1.5">
              {PAYMENT_METHOD_ORDER.map((method) => {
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

          {supportsCard && (
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label
                  htmlFor="rec-card"
                  className="text-xs font-medium text-slate-400"
                >
                  Cartão / Conta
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
                id="rec-card"
                value={cardId}
                onChange={(e) => setCardId(e.target.value)}
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-sm text-slate-100 focus:outline-none"
              >
                <option value="">Sem cartão específico</option>
                {activeCards.map((card) => (
                  <option key={card.id} value={card.id}>
                    {card.name}
                    {paymentMethod === "credit_card"
                      ? ` (fecha ${String(card.closing_day).padStart(2, "0")} · vence ${String(card.due_day).padStart(2, "0")})`
                      : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          {paymentMethod !== "credit_card" && (
            <div className="border-hairline bg-well space-y-3 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="block text-xs font-semibold text-slate-200">
                    Débito automático
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {autoDebit
                      ? "Lançada automaticamente no dia do vencimento."
                      : "Pagamento manual — você pode programar lembretes."}
                  </span>
                </div>
                <div className="bg-panel border-edge inline-flex rounded-lg border p-0.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setAutoDebit(true);
                      setReminderDays([]);
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      autoDebit
                        ? "bg-brand-soft text-brand-soft-fg"
                        : "text-slate-400 hover:text-slate-100"
                    }`}
                  >
                    Sim
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setAutoDebit(false)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      !autoDebit
                        ? "bg-brand-soft text-brand-soft-fg"
                        : "text-slate-400 hover:text-slate-100"
                    }`}
                  >
                    Não
                  </button>
                </div>
              </div>

              {!autoDebit && (
                <div className="border-hairline space-y-2 border-t pt-2.5">
                  <label
                    htmlFor="rec-reminder-day"
                    className="flex items-center gap-1.5 text-xs font-medium text-slate-300"
                  >
                    <Bell className="text-accent h-3.5 w-3.5" />
                    Dias do mês para lembrar (notificação Push)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="rec-reminder-day"
                      type="number"
                      min={1}
                      max={31}
                      value={newReminderDay}
                      onChange={(e) => setNewReminderDay(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddReminderDay();
                        }
                      }}
                      placeholder="Ex.: 5 ou 12"
                      disabled={submitting}
                      className="border-edge bg-panel focus:border-accent w-28 rounded-lg border px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={submitting || !newReminderDay.trim()}
                      onClick={handleAddReminderDay}
                      className="border-edge bg-panel hover:bg-hover inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Adicionar dia
                    </button>
                  </div>
                  {reminderDays.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {reminderDays.map((day) => (
                        <span
                          key={day}
                          className="border-brand-soft-edge bg-brand-soft text-brand-soft-fg inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
                        >
                          Dia {String(day).padStart(2, "0")}
                          <button
                            type="button"
                            onClick={() => handleRemoveReminderDay(day)}
                            aria-label={`Remover dia ${day}`}
                            className="hover:opacity-75"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      Ex.: para uma conta que vence dia 19, adicione os dias 5 e
                      12.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          <div>
            <label
              htmlFor="rec-category"
              className="mb-1 block text-xs font-medium text-slate-400"
            >
              Categoria (opcional)
            </label>
            <select
              id="rec-category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              disabled={submitting}
              className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-sm text-slate-100 focus:outline-none"
            >
              <option value="">Sem categoria</option>
              {expenseCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="rec-notes"
              className="mb-1 block text-xs font-medium text-slate-400"
            >
              Observações (opcional)
            </label>
            <textarea
              id="rec-notes"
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
              {submitting ? "Salvando…" : entry ? "Salvar alterações" : "Salvar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
