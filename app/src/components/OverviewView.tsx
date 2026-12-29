import { useMemo, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Briefcase,
  CalendarPlus,
  Check,
  CheckCircle2,
  Circle,
  CornerDownLeft,
  ExternalLink,
  Flag,
  Link2,
  ListTodo,
  Loader2,
  Plus,
  RotateCw,
  Wallet,
  XCircle,
} from "lucide-react";

import {
  formatCurrencyBRL,
  formatDateBR,
  formatEventWhenBR,
  formatMonthYearBR,
  formatRecurrenceSummary,
  getEffectiveEventTimesForDay,
  toNumericAmount,
} from "../lib/formatters";
import {
  isLikelyUrl,
  parseQuickFinanceInput,
  parseQuickTaskInput,
} from "../lib/quickCapture";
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

type CaptureMode = "expense" | "task" | "job_url";

interface OverviewViewProps {
  overview: DashboardOverview | null;
  loading: boolean;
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
  onOpenNewTransaction,
  onOpenNewEvent,
  onOpenNewTask,
  onOpenNewJob,
  onQuickCreateTransaction,
  onQuickCreateTask,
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
  const [captureMode, setCaptureMode] = useState<CaptureMode>("expense");
  const [captureInput, setCaptureInput] = useState("");
  const [captureSubmitting, setCaptureSubmitting] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<{
    event: AgendaEvent;
    occurrenceDate: string;
  } | null>(null);

  const referenceDate = overview?.reference_date ?? "";
  const nowHHMM = currentTimeHHMM();

  const livePreview = useMemo(() => {
    const raw = captureInput.trim();
    if (!raw) {
      return null;
    }
    if (captureMode === "job_url" || isLikelyUrl(raw)) {
      return isLikelyUrl(raw)
        ? { text: "Importar URL", tone: "text-accent" }
        : null;
    }
    if (captureMode === "expense") {
      const parsed = parseQuickFinanceInput(raw);
      if (!parsed) {
        return null;
      }
      const isIncome = parsed.kind === "income";
      return {
        text: `${isIncome ? "+" : "-"}${formatCurrencyBRL(parsed.amount)}`,
        tone: isIncome ? "text-emerald-400" : "text-rose-400",
      };
    }
    const parsedTask = parseQuickTaskInput(raw);
    if (!parsedTask) {
      return null;
    }
    return parsedTask.priority === "high"
      ? { text: "Prioridade alta", tone: "text-amber-300" }
      : null;
  }, [captureInput, captureMode]);

  const visibleTodayEvents = useMemo(() => {
    if (!overview) {
      return [];
    }
    return overview.agenda.today_events.filter(
      (evt) => evt.status !== "not_done" && evt.status !== "cancelled",
    );
  }, [overview]);

  const nextSpotlightEvent = useMemo(() => {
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
    return upcomingNow ?? scheduledToday[0];
  }, [nowHHMM, overview]);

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
      <div className="space-y-7">
        <div className="bg-well h-24 animate-pulse rounded-xl" />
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

