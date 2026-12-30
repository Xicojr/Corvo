import { useMemo, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Briefcase,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  CornerDownLeft,
  ExternalLink,
  Flag,
  ListTodo,
  Loader2,
  MoreHorizontal,
  Plus,
  RotateCw,
  Sparkles,
  Wallet,
  XCircle,
} from "lucide-react";

import {
  formatCurrencyBRL,
  formatDateBR,
  formatEventWhenBR,
  formatMonthYearBR,
  getEffectiveEventTimesForDay,
  toNumericAmount,
} from "../lib/formatters";
import { isLikelyUrl, parseQuickFinanceInput } from "../lib/quickCapture";
import type { SuggestedSlot } from "../lib/smartReschedule";
import type {
  AgendaEvent,
  DashboardOverview,
  Task,
  TaskPriority,
} from "../types/agenda";
import type { TransactionCreate } from "../types/finance";
import { JOB_STATUS_META, type JobApplication } from "../types/jobs";
import { SmartRescheduleModal } from "./SmartRescheduleModal";

interface OverviewViewProps {
  overview: DashboardOverview | null;
  loading: boolean;
  onAskAssistant: (prompt: string) => void;
  onOpenNewTransaction: () => void;
  onOpenNewEvent: () => void;
  onOpenNewTask: () => void;
  onOpenNewJob: () => void;
  onQuickCreateTransaction: (payload: TransactionCreate) => Promise<void>;
  onQuickCreateTask: (
    title: string,
    priority: TaskPriority,
    dueOn: string,
  ) => Promise<void>;
  onImportJobFromUrl: (url: string) => Promise<void>;
  onEditEvent: (event: AgendaEvent, occurrenceDate?: string) => void;
  onEditTask: (task: Task) => void;
  onEditJob: (job: JobApplication) => void;
  onToggleEventDone: (
    event: AgendaEvent,
    occurrenceDate?: string,
  ) => Promise<void>;
  onToggleTaskDone: (task: Task, occurrenceDate?: string) => Promise<void>;
  onMarkEventNotDone: (
    event: AgendaEvent,
    occurrenceDate?: string,
  ) => Promise<void>;
  onMarkTaskNotDone: (task: Task, occurrenceDate?: string) => Promise<void>;
  onScheduleTaskToday: (task: Task) => Promise<void>;
  onSmartRescheduleEvent: (
    event: AgendaEvent,
    occurrenceDate: string,
    slot: SuggestedSlot,
  ) => Promise<void>;
  onNavigateFinance: () => void;
  onNavigateAgenda: () => void;
  onNavigateJobs: () => void;
  onOpenMilestone?: (milestoneId: string) => void;
}

const WEEKDAY_FULL_PT = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];

const MONTH_FULL_PT = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

function formatFullHeadingDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) {
    return formatDateBR(isoDate);
  }
  const dt = new Date(y, m - 1, d);
  const weekday = WEEKDAY_FULL_PT[dt.getDay()] ?? "";
  const month = MONTH_FULL_PT[m - 1] ?? "";
  return `${weekday}, ${d} de ${month}`;
}

function currentTimeHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

