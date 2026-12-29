import { useState, type FormEvent } from "react";
import {
  Briefcase,
  CalendarClock,
  CheckCircle2,
  Circle,
  CornerDownLeft,
  Flag,
  Maximize2,
  RefreshCw,
  Wallet,
} from "lucide-react";

import {
  formatCurrencyBRL,
  formatDateBR,
  getEffectiveEventTimesForDay,
  todayIsoDate,
} from "../lib/formatters";
import { parseQuickFinanceInput } from "../lib/quickCapture";
import type { AgendaEvent, DashboardOverview } from "../types/agenda";
import type { TransactionCreate } from "../types/finance";
import { CorvoMark } from "./CorvoMark";

interface WidgetViewProps {
  overview: DashboardOverview | null;
  loading: boolean;
  onRefresh: () => void;
  onExitWidget: () => void;
  onQuickCreateTransaction: (payload: TransactionCreate) => Promise<void>;
  onToggleEventDone: (
    event: AgendaEvent,
    occurrenceDate?: string,
  ) => Promise<void>;
  onOpenMilestone: (milestoneId: string) => void;
  onOpenJobs: () => void;
  onOpenAgenda: () => void;
}

export function WidgetView({
  overview,
  loading,
  onRefresh,
  onExitWidget,
  onQuickCreateTransaction,
  onToggleEventDone,
  onOpenMilestone,
  onOpenJobs,
  onOpenAgenda,
}: WidgetViewProps) {
  const [quickInput, setQuickInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const referenceDate = overview?.reference_date ?? "";
  const todayEvents = (overview?.agenda.today_events ?? [])
    .filter((e) => e.status !== "cancelled" && e.status !== "not_done")
    .slice(0, 4);
  const milestones = (overview?.agenda.milestones ?? []).slice(0, 4);
  const jobsSummary = overview?.jobs?.summary;
  const upcomingFollowups = (overview?.jobs?.upcoming_followups ?? []).slice(
    0,
    2,
  );
  const balance = overview?.finance.month_summary.balance ?? 0;

  const handleQuickExpense = async (e: FormEvent) => {
    e.preventDefault();
    const raw = quickInput.trim();
    if (!raw) return;
    const parsed = parseQuickFinanceInput(raw);
    if (!parsed) {
      setError('Use ex.: "Café 14,50" ou "+Freela 500".');
      return;
    }
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      await onQuickCreateTransaction({
        category_id: null,
        kind: parsed.kind,
        amount: parsed.amount,
        description: parsed.description,
        occurred_on: referenceDate || todayIsoDate(),
        source: "natural_language",
      });
      setQuickInput("");
      setFeedback(
        `${parsed.kind === "income" ? "+" : "-"}${formatCurrencyBRL(parsed.amount)} · ${parsed.description}`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao lançar movimentação.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-sheet min-h-screen text-slate-100">
      {/* Compact Widget Header */}
      <header className="bg-cover border-hairline flex items-center justify-between gap-2 border-b px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <CorvoMark variant="header" className="h-5 w-5" />
          <span className="text-xs font-bold text-slate-50">Corvo</span>
          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
            {referenceDate ? formatDateBR(referenceDate).slice(0, 5) : ""}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="font-mono text-xs font-semibold text-emerald-400 tabular-nums">
            {formatCurrencyBRL(balance)}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Atualizar widget"
            className="hover:bg-hover rounded-md p-1.5 text-slate-400 hover:text-slate-100"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
          </button>
          <button
            type="button"
            onClick={onExitWidget}
            title="Abrir Corvo completo"
            className="border-edge bg-panel hover:bg-hover inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold text-slate-200"
          >
            <Maximize2 className="h-3 w-3" />
            App
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-md space-y-4 p-3.5">
        {/* 1. Quick Expense Capture */}
        <section aria-label="Gasto rápido" className="space-y-1.5">
          <form
            onSubmit={handleQuickExpense}
            className="border-edge bg-well focus-within:border-accent flex items-center gap-1.5 rounded-lg border p-1"
          >
            <Wallet className="text-accent ml-2 h-3.5 w-3.5 shrink-0" />
            <input
              type="text"
              value={quickInput}
              onChange={(e) => setQuickInput(e.target.value)}
              placeholder='Gasto rápido: "Almoço 35,00"…'
              disabled={submitting}
              className="min-w-0 flex-1 bg-transparent px-1.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={submitting || !quickInput.trim()}
              className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-bold disabled:opacity-40"
            >
              <CornerDownLeft className="h-3 w-3" />
              Lançar
            </button>
          </form>
          {feedback && (
            <p className="text-[11px] font-medium text-emerald-400">
              Registrado: {feedback}
            </p>
          )}
          {error && <p className="text-[11px] text-rose-400">{error}</p>}
        </section>

        {/* 2. Key Dates Countdown Strip */}
        {milestones.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {milestones.map((ms) => (
              <button
                key={ms.id}
                type="button"
                onClick={() => onOpenMilestone(ms.id)}
                className="border-edge bg-panel hover:border-accent/60 inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-[11px]"
              >
                <Flag className="text-accent h-3 w-3 shrink-0" />
                <span className="text-accent font-mono font-bold tabular-nums">
                  {ms.days_remaining === 0
                    ? "HOJE"
                    : ms.days_remaining > 0
                      ? `D-${ms.days_remaining}`
                      : `D+${Math.abs(ms.days_remaining)}`}
                </span>
                <span className="max-w-[110px] truncate font-medium text-slate-200">
                  {ms.title}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* 3. Upcoming Appointments Today */}
        <section
          aria-label="Próximos compromissos"
          className="border-hairline space-y-2 border-t pt-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
              <CalendarClock className="text-accent h-3.5 w-3.5" />
              Agenda de Hoje ({todayEvents.length})
            </h2>
            <button
              type="button"
              onClick={onOpenAgenda}
              className="text-accent text-[11px] font-semibold"
            >
              Ver agenda →
            </button>
          </div>

          {todayEvents.length === 0 ? (
            <p className="text-xs text-slate-500">
              Sem compromissos marcados para hoje.
            </p>
          ) : (
            <ul className="divide-hairline divide-y">
              {todayEvents.map((evt) => {
                const isDone = evt.status === "completed";
                const eff = getEffectiveEventTimesForDay(
                  evt,
                  referenceDate || "",
                );
                return (
                  <li
                    key={evt.id}
                    className="flex items-center justify-between gap-2 py-2"
                  >
                    <div className="flex min-w-0 items-baseline gap-2">
                      <span className="text-accent w-10 shrink-0 font-mono text-[11px] font-semibold tabular-nums">
                        {evt.all_day ? "Dia" : eff.startTime}
                      </span>
                      <span
                        className={`truncate text-xs font-medium ${
                          isDone
                            ? "text-slate-500 line-through"
                            : "text-slate-100"
                        }`}
                      >
                        {evt.title}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void onToggleEventDone(
                          evt,
                          evt.original_occurrence_date || referenceDate,
                        )
                      }
                      aria-label={isDone ? "Reabrir" : "Concluir"}
                      className="shrink-0 text-slate-400 hover:text-emerald-400"
                    >
                      {isDone ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <Circle className="h-4 w-4" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* 4. Jobs Tracker Compact Pulse */}
        {jobsSummary && (
          <section
            aria-label="Resumo de vagas"
            className="border-hairline space-y-2 border-t pt-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                <Briefcase className="text-accent h-3.5 w-3.5" />
                Vagas ({jobsSummary.interviewing + jobsSummary.applied} ativas)
              </h2>
              <button
                type="button"
                onClick={onOpenJobs}
                className="text-accent text-[11px] font-semibold"
              >
                Abrir →
              </button>
            </div>

            <div className="flex flex-wrap gap-2 font-mono text-[11px] text-slate-400 tabular-nums">
              <span className="border-hairline bg-well rounded-md border px-2 py-0.5">
                Entrevistas: {jobsSummary.interviewing}
              </span>
              <span className="border-hairline bg-well rounded-md border px-2 py-0.5">
                Aplicadas: {jobsSummary.applied}
              </span>
              <span className="border-hairline bg-well rounded-md border px-2 py-0.5">
                Propostas: {jobsSummary.offer}
              </span>
            </div>

            {upcomingFollowups.length > 0 && (
              <ul className="space-y-1">
                {upcomingFollowups.map((job) => (
                  <li
                    key={job.id}
                    className="flex items-center justify-between gap-2 text-xs text-slate-300"
                  >
                    <span className="truncate">
                      <strong className="text-slate-100">{job.company}</strong>{" "}
                      · {job.role_title}
                    </span>
                    {job.next_step_on && (
                      <span className="text-accent shrink-0 font-mono text-[11px] tabular-nums">
                        {formatDateBR(job.next_step_on).slice(0, 5)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