  async function handleQuickCaptureSubmit(e: FormEvent) {
    e.preventDefault();
    const raw = captureInput.trim();
    if (!raw) {
      return;
    }

    setCaptureSubmitting(true);
    setCaptureError(null);
    try {
      if (captureMode === "job_url" || isLikelyUrl(raw)) {
        if (!isLikelyUrl(raw)) {
          setCaptureError(
            "Cole um link válido começando com https:// ou http://.",
          );
          return;
        }
        await onImportJobFromUrl(raw);
        setCaptureInput("");
        return;
      }

      if (captureMode === "expense") {
        const parsed = parseQuickFinanceInput(raw);
        if (!parsed) {
          setCaptureError(
            'Informe descrição e valor — ex.: "Almoço 38,50" ou "+Freela 1200".',
          );
          return;
        }
        await onQuickCreateTransaction({
          category_id: null,
          kind: parsed.kind,
          amount: parsed.amount,
          description: parsed.description,
          occurred_on: referenceDate,
          source: "natural_language",
        });
        setCaptureInput("");
        return;
      }

      const parsedTask = parseQuickTaskInput(raw);
      if (!parsedTask) {
        setCaptureError("Digite o título da tarefa.");
        return;
      }
      await onQuickCreateTask(
        parsedTask.title,
        parsedTask.priority,
        referenceDate,
      );
      setCaptureInput("");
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

  const capturePlaceholder =
    captureMode === "expense"
      ? 'Ex.: "Almoço 38,50" ou "+Freela 1500"…'
      : captureMode === "task"
        ? 'Nova tarefa para hoje (termine com "!" p/ prioridade alta)…'
        : "Cole o link da vaga (Gupy, Greenhouse, Lever…)…";

  const radarJobs =
    jobsSection.upcoming_followups.length > 0
      ? jobsSection.upcoming_followups.slice(0, 4)
      : jobsSection.recent_active.slice(0, 4);

  return (
    <div className="space-y-7">
      {/* 1. High-Clarity Day Header + Single-Rail Omni Capture Bar */}
      <section aria-label="Cabeçalho do dia e captura rápida" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-[-0.025em] text-slate-50 sm:text-[26px]">
              {formatFullHeadingDate(referenceDate)}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-slate-400 tabular-nums">
            <span className="border-hairline bg-well rounded-md border px-2.5 py-1">
              {agenda.events_today_count} compromissos
            </span>
            <span className="border-hairline bg-well rounded-md border px-2.5 py-1">
              {agenda.pending_tasks_count} tarefas
            </span>
            {jobsSection.summary.interviewing > 0 && (
              <button
                type="button"
                onClick={onNavigateJobs}
                className="text-accent border-edge bg-panel hover:border-accent/60 rounded-md border px-2.5 py-1 transition-colors"
              >
                {jobsSection.summary.interviewing} entrevista(s)
              </button>
            )}
          </div>
        </div>

        {/* Single-row 34px Key Dates Countdown Rail (zero vertical clutter on mobile) */}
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
                  <span className="max-w-[140px] truncate font-medium text-slate-100">
                    {ms.title}
                  </span>
                  {ms.total_items > 0 && (
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {ms.progress_percent}%
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        <form onSubmit={handleQuickCaptureSubmit} className="space-y-2.5">
          <div className="focus-within:border-accent/70 border-edge bg-well flex flex-col gap-2 rounded-xl border p-1.5 transition-colors sm:flex-row sm:items-center">
            <div
              role="group"
              aria-label="Tipo de captura rápida"
              className="bg-cover inline-flex shrink-0 items-center gap-0.5 self-start rounded-lg p-0.5 sm:self-auto"
            >
              {(
                [
                  { id: "expense", label: "Gasto", icon: Wallet },
                  { id: "task", label: "Tarefa", icon: ListTodo },
                  { id: "job_url", label: "Vaga URL", icon: Link2 },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = captureMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setCaptureMode(item.id);
                      setCaptureError(null);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                        : "border border-transparent text-slate-400 hover:text-slate-100"
                    }`}
                  >
                    <Icon
                      className={`h-3.5 w-3.5 ${active ? "text-accent" : ""}`}
                    />
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-1 items-center gap-2 pl-1">
              <label className="min-w-0 flex-1">
                <span className="sr-only">Captura rápida</span>
                <input
                  type={captureMode === "job_url" ? "url" : "text"}
                  name="quick_capture"
                  autoComplete="off"
                  value={captureInput}
                  onChange={(e) => {
                    setCaptureInput(e.target.value);
                    if (captureError) {
                      setCaptureError(null);
                    }
                  }}
                  placeholder={capturePlaceholder}
                  className="w-full bg-transparent py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none sm:text-sm"
                />
              </label>

              {livePreview && (
                <span
                  className={`border-edge bg-panel hidden shrink-0 rounded-md border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums md:inline-block ${livePreview.tone}`}
                >
                  {livePreview.text}
                </span>
              )}

              <button
                type="submit"
                disabled={captureSubmitting || !captureInput.trim()}
                className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors disabled:opacity-40"
              >
                {captureSubmitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Salvando…
                  </>
                ) : (
                  <>
                    <span>Registrar</span>
                    <CornerDownLeft className="hidden h-3 w-3 opacity-80 sm:inline" />
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenNewEvent}
              className="hover:border-edge hover:bg-hover inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-xs text-slate-400 transition-colors hover:text-slate-100"
            >
              <Plus className="text-accent h-3 w-3" />
              Nova atividade
            </button>
            <button
              type="button"
              onClick={onOpenNewTransaction}
              className="hover:border-edge hover:bg-hover inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-xs text-slate-400 transition-colors hover:text-slate-100"
            >
              <Plus className="text-accent h-3 w-3" />
              Lançamento completo
            </button>
            <button
              type="button"
              onClick={onOpenNewJob}
              className="hover:border-edge hover:bg-hover inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-xs text-slate-400 transition-colors hover:text-slate-100"
            >
              <Briefcase className="text-accent h-3 w-3" />
              Vaga manual
            </button>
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

      {/* Immediate Next Commitment Spotlight */}
      {nextSpotlightEvent && (
        <div className="border-edge bg-panel flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span className="text-accent border-edge bg-well shrink-0 rounded-md border px-2 py-1 font-mono text-xs font-semibold tabular-nums">
              {nextSpotlightEvent.all_day
                ? "HOJE"
                : getEffectiveEventTimesForDay(
                    nextSpotlightEvent,
                    referenceDate,
                  ).startTime}
            </span>
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() =>
                  onEditEvent(
                    nextSpotlightEvent,
                    nextSpotlightEvent.original_occurrence_date || referenceDate,
                  )
                }
                className="hover:text-accent block w-full truncate text-left text-sm font-semibold text-slate-50 transition-colors"
              >
                {nextSpotlightEvent.title}
              </button>
              {nextSpotlightEvent.location && (
                <p className="truncate text-xs text-slate-400">
                  {nextSpotlightEvent.location}
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-auto">
            <button
              type="button"
              onClick={() =>
                void onToggleEventDone(
                  nextSpotlightEvent,
                  nextSpotlightEvent.original_occurrence_date || referenceDate,
                )
              }
              className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors"
            >
              <Check className="h-3.5 w-3.5" />
              Concluir
            </button>
            <button
              type="button"
              onClick={() =>
                void onMarkEventNotDone(
                  nextSpotlightEvent,
                  nextSpotlightEvent.original_occurrence_date || referenceDate,
                )
              }
              title="Marcar como não cumprido (sai de Hoje e mantém registro na Agenda)"
              className="border-edge bg-well hover:bg-hover inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:text-rose-400"
            >
              <XCircle className="h-3.5 w-3.5" />
              Não cumpri
            </button>
            <button
              type="button"
              onClick={() =>
                setRescheduleTarget({
                  event: nextSpotlightEvent,
                  occurrenceDate:
                    nextSpotlightEvent.original_occurrence_date ||
                    referenceDate,
                })
              }
              className="border-edge bg-well hover:bg-hover inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:text-slate-50"
            >
              <RotateCw className="h-3 w-3" />
              Reagendar
            </button>
          </div>
        </div>
      )}

      {/* 2. Asymmetric 12-Column Operational Workspace (No Nested Card Boxes) */}
      <div className="grid grid-cols-1 gap-9 pt-1 lg:grid-cols-12 xl:gap-12">
        {/* LEFT COLUMN (7/12) — ROTEIRO DE HOJE & PRÓXIMOS DIAS */}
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
                      <span className="w-12 shrink-0 font-mono text-xs font-semibold text-amber-300 tabular-nums">
                        HOJE
                      </span>
                      <span className="truncate text-sm font-medium text-slate-100">
                        Follow-up · {job.role_title} ({job.company})
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="border-tag-edge bg-tag text-tag-fg rounded-md border px-2 py-0.5 text-[11px]">
                        Vaga
                      </span>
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
                  </div>
                ))}

                {visibleTodayEvents.map((evt) => {
                  const isDone = evt.status === "completed";
                  const times = getEffectiveEventTimesForDay(
                    evt,
                    referenceDate,
                  );
                  const occDate =
                    evt.original_occurrence_date || referenceDate;

                  return (
                    <div
                      key={`evt-${evt.id}`}
                      className={`group hover:bg-hover -mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 transition-colors ${
                        isDone ? "opacity-55" : ""
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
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

                        <button
                          type="button"
                          onClick={() => onEditEvent(evt, occDate)}
                          className="flex min-w-0 flex-1 items-baseline gap-3 text-left"
                        >
                          <span className="text-accent w-12 shrink-0 font-mono text-xs font-semibold tabular-nums">
                            {evt.all_day ? "Dia" : times.startTime}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p
                              className={`truncate text-sm font-medium ${
                                isDone
                                  ? "text-slate-400 line-through"
                                  : "text-slate-100"
                              }`}
                            >
                              {evt.title}
                            </p>
                            {(evt.description || evt.location) && (
                              <p className="truncate text-xs text-slate-500">
                                {evt.location ?? ""}
                                {evt.location && evt.description ? " · " : ""}
                                {evt.description ?? ""}
                              </p>
                            )}
                          </div>
                        </button>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {evt.is_routine && (
                          <span className="border-tag-edge bg-tag text-tag-fg hidden rounded-md border px-2 py-0.5 text-[11px] sm:inline-block">
                            {evt.parent_event_id
                              ? "Ajustado"
                              : formatRecurrenceSummary(
                                  evt.recurrence_pattern,
                                  evt.recurrence_weekdays,
                                )}
                          </span>
                        )}
                        {!isDone && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void onMarkEventNotDone(evt, occDate)
                              }
                              title="Marcar como não cumprido (mantém histórico na Agenda)"
                              aria-label={`Marcar ${evt.title} como não cumprido`}
                              className="hover:bg-panel rounded-md p-1.5 text-slate-400 transition-colors hover:text-rose-400"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setRescheduleTarget({
                                  event: evt,
                                  occurrenceDate: occDate,
                                })
                              }
                              title="Reagendar compromisso"
                              aria-label={`Reagendar ${evt.title}`}
                              className="hover:bg-panel rounded-md p-1.5 text-slate-400 transition-colors hover:text-slate-100"
                            >
                              <RotateCw className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}

                {dueTodayOrOverdueTasks.map((task) => {
                  const isOverdue = Boolean(
                    task.due_on && task.due_on < referenceDate,
                  );
                  return (
                    <div
                      key={`task-${task.id}`}
                      className="hover:bg-hover -mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 transition-colors"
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
                            className={`w-12 shrink-0 font-mono text-xs font-semibold tabular-nums ${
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

                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] ${
                            isOverdue
                              ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                              : "border-tag-edge bg-tag text-tag-fg"
                          }`}
                        >
                          {isOverdue ? "Atrasada" : "Tarefa"}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void onMarkTaskNotDone(
                              task,
                              task.original_occurrence_date ||
                                task.due_on ||
                                referenceDate,
                            )
                          }
                          title="Marcar como não cumprida (mantém histórico na Agenda)"
                          aria-label={`Marcar tarefa ${task.title} como não cumprida`}
                          className="hover:bg-panel rounded-md p-1.5 text-slate-400 transition-colors hover:text-rose-400"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                        </button>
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
                      {isPaused && (
                        <span className="shrink-0 rounded border border-amber-500/35 bg-amber-500/12 px-1 py-0.5 text-[9px] font-semibold text-amber-400">
                          Pausada
                        </span>
                      )}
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
                Carreira & Vagas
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
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void onMarkTaskNotDone(task)}
                        title="Marcar como não cumprida (mantém registro na Agenda)"
                        aria-label={`Marcar ${task.title} como não cumprida`}
                        className="hover:bg-panel rounded-md p-1 text-slate-400 transition-colors hover:text-rose-400"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onScheduleTaskToday(task)}
                        className="border-tag-edge bg-tag text-tag-fg hover:border-edge inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors hover:text-slate-50"
                      >
                        <CalendarPlus className="h-3 w-3" />
                        Hoje
                      </button>
                    </div>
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