export function OverviewView({
  overview,
  loading,
  onAskAssistant,
  onOpenNewTransaction,
  onOpenNewEvent,
  onOpenNewTask,
  onOpenNewJob,
  onQuickCreateTransaction,
  onImportJobFromUrl,
  onEditEvent,
  onEditTask,
  onEditJob,
  onToggleEventDone,
  onToggleTaskDone,
  onMarkEventNotDone,
  onMarkTaskNotDone,
  onScheduleTaskToday,
  onSmartRescheduleEvent,
  onNavigateFinance,
  onNavigateAgenda,
  onNavigateJobs,
  onOpenMilestone,
}: OverviewViewProps) {
  const [captureInput, setCaptureInput] = useState("");
  const [captureSubmitting, setCaptureSubmitting] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<{
    event: AgendaEvent;
    occurrenceDate: string;
  } | null>(null);

  const referenceDate = overview?.reference_date ?? "";
  const nowHHMM = currentTimeHHMM();

  const hybridIntent = useMemo(() => {
    const raw = captureInput.trim();
    if (!raw) {
      return null;
    }
    if (isLikelyUrl(raw)) {
      return {
        kind: "job_url" as const,
        label: "Importar vaga",
        tone: "text-accent",
      };
    }
    const wordCount = raw.split(/\s+/).length;
    if (wordCount <= 5 && !raw.includes("?")) {
      const parsed = parseQuickFinanceInput(raw);
      if (parsed) {
        const isIncome = parsed.kind === "income";
        return {
          kind: "finance" as const,
          parsed,
          label: `${isIncome ? "+" : "-"}${formatCurrencyBRL(parsed.amount)}`,
          tone: isIncome ? "text-emerald-400" : "text-rose-400",
        };
      }
    }
    return {
      kind: "assistant" as const,
      label: "Corvo IA",
      tone: "text-accent",
    };
  }, [captureInput]);

  const visibleTodayEvents = useMemo(() => {
    if (!overview) {
      return [];
    }
    return overview.agenda.today_events.filter(
      (evt) => evt.status !== "not_done" && evt.status !== "cancelled",
    );
  }, [overview]);

  const nextSpotlightEventId = useMemo(() => {
    if (!overview) {
      return null;
    }
    const scheduledToday = visibleTodayEvents.filter(
      (evt) => evt.status === "scheduled",
    );
    if (scheduledToday.length === 0) {
      return null;
    }
    const upcomingNow = scheduledToday.find((evt) => {
      if (evt.all_day) {
        return false;
      }
      const times = getEffectiveEventTimesForDay(evt, overview.reference_date);
      return times.endTime >= nowHHMM;
    });
    return (upcomingNow ?? scheduledToday[0]).id;
  }, [nowHHMM, overview, visibleTodayEvents]);

  const dueTodayOrOverdueTasks = useMemo(() => {
    if (!overview) {
      return [];
    }
    return overview.agenda.pending_tasks.filter((t) =>
      Boolean(t.due_on && t.due_on <= overview.reference_date),
    );
  }, [overview]);

  const unscheduledBacklogTasks = useMemo(() => {
    if (!overview) {
      return [];
    }
    const map = new Map<string, Task>();
    for (const t of overview.agenda.stale_unscheduled_tasks ?? []) {
      map.set(t.id, t);
    }
    for (const t of overview.agenda.pending_tasks) {
      if (!t.due_on && !map.has(t.id)) {
        map.set(t.id, t);
      }
    }
    return Array.from(map.values()).slice(0, 4);
  }, [overview]);

  const dueTodayJobFollowups = useMemo(() => {
    if (!overview?.jobs) {
      return [];
    }
    return overview.jobs.upcoming_followups.filter((job) =>
      Boolean(job.next_step_on && job.next_step_on <= overview.reference_date),
    );
  }, [overview]);

  if (loading && !overview) {
    return (
      <div className="space-y-6">
        <div className="bg-well h-20 animate-pulse rounded-xl" />
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="bg-well h-72 animate-pulse rounded-xl lg:col-span-7" />
          <div className="bg-well h-72 animate-pulse rounded-xl lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (!overview) {
    return null;
  }

  const { finance, agenda } = overview;
  const jobsSection = overview.jobs ?? {
    summary: {
      total: 0,
      saved: 0,
      applied: 0,
      interviewing: 0,
      offer: 0,
      rejected: 0,
      withdrawn: 0,
      upcoming_followups: 0,
    },
    upcoming_followups: [],
    recent_active: [],
  };

  const totalTodayEvents = visibleTodayEvents.length;
  const completedTodayEvents = visibleTodayEvents.filter(
    (e) => e.status === "completed",
  ).length;
  const todayCompletionPct =
    totalTodayEvents > 0
      ? Math.round((completedTodayEvents / totalTodayEvents) * 100)
      : 0;

  const totalIncome = toNumericAmount(finance.month_summary.total_income);
  const totalExpense = toNumericAmount(finance.month_summary.total_expense);
  const monthBalance = toNumericAmount(finance.month_summary.balance);
  const expenseSharePct =
    totalIncome > 0
      ? Math.min(100, Math.round((totalExpense / totalIncome) * 100))
      : totalExpense > 0
        ? 100
        : 0;

  async function handleHybridSubmit(e: FormEvent) {
    e.preventDefault();
    const raw = captureInput.trim();
    if (!raw || !hybridIntent) {
      return;
    }

    if (hybridIntent.kind === "assistant") {
      setCaptureInput("");
      setCaptureError(null);
      onAskAssistant(raw);
      return;
    }

    setCaptureSubmitting(true);
    setCaptureError(null);
    try {
      if (hybridIntent.kind === "job_url") {
        await onImportJobFromUrl(raw);
        setCaptureInput("");
        return;
      }

      if (hybridIntent.kind === "finance") {
        await onQuickCreateTransaction({
          category_id: null,
          kind: hybridIntent.parsed.kind,
          amount: hybridIntent.parsed.amount,
          description: hybridIntent.parsed.description,
          occurred_on: referenceDate,
          source: "natural_language",
        });
        setCaptureInput("");
      }
    } catch (err) {
      setCaptureError(
        err instanceof Error
          ? err.message
          : "Não foi possível concluir o lançamento rápido.",
      );
    } finally {
      setCaptureSubmitting(false);
    }
  }

  const radarJobs =
    jobsSection.upcoming_followups.length > 0
      ? jobsSection.upcoming_followups.slice(0, 4)
      : jobsSection.recent_active.slice(0, 4);

  return (
    <div className="space-y-6">
      {/* 1. Calm Day Header + Legible Key Dates + Single Hybrid Corvo Bar */}
      <section aria-label="Cabeçalho do dia e barra do Corvo" className="space-y-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-bold tracking-[-0.025em] text-slate-50 sm:text-[26px]">
            {formatFullHeadingDate(referenceDate)}
          </h1>

          <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-slate-400 tabular-nums">
            <span>
              {completedTodayEvents}/{totalTodayEvents} compromissos
              {dueTodayOrOverdueTasks.length > 0
                ? ` · ${dueTodayOrOverdueTasks.length} prazo(s)`
                : ""}
            </span>
            {jobsSection.summary.interviewing > 0 && (
              <button
                type="button"
                onClick={onNavigateJobs}
                className="text-accent hover:text-accent-hover font-semibold transition-colors"
              >
                {jobsSection.summary.interviewing} entrevista(s) →
              </button>
            )}
          </div>
        </div>

        {/* Key Dates Countdown Strip (wider readable titles, hide 0% noise) */}
        {(agenda.milestones ?? []).length > 0 && (
          <div
            aria-label="Datas-chave em contagem regressiva"
            className="flex items-center gap-2 overflow-x-auto pb-0.5"
          >
            {(agenda.milestones ?? []).map((ms) => {
              const countdown =
                ms.days_remaining === 0
                  ? "HOJE"
                  : ms.days_remaining > 0
                    ? `D-${ms.days_remaining}`
                    : `D+${Math.abs(ms.days_remaining)}`;
              return (
                <button
                  key={ms.id}
                  type="button"
                  onClick={() => onOpenMilestone?.(ms.id)}
                  className="border-edge bg-panel hover:border-accent/60 inline-flex shrink-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors"
                >
                  <Flag className="text-accent h-3 w-3 shrink-0" />
                  <span className="text-accent font-mono font-bold tabular-nums">
                    {countdown}
                  </span>
                  <span className="max-w-[240px] truncate font-medium text-slate-100 sm:max-w-[280px]">
                    {ms.title}
                  </span>
                  {ms.total_items > 0 && ms.progress_percent > 0 && (
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {ms.progress_percent}%
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Single Hybrid Corvo Bar + Compact "+ Novo ▾" Menu */}
        <form onSubmit={handleHybridSubmit} className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="focus-within:border-accent/70 border-edge bg-well flex flex-1 items-center gap-2 rounded-xl border px-3 py-1.5 transition-colors">
              <Sparkles className="text-accent h-4 w-4 shrink-0" />
              <label className="min-w-0 flex-1">
                <span className="sr-only">
                  Peça ao Assistente Corvo ou registre gasto e link de vaga
                </span>
                <input
                  type="text"
                  name="corvo_hybrid_bar"
                  autoComplete="off"
                  value={captureInput}
                  onChange={(e) => {
                    setCaptureInput(e.target.value);
                    if (captureError) {
                      setCaptureError(null);
                    }
                  }}
                  placeholder='Peça ao Corvo, lance um gasto ("Almoço 38,50") ou cole link de vaga…'
                  className="w-full bg-transparent py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none sm:text-sm"
                />
              </label>

              {hybridIntent && (
                <span
                  className={`border-edge bg-panel hidden shrink-0 rounded-md border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums sm:inline-block ${hybridIntent.tone}`}
                >
                  {hybridIntent.label}
                </span>
              )}

              <button
                type="submit"
                disabled={captureSubmitting || !captureInput.trim()}
                aria-label="Enviar"
                className="border-edge bg-panel hover:border-accent/60 hover:bg-hover inline-flex shrink-0 items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-slate-100 transition-colors disabled:opacity-40"
              >
                {captureSubmitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CornerDownLeft className="text-accent h-3.5 w-3.5" />
                )}
              </button>
            </div>

            <div className="relative shrink-0">
              <button
                type="button"
                aria-expanded={newMenuOpen}
                aria-haspopup="menu"
                onClick={() => setNewMenuOpen((prev) => !prev)}
                className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Novo</span>
                <ChevronDown className="h-3.5 w-3.5 opacity-80" />
              </button>

              {newMenuOpen && (
                <>
                  <div
                    aria-hidden="true"
                    onClick={() => setNewMenuOpen(false)}
                    className="fixed inset-0 z-30"
                  />
                  <div
                    role="menu"
                    className="bg-panel border-edge absolute right-0 z-40 mt-1.5 w-48 rounded-xl border p-1 text-xs"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setNewMenuOpen(false);
                        onOpenNewEvent();
                      }}
                      className="hover:bg-hover flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-100 transition-colors"
                    >
                      <CalendarPlus className="text-accent h-3.5 w-3.5" />
                      Compromisso / Rotina
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setNewMenuOpen(false);
                        onOpenNewTask();
                      }}
                      className="hover:bg-hover flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-100 transition-colors"
                    >
                      <ListTodo className="text-accent h-3.5 w-3.5" />
                      Tarefa / Prazo
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setNewMenuOpen(false);
                        onOpenNewTransaction();
                      }}
                      className="hover:bg-hover flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-100 transition-colors"
                    >
                      <Wallet className="text-accent h-3.5 w-3.5" />
                      Lançamento completo
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setNewMenuOpen(false);
                        onOpenNewJob();
                      }}
                      className="hover:bg-hover flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-100 transition-colors"
                    >
                      <Briefcase className="text-accent h-3.5 w-3.5" />
                      Vaga manual
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          {captureError && (
            <p
              role="alert"
              className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
            >
              {captureError}
            </p>
          )}
        </form>
      </section>

      {/* 2. Asymmetric 12-Column Operational Workspace */}
      <div className="grid grid-cols-1 gap-9 pt-1 lg:grid-cols-12 xl:gap-12">
        {/* LEFT COLUMN (7/12) — ROTEIRO DE HOJE (ACTIVE ITEM IN-PLACE, ZERO DUPLICATION) */}
        <section
          aria-label="Roteiro de hoje"
          className="min-w-0 space-y-8 lg:col-span-7"
        >
          <div>
            <div className="border-hairline flex items-center justify-between gap-3 border-b pb-2.5">
              <div className="flex items-center gap-3">
                <h2 className="text-sm font-semibold text-slate-200">
                  Roteiro de hoje
                </h2>
                {totalTodayEvents > 0 && (
                  <span className="inline-flex items-center gap-2 font-mono text-xs text-slate-400 tabular-nums">
                    <span>
                      {completedTodayEvents}/{totalTodayEvents}
                    </span>
                    <span className="bg-well hidden h-1.5 w-14 overflow-hidden rounded-full sm:inline-block">
                      <span
                        className="bg-brand block h-full rounded-full transition-all duration-200"
                        style={{ width: `${todayCompletionPct}%` }}
                      />
                    </span>
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onNavigateAgenda}
                className="text-accent hover:text-accent-hover inline-flex items-center gap-1 text-xs font-semibold transition-colors"
              >
                Abrir Agenda
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            {visibleTodayEvents.length === 0 &&
            dueTodayOrOverdueTasks.length === 0 &&
            dueTodayJobFollowups.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 py-7">
                <p className="text-xs text-slate-400">
                  Nenhum compromisso ou prazo pendente para hoje.
                </p>
                <button
                  type="button"
                  onClick={onOpenNewEvent}
                  className="border-edge bg-panel hover:bg-hover inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors"
                >
                  <Plus className="text-accent h-3.5 w-3.5" />
                  Agendar compromisso
                </button>
              </div>
            ) : (
              <div className="divide-hairline divide-y">
                {dueTodayJobFollowups.map((job) => (
                  <div
                    key={`job-${job.id}`}
                    className="hover:bg-hover -mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onEditJob(job)}
                      className="flex min-w-0 flex-1 items-baseline gap-3 text-left"
                    >
                      <span className="w-20 shrink-0 font-mono text-xs font-semibold text-amber-300 tabular-nums">
                        HOJE
                      </span>
                      <span className="truncate text-sm font-medium text-slate-100">
                        Follow-up · {job.role_title} ({job.company})
                      </span>
                    </button>
                    {job.url && (
                      <a
                        href={job.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Abrir link de ${job.role_title}`}
                        className="rounded p-1 text-slate-400 hover:text-slate-100"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                ))}

                {visibleTodayEvents.map((evt) => {
                  const isDone = evt.status === "completed";
                  const isSpotlight =
                    !isDone && evt.id === nextSpotlightEventId;
                  const times = getEffectiveEventTimesForDay(
                    evt,
                    referenceDate,
                  );
                  const occDate =
                    evt.original_occurrence_date || referenceDate;
                  const rowKey = `evt-${evt.id}`;
                  const menuOpen = openRowMenuId === rowKey;

                  return (
                    <div
                      key={rowKey}
                      className={`relative flex items-center justify-between gap-3 transition-colors ${
                        isSpotlight
                          ? "border-edge bg-panel my-1.5 rounded-xl border px-3 py-3"
                          : `hover:bg-hover -mx-2 rounded-lg px-2 py-2.5 ${isDone ? "opacity-55" : ""}`
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        {!isSpotlight && (
                          <button
                            type="button"
                            onClick={() => void onToggleEventDone(evt, occDate)}
                            aria-label={
                              isDone
                                ? `Reabrir ${evt.title}`
                                : `Concluir ${evt.title}`
                            }
                            className="hover:text-accent shrink-0 rounded-md p-1 text-slate-400 transition-colors"
                          >
                            {isDone ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                            ) : (
                              <Circle className="h-4 w-4" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onEditEvent(evt, occDate)}
                          className="flex min-w-0 flex-1 items-baseline gap-3 text-left"
                        >
                          <span className="text-accent w-20 shrink-0 font-mono text-xs font-semibold tabular-nums">
                            {evt.all_day
                              ? "Dia todo"
                              : `${times.startTime}–${times.endTime}`}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p
                              className={`truncate text-sm ${
                                isSpotlight
                                  ? "font-semibold text-slate-50"
                                  : isDone
                                    ? "font-medium text-slate-400 line-through"
                                    : "font-medium text-slate-100"
                              }`}
                            >
                              {evt.title}
                            </p>
                            {isSpotlight && (evt.location || evt.description) && (
                              <p className="mt-0.5 truncate text-xs text-slate-400">
                                {evt.location || evt.description}
                              </p>
                            )}
                          </div>
                        </button>
                      </div>

                      {!isDone && (
                        <div className="relative flex shrink-0 items-center gap-1.5">
                          {isSpotlight && (
                            <button
                              type="button"
                              onClick={() =>
                                void onToggleEventDone(evt, occDate)
                              }
                              className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Concluir
                            </button>
                          )}

                          <button
                            type="button"
                            aria-label={`Mais ações para ${evt.title}`}
                            aria-expanded={menuOpen}
                            onClick={() =>
                              setOpenRowMenuId(menuOpen ? null : rowKey)
                            }
                            className="hover:bg-panel rounded-md p-1.5 text-slate-400 transition-colors hover:text-slate-100"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>

                          {menuOpen && (
                            <>
                              <div
                                aria-hidden="true"
                                onClick={() => setOpenRowMenuId(null)}
                                className="fixed inset-0 z-30"
                              />
                              <div className="bg-panel border-edge absolute top-8 right-0 z-40 w-40 rounded-xl border p-1 text-xs">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenRowMenuId(null);
                                    setRescheduleTarget({
                                      event: evt,
                                      occurrenceDate: occDate,
                                    });
                                  }}
                                  className="hover:bg-hover flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-slate-200"
                                >
                                  <RotateCw className="text-accent h-3.5 w-3.5" />
                                  Reagendar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenRowMenuId(null);
                                    void onMarkEventNotDone(evt, occDate);
                                  }}
                                  className="hover:bg-hover flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-rose-300"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  Não cumpri
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                {dueTodayOrOverdueTasks.map((task) => {
                  const isOverdue = Boolean(
                    task.due_on && task.due_on < referenceDate,
                  );
                  const rowKey = `task-${task.id}`;
                  const menuOpen = openRowMenuId === rowKey;
                  return (
                    <div
                      key={rowKey}
                      className="hover:bg-hover relative -mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 transition-colors"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            void onToggleTaskDone(
                              task,
                              task.original_occurrence_date ||
                                task.due_on ||
                                referenceDate,
                            )
                          }
                          aria-label={`Concluir tarefa ${task.title}`}
                          className="hover:text-accent shrink-0 rounded-md p-1 text-slate-400 transition-colors"
                        >
                          <Circle className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditTask(task)}
                          className="flex min-w-0 flex-1 items-baseline gap-3 text-left"
                        >
                          <span
                            className={`w-20 shrink-0 font-mono text-xs font-semibold tabular-nums ${
                              isOverdue ? "text-rose-400" : "text-slate-400"
                            }`}
                          >
                            {isOverdue
                              ? formatDateBR(task.due_on!).slice(0, 5)
                              : "Hoje"}
                          </span>
                          <span className="truncate text-sm font-medium text-slate-100">
                            {task.title}
                          </span>
                        </button>
                      </div>

                      <div className="relative flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Mais ações para ${task.title}`}
                          onClick={() =>
                            setOpenRowMenuId(menuOpen ? null : rowKey)
                          }
                          className="hover:bg-panel rounded-md p-1.5 text-slate-400 transition-colors hover:text-slate-100"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>
                        {menuOpen && (
                          <>
                            <div
                              aria-hidden="true"
                              onClick={() => setOpenRowMenuId(null)}
                              className="fixed inset-0 z-30"
                            />
                            <div className="bg-panel border-edge absolute top-8 right-0 z-40 w-40 rounded-xl border p-1 text-xs">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenRowMenuId(null);
                                  void onMarkTaskNotDone(
                                    task,
                                    task.original_occurrence_date ||
                                      task.due_on ||
                                      referenceDate,
                                  );
                                }}
                                className="hover:bg-hover flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-rose-300"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Não cumpri
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {agenda.upcoming_events.length > 0 && (
            <div>
              <div className="border-hairline border-b pb-2.5">
                <h2 className="text-sm font-semibold text-slate-200">
                  Próximos dias
                </h2>
              </div>
              <ul className="divide-hairline divide-y">
                {agenda.upcoming_events.slice(0, 5).map((evt) => (
                  <li key={evt.id}>
                    <button
                      type="button"
                      onClick={() => onEditEvent(evt)}
                      className="hover:bg-hover -mx-2 flex w-full items-baseline justify-between gap-3 rounded-lg px-2 py-2.5 text-left text-xs transition-colors"
                    >
                      <span className="truncate font-medium text-slate-200">
                        {evt.title}
                      </span>
                      <span className="shrink-0 font-mono text-slate-400 tabular-nums">
                        {formatEventWhenBR(
                          evt.starts_at,
                          evt.ends_at,
                          evt.all_day,
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN (5/12) — PULSO FINANCEIRO, VAGAS & SEM DATA */}
        <div className="min-w-0 space-y-8 lg:col-span-5">
          {/* Pulso Financeiro */}
          <section aria-label="Pulso financeiro do mês">
            <div className="border-hairline flex items-center justify-between gap-2 border-b pb-2.5">
              <h2 className="text-sm font-semibold text-slate-200">
                Pulso de {formatMonthYearBR(finance.month_start)}
              </h2>
              <button
                type="button"
                onClick={onNavigateFinance}
                className="text-accent hover:text-accent-hover inline-flex items-center gap-1 text-xs font-semibold transition-colors"
              >
                Finanças
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="divide-hairline divide-y">
              <div className="py-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs text-slate-400">Saldo do mês</span>
                  <span
                    className={`font-mono text-lg font-semibold tabular-nums ${
                      monthBalance >= 0 ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {monthBalance >= 0 ? "+" : ""}
                    {formatCurrencyBRL(monthBalance)}
                  </span>
                </div>
                <div className="bg-well mt-2.5 h-1.5 w-full overflow-hidden rounded-full">
                  <div
                    className={`h-full rounded-full transition-all duration-200 ${
                      expenseSharePct >= 90
                        ? "bg-rose-400"
                        : expenseSharePct >= 75
                          ? "bg-amber-400"
                          : "bg-brand"
                    }`}
                    style={{ width: `${expenseSharePct}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-slate-400 tabular-nums">
                  <span>
                    Entradas{" "}
                    <strong className="font-medium text-emerald-400">
                      +{formatCurrencyBRL(totalIncome)}
                    </strong>
                  </span>
                  <span>
                    Saídas{" "}
                    <strong className="font-medium text-rose-400">
                      -{formatCurrencyBRL(totalExpense)}
                    </strong>
                  </span>
                </div>
              </div>

              {finance.recent_transactions.slice(0, 3).map((tx) => {
                const isIncome = tx.kind === "income";
                const isPaused = tx.status === "paused";
                return (
                  <div
                    key={tx.id}
                    className={`flex items-baseline justify-between gap-2 py-2.5 text-xs ${
                      isPaused ? "opacity-75" : ""
                    }`}
                  >
                    <div className="flex min-w-0 items-baseline gap-2">
                      <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatDateBR(tx.occurred_on).slice(0, 5)}
                      </span>
                      <span
                        className={`truncate ${
                          isPaused
                            ? "text-slate-400 line-through"
                            : "text-slate-200"
                        }`}
                      >
                        {tx.description}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 font-mono font-semibold tabular-nums ${
                        isPaused
                          ? "text-slate-500 line-through"
                          : isIncome
                            ? "text-emerald-400"
                            : "text-rose-400"
                      }`}
                    >
                      {isPaused ? "" : isIncome ? "+" : "-"}
                      {formatCurrencyBRL(tx.amount)}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Radar de Vagas */}
          <section aria-label="Radar de vagas">
            <div className="border-hairline flex items-center justify-between gap-2 border-b pb-2.5">
              <h2 className="text-sm font-semibold text-slate-200">
                Carreira &amp; Vagas
              </h2>
              <button
                type="button"
                onClick={onNavigateJobs}
                className="text-accent hover:text-accent-hover inline-flex items-center gap-1 text-xs font-semibold transition-colors"
              >
                Funil ({jobsSection.summary.total})
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="divide-hairline divide-y">
              <div className="flex items-center justify-between py-2.5 text-xs">
                <span className="text-slate-400">Processos em andamento</span>
                <span className="font-mono font-semibold text-slate-200 tabular-nums">
                  {jobsSection.summary.interviewing} entrevistas ·{" "}
                  {jobsSection.summary.applied} aplicadas
                </span>
              </div>

              {radarJobs.map((job) => {
                const meta = JOB_STATUS_META[job.status];
                return (
                  <div key={job.id}>
                    <button
                      type="button"
                      onClick={() => onEditJob(job)}
                      className="hover:bg-hover -mx-2 flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-xs transition-colors hover:text-slate-50"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-200">
                          {job.role_title}{" "}
                          <span className="text-slate-400">
                            · {job.company}
                          </span>
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-medium ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Fila sem data */}
          {unscheduledBacklogTasks.length > 0 && (
            <section aria-label="Tarefas sem data">
              <div className="border-hairline flex items-center justify-between gap-2 border-b pb-2.5">
                <h2 className="text-sm font-semibold text-slate-200">
                  Fila sem data
                </h2>
                <button
                  type="button"
                  onClick={onOpenNewTask}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 transition-colors hover:text-slate-100"
                >
                  <Plus className="h-3 w-3" />
                  Nova
                </button>
              </div>

              <ul className="divide-hairline divide-y">
                {unscheduledBacklogTasks.map((task) => (
                  <li
                    key={task.id}
                    className="hover:bg-hover -mx-2 flex items-center justify-between gap-2 rounded-lg px-2 py-2 text-xs transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onEditTask(task)}
                      className="hover:text-accent min-w-0 flex-1 truncate text-left text-slate-200"
                    >
                      {task.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onScheduleTaskToday(task)}
                      className="border-tag-edge bg-tag text-tag-fg hover:border-edge inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors hover:text-slate-50"
                    >
                      <CalendarPlus className="h-3 w-3" />
                      Hoje
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      <SmartRescheduleModal
        open={rescheduleTarget !== null}
        event={rescheduleTarget?.event ?? null}
        occurrenceDate={rescheduleTarget?.occurrenceDate ?? null}
        allEvents={[...agenda.today_events, ...agenda.upcoming_events]}
        onClose={() => setRescheduleTarget(null)}
        onSelectSlot={onSmartRescheduleEvent}
      />
    </div>
  );
}
