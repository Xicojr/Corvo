import { useEffect, useState, type FormEvent } from "react";
import { Flag, Pin, X } from "lucide-react";

import { addDaysIsoDate, todayIsoDate } from "../lib/formatters";
import { ItemNotificationsField } from "./ItemNotificationsField";
import {
  MILESTONE_KIND_META,
  type CustomNotificationRule,
  type MilestoneCreate,
  type MilestoneKind,
  type MilestoneSummary,
  type MilestoneUpdate,
  type NotificationMode,
} from "../types/agenda";

interface MilestoneModalProps {
  open: boolean;
  milestone: MilestoneSummary | null;
  onClose: () => void;
  onCreate: (payload: MilestoneCreate) => Promise<void>;
  onUpdate: (id: string, payload: MilestoneUpdate) => Promise<void>;
}

const KIND_ORDER: MilestoneKind[] = ["training", "study", "project"];

const QUICK_EXAMPLES: Array<{
  label: string;
  title: string;
  kind: MilestoneKind;
  offsetDays: number;
}> = [
  {
    label: "Corrida / Prova",
    title: "Corrida 21km",
    kind: "training",
    offsetDays: 45,
  },
  {
    label: "Concurso Público",
    title: "Concurso Público",
    kind: "study",
    offsetDays: 90,
  },
  {
    label: "Casamento / Evento",
    title: "Casamento",
    kind: "project",
    offsetDays: 180,
  },
];

export function MilestoneModal({
  open,
  milestone,
  onClose,
  onCreate,
  onUpdate,
}: MilestoneModalProps) {
  const [title, setTitle] = useState("");
  const [targetDate, setTargetDate] = useState(() =>
    addDaysIsoDate(todayIsoDate(), 30),
  );
  const [kind, setKind] = useState<MilestoneKind>("training");
  const [pinnedOnToday, setPinnedOnToday] = useState(true);
  const [notes, setNotes] = useState("");
  const [notificationMode, setNotificationMode] =
    useState<NotificationMode>("default");
  const [customNotifications, setCustomNotifications] = useState<
    CustomNotificationRule[]
  >([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    if (milestone) {
      setTitle(milestone.title);
      setTargetDate(milestone.target_date);
      setKind(milestone.kind);
      setPinnedOnToday(milestone.pinned_on_today);
      setNotes(milestone.notes ?? "");
      setNotificationMode(milestone.notification_mode || "default");
      setCustomNotifications(milestone.custom_notifications || []);
    } else {
      setTitle("");
      setTargetDate(addDaysIsoDate(todayIsoDate(), 30));
      setKind("training");
      setPinnedOnToday(true);
      setNotes("");
      setNotificationMode("default");
      setCustomNotifications([]);
    }
    setError(null);
  }, [milestone, open]);

  if (!open) {
    return null;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = title.trim();
    if (!cleaned) {
      setError("Informe o nome da data-chave (ex.: Corrida 21k, Concurso, Casamento).");
      return;
    }
    if (!targetDate) {
      setError("Informe a data-alvo.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        title: cleaned,
        target_date: targetDate,
        kind,
        pinned_on_today: pinnedOnToday,
        notes: notes.trim() || null,
        notification_mode: notificationMode,
        custom_notifications:
          notificationMode === "custom" ? customNotifications : [],
      };
      if (milestone) {
        await onUpdate(milestone.id, payload);
      } else {
        await onCreate(payload);
      }
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao salvar data-chave.",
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
      aria-labelledby="milestone-modal-title"
    >
      <div className="bg-panel border-hairline corvo-surface-enter flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border sm:rounded-2xl">
        <div className="border-hairline flex items-center justify-between border-b px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Flag className="text-accent h-4.5 w-4.5" />
            <h2
              id="milestone-modal-title"
              className="text-base font-bold text-slate-50"
            >
              {milestone ? "Editar data-chave" : "Nova data-chave (marco)"}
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
          className="space-y-4 overflow-y-auto overscroll-contain p-5"
        >
          {!milestone && (
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-slate-400">
                Modelos rápidos
              </span>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_EXAMPLES.map((ex) => (
                  <button
                    key={ex.label}
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setTitle(ex.title);
                      setKind(ex.kind);
                      setTargetDate(addDaysIsoDate(todayIsoDate(), ex.offsetDays));
                    }}
                    className="border-edge bg-well hover:bg-hover rounded-md border px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors"
                  >
                    {ex.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="ms-title"
              className="mb-1 block text-xs font-medium text-slate-400"
            >
              Nome da data-chave
            </label>
            <input
              id="ms-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Meia Maratona 21k, Concurso Analista, Casamento"
              maxLength={160}
              disabled={submitting}
              className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="ms-date"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                Data-alvo
              </label>
              <input
                id="ms-date"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                disabled={submitting}
                className="border-edge bg-well focus:border-accent w-full rounded-lg border px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:outline-none"
              />
            </div>

            <div>
              <span className="mb-1 block text-xs font-medium text-slate-400">
                Tipo de plano
              </span>
              <div className="grid grid-cols-3 gap-1">
                {KIND_ORDER.map((k) => {
                  const active = kind === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      disabled={submitting}
                      onClick={() => setKind(k)}
                      className={`rounded-lg border px-2 py-2 text-xs font-semibold transition-colors ${
                        active
                          ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge"
                          : "border-edge bg-well hover:bg-hover text-slate-400 hover:text-slate-100"
                      }`}
                    >
                      {MILESTONE_KIND_META[k].shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <label className="border-hairline bg-well flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5">
            <span className="flex items-center gap-2 text-xs font-medium text-slate-200">
              <Pin className="text-accent h-3.5 w-3.5 shrink-0" />
              <span>Destacar contador regressivo no topo da aba Hoje</span>
            </span>
            <input
              type="checkbox"
              checked={pinnedOnToday}
              onChange={(e) => setPinnedOnToday(e.target.checked)}
              disabled={submitting}
              className="accent-brand h-4 w-4 rounded"
            />
          </label>

          <div>
            <label
              htmlFor="ms-notes"
              className="mb-1 block text-xs font-medium text-slate-400"
            >
              Observações / meta (opcional)
            </label>
            <textarea
              id="ms-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Meta sub 1h50 · Banca FGV · Lista de 120 convidados"
              maxLength={2000}
              disabled={submitting}
              className="border-edge bg-well focus:border-accent w-full resize-none rounded-lg border px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          <ItemNotificationsField
            mode={notificationMode}
            rules={customNotifications}
            disabled={submitting}
            defaultSummary="Escada 30d · 14d · 7d · 3d · 1d · No dia às 08:05"
            suggestedRules={[
              { value: 30, unit: "days", anchor: "before_start" },
              { value: 14, unit: "days", anchor: "before_start" },
              { value: 7, unit: "days", anchor: "before_start" },
              { value: 3, unit: "days", anchor: "before_start" },
              { value: 1, unit: "days", anchor: "before_start" },
            ]}
            onChange={(nextMode, nextRules) => {
              setNotificationMode(nextMode);
              setCustomNotifications(nextRules);
            }}
          />

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400"
            >
              {error}
            </p>
          )}

          <div className="border-hairline flex items-center justify-end gap-2 border-t pt-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="border-edge hover:bg-hover rounded-lg border px-3.5 py-2 text-xs font-semibold text-slate-300"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="bg-brand hover:bg-brand-hover text-brand-fg rounded-lg px-4 py-2 text-xs font-bold transition-colors disabled:opacity-50"
            >
              {submitting
                ? "Salvando…"
                : milestone
                  ? "Salvar alterações"
                  : "Criar data-chave"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
