import { useMemo, useState, type FormEvent } from "react";
import {
  ArrowRight,
  CalendarPlus,
  Check,
  CheckCircle2,
  Circle,
  ExternalLink,
  Link2,
  ListTodo,
  Loader2,
  Plus,
  RotateCw,
  Wallet,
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
  onScheduleTaskToday: (task: Task) => Promise<void>;
  onSmartRescheduleEvent: (
    event: AgendaEvent,
    occurrenceDate: string,
    slot: SuggestedSlot,
  ) => Promise<void>;
  onNavigateFinance: () => void;
  onNavigateAgenda: () => void;
  onNavigateJobs: () => void;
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
  onScheduleTaskToday,
  onSmartRescheduleEvent,
  onNavigateFinance,
  onNavigateAgenda,
  onNavigateJobs,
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

  const nextSpotlightEvent = useMemo(() => {
    if (!overview) {
      return null;
    }
    const scheduledToday = overview.agenda.today_events.filter(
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
      <div className="space-y-6">
        <div className="h-16 animate-pulse rounded-lg bg-slate-900/70" />
        <div className="grid gap-8 lg:grid-cols-12">
          <div className="h-72 animate-pulse rounded-lg bg-slate-900/70 lg:col-span-7" />
          <div className="h-72 animate-pulse rounded-lg bg-slate-900/70 lg:col-span-5" />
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

  const totalTodayEvents = agenda.today_events.length;
  const completedTodayEvents = agenda.today_events.filter(
    (e) => e.status === "completed",
  ).length;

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
      ? 'Lançamento rápido: "Almoço 38,50" ou "+Freela 1500"…'
      : captureMode === "task"
        ? 'Nova tarefa para hoje (termine com "!" p/ prioridade alta)…'
        : "Cole o link da vaga (Gupy, Greenhouse, Lever…) para salvar…";

  const radarJobs =
    jobsSection.upcoming_followups.length > 0
      ? jobsSection.upcoming_followups.slice(0, 4)
      : jobsSection.recent_active.slice(0, 4);

  return (
    <div className="space-y-6">
      {/* 1. Open Editorial Day Heading + Flat Quick Capture (NO outer card box) */}
      <section aria-label="Cabeçalho do dia e captura rápida" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-bold tracking-tight text-slate-50">
            {formatFullHeadingDate(referenceDate)}
          </h2>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-xs text-slate-400 tabular-nums">
            <span>{agenda.events_today_count} pendentes</span>
            <span aria-hidden="true">·</span>
            <span>{agenda.pending_tasks_count} tarefas</span>
            {jobsSection.summary.interviewing > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-sage-300">
                  {jobsSection.summary.interviewing} entrevista(s)
                </span>
              </>
            )}
          </div>
        </div>

        <form onSubmit={handleQuickCaptureSubmit} className="space-y-2">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div
              role="group"
              aria-label="Tipo de captura rápida"
              className="bg-cover inline-flex shrink-0 items-center gap-0.5 self-start rounded-lg border border-slate-800 p-0.5 sm:self-auto"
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
                        ? "bg-pine-600 text-[#F2F7F4]"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-1 gap-2">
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
                  className="focus:border-sage-400 w-full rounded-lg border border-[#24332C] bg-[#0E1412] px-3.5 py-2 text-xs text-slate-100 placeholder:text-[#647A70] focus:outline-none sm:text-sm"
                />
              </label>

              <button
                type="submit"
                disabled={captureSubmitting || !captureInput.trim()}
                className="bg-pine-500 hover:bg-pine-400 inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-[#F4F8F6] transition-colors disabled:opacity-45"
              >
                {captureSubmitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Salvando…
                  </>
                ) : (
                  "Registrar"
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              Atalhos completos:{" "}
              <button
                type="button"
                onClick={onOpenNewEvent}
                className="text-slate-400 underline decoration-slate-700 underline-offset-3 hover:text-slate-200"
              >
                + Compromisso
              </button>
              {" · "}
              <button
                type="button"
                onClick={onOpenNewTransaction}
                className="text-slate-400 underline decoration-slate-700 underline-offset-3 hover:text-slate-200"
              >
                + Lançamento
              </button>
              {" · "}
              <button
                type="button"
                onClick={onOpenNewJob}
                className="text-slate-400 underline decoration-slate-700 underline-offset-3 hover:text-slate-200"
              >
                + Vaga manual
              </button>
            </span>
          </div>

          {captureError && (
            <p
              role="alert"
              className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            >
              {captureError}
            </p>
          )}
        </form>
      </section>

      {/* Optional Quiet Spotlight Strip for Immediate Next Commitment */}
      {nextSpotlightEvent && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#24332C] bg-[#0E1512] px-4 py-3">
          <div className="flex min-w-0 flex-1 items-baseline gap-3">
            <span className="text-sage-300 shrink-0 font-mono text-xs font-semibold tabular-nums">
              {nextSpotlightEvent.all_day
                ? "HOJE"
                : getEffectiveEventTimesForDay(
                    nextSpotlightEvent,
                    referenceDate,
                  ).startTime}
            </span>
            <button
              type="button"
              onClick={() =>
                onEditEvent(
                  nextSpotlightEvent,
                  nextSpotlightEvent.original_occurrence_date || referenceDate,
                )
              }
              className="hover:text-sage-200 truncate text-left text-sm font-semibold text-slate-50"
            >
              {nextSpotlightEvent.title}
            </button>
            {nextSpotlightEvent.location && (
              <span className="hidden truncate text-xs text-slate-400 sm:inline">
                · {nextSpotlightEvent.location}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                void onToggleEventDone(
                  nextSpotlightEvent,
                  nextSpotlightEvent.original_occurrence_date || referenceDate,
                )
              }
              className="bg-pine-500 hover:bg-pine-400 inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold text-[#F4F8F6] transition-colors"
            >
              <Check className="h-3.5 w-3.5" />
              Concluir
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
              className="inline-flex items-center gap-1 rounded-md border border-[#273830] bg-[#16201C] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:text-slate-100"
            >
              <RotateCw className="h-3 w-3" />
              Reagendar
            </button>
          </div>
        </div>
      )}

      {/* 2. Two Open Editorial Columns Separated by Whitespace (NO nested card boxes!) */}
      <div className="grid grid-cols-1 gap-8 pt-1 lg:grid-cols-12">
        {/* LEFT COLUMN (7/12) — ROTEIRO DE HOJE */}
        <section
          aria-label="Roteiro de hoje"
          className="min-w-0 space-y-6 lg:col-span-7"
        >
          <div>
            <div className="flex items-baseline justify-between gap-2 border-b border-[#212E28] pb-2">
              <div className="flex items-baseline gap-2.5">
                <h3 className="text-xs font-semibold text-slate-400">
                  Roteiro de hoje
                </h3>
                {totalTodayEvents > 0 && (
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {completedTodayEvents}/{totalTodayEvents}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onNavigateAgenda}
                className="text-sage-300 hover:text-sage-200 inline-flex items-center gap-1 text-xs font-medium transition-colors"
              >
                Agenda completa
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            {agenda.today_events.length === 0 &&
            dueTodayOrOverdueTasks.length === 0 &&
            dueTodayJobFollowups.length === 0 ? (
              <p className="py-6 text-xs text-slate-500">
                Nenhum compromisso ou prazo pendente para hoje.
              </p>
            ) : (
              <div className="divide-y divide-[#1D2823]">
                {/* Job follow-ups due today */}
                {dueTodayJobFollowups.map((job) => (
                  <div
                    key={`job-${job.id}`}
                    className="flex items-center justify-between gap-3 py-2.5 transition-colors hover:bg-[#18221E]/70"
                  >
                    <button
                      type="button"
                      onClick={() => onEditJob(job)}
                      className="flex min-w-0 flex-1 items-baseline gap-3 text-left"
                    >
                      <span className="shrink-0 font-mono text-xs font-semibold text-amber-300 tabular-nums">
                        HOJE
                      </span>
                      <span className="truncate text-sm font-medium text-slate-100">
                        Follow-up · {job.role_title} ({job.company})
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="rounded-md border border-[#273830] bg-[#18221E] px-2 py-0.5 text-[11px] text-[#A4BDB2]">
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

                {/* Today's events & routines — flat hairline rows */}
                {agenda.today_events.map((evt) => {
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
                      className={`group flex items-center justify-between gap-3 py-2.5 transition-colors hover:bg-[#18221E]/70 ${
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
                          className="text-slate-400 hover:text-sage-300 shrink-0 rounded p-0.5 transition-colors"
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
                          <span className="text-sage-300 w-11 shrink-0 font-mono text-xs font-semibold tabular-nums">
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
                          <span className="hidden rounded-md border border-[#273830] bg-[#18221E] px-2 py-0.5 text-[11px] text-[#A4BDB2] sm:inline-block">
                            {evt.parent_event_id
                              ? "Ajustado"
                              : formatRecurrenceSummary(
                                  evt.recurrence_pattern,
                                  evt.recurrence_weekdays,
                                )}
                          </span>
                        )}
                        {!isDone && (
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
                            className="rounded p-1 text-slate-400 transition-colors hover:bg-[#1D2823] hover:text-slate-100"
                          >
                            <RotateCw className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Tasks due today or overdue */}
                {dueTodayOrOverdueTasks.map((task) => {
                  const isOverdue = Boolean(
                    task.due_on && task.due_on < referenceDate,
                  );
                  return (
                    <div
                      key={`task-${task.id}`}
                      className="flex items-center justify-between gap-3 py-2.5 transition-colors hover:bg-[#18221E]/70"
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
                          className="text-slate-400 hover:text-sage-300 shrink-0 rounded p-0.5"
                        >
                          <Circle className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditTask(task)}
                          className="flex min-w-0 flex-1 items-baseline gap-3 text-left"
                        >
                          <span
                            className={`w-11 shrink-0 font-mono text-xs font-semibold tabular-nums ${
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

                      <span
                        className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] ${
                          isOverdue
                            ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                            : "border-[#273830] bg-[#18221E] text-[#A4BDB2]"
                        }`}
                      >
                        {isOverdue ? "Atrasada" : "Tarefa"}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Upcoming 7 days — flat list */}
          {agenda.upcoming_events.length > 0 && (
            <div>
              <div className="border-b border-[#212E28] pb-2">
                <h3 className="text-xs font-semibold text-slate-400">
                  Próximos dias
                </h3>
              </div>
              <ul className="divide-y divide-[#1D2823]">
                {agenda.upcoming_events.slice(0, 4).map((evt) => (
                  <li key={evt.id}>
                    <button
                      type="button"
                      onClick={() => onEditEvent(evt)}
                      className="flex w-full items-baseline justify-between gap-3 py-2 text-left text-xs transition-colors hover:bg-[#18221E]/70"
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
        <div className="min-w-0 space-y-7 lg:col-span-5">
          {/* Pulso Financeiro (Flat Ledger) */}
          <section aria-label="Pulso financeiro do mês">
            <div className="flex items-baseline justify-between gap-2 border-b border-[#212E28] pb-2">
              <h3 className="text-xs font-semibold text-slate-400">
                Pulso de {formatMonthYearBR(finance.month_start)}
              </h3>
              <button
                type="button"
                onClick={onNavigateFinance}
                className="text-sage-300 hover:text-sage-200 inline-flex items-center gap-1 text-xs font-medium transition-colors"
              >
                Finanças
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="divide-y divide-[#1D2823]">
              <div className="py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs text-slate-400">Saldo livre</span>
                  <span
                    className={`font-mono text-sm font-semibold tabular-nums ${
                      monthBalance >= 0 ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {monthBalance >= 0 ? "+" : ""}
                    {formatCurrencyBRL(monthBalance)}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#0E1412]">
                  <div
                    className={`h-full rounded-full transition-all ${
                      expenseSharePct >= 90
                        ? "bg-rose-400"
                        : expenseSharePct >= 75
                          ? "bg-amber-400"
                          : "bg-sage-400"
                    }`}
                    style={{ width: `${expenseSharePct}%` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-slate-500 tabular-nums">
                  <span>Entradas {formatCurrencyBRL(totalIncome)}</span>
                  <span>Saídas {formatCurrencyBRL(totalExpense)}</span>
                </div>
              </div>

              {finance.recent_transactions.slice(0, 3).map((tx) => {
                const isIncome = tx.kind === "income";
                return (
                  <div
                    key={tx.id}
                    className="flex items-baseline justify-between gap-2 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-baseline gap-2">
                      <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatDateBR(tx.occurred_on).slice(0, 5)}
                      </span>
                      <span className="truncate text-slate-200">
                        {tx.description}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 font-mono font-semibold tabular-nums ${
                        isIncome ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {isIncome ? "+" : "-"}
                      {formatCurrencyBRL(tx.amount)}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Radar de Vagas (Flat Ledger) */}
          <section aria-label="Radar de vagas">
            <div className="flex items-baseline justify-between gap-2 border-b border-[#212E28] pb-2">
              <h3 className="text-xs font-semibold text-slate-400">
                Carreira & Vagas
              </h3>
              <button
                type="button"
                onClick={onNavigateJobs}
                className="text-sage-300 hover:text-sage-200 inline-flex items-center gap-1 text-xs font-medium transition-colors"
              >
                Ver funil ({jobsSection.summary.total})
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="divide-y divide-[#1D2823]">
              <div className="flex items-center justify-between py-2.5 text-xs">
                <span className="text-slate-400">Processos ativos</span>
                <span className="font-mono font-semibold text-slate-200 tabular-nums">
                  {jobsSection.summary.interviewing} entrevistas ·{" "}
                  {jobsSection.summary.applied} aplicadas
                </span>
              </div>

              {radarJobs.map((job) => {
                const meta = JOB_STATUS_META[job.status];
                return (
                  <div key={job.id} className="py-2">
                    <button
                      type="button"
                      onClick={() => onEditJob(job)}
                      className="flex w-full items-center justify-between gap-2 text-left text-xs transition-colors hover:text-slate-50"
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

          {/* Sem Data / Backlog Quick Pull */}
          {unscheduledBacklogTasks.length > 0 && (
            <section aria-label="Tarefas sem data">
              <div className="flex items-baseline justify-between gap-2 border-b border-[#212E28] pb-2">
                <h3 className="text-xs font-semibold text-slate-400">
                  Fila sem data
                </h3>
                <button
                  type="button"
                  onClick={onOpenNewTask}
                  className="inline-flex items-center gap-0.5 text-xs text-slate-400 hover:text-slate-200"
                >
                  <Plus className="h-3 w-3" />
                  Nova
                </button>
              </div>

              <ul className="divide-y divide-[#1D2823]">
                {unscheduledBacklogTasks.map((task) => (
                  <li
                    key={task.id}
                    className="flex items-center justify-between gap-2 py-2 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onEditTask(task)}
                      className="hover:text-sage-200 min-w-0 flex-1 truncate text-left text-slate-200"
                    >
                      {task.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onScheduleTaskToday(task)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#273830] bg-[#18221E] px-2 py-1 text-[11px] font-medium text-[#A4BDB2] transition-colors hover:border-slate-600 hover:text-slate-100"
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
