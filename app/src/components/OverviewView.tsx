import { useMemo, useState, type FormEvent } from "react";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Briefcase,
  CalendarClock,
  CalendarPlus,
  Check,
  CheckCircle2,
  Circle,
  ExternalLink,
  Inbox,
  Link2,
  ListTodo,
  Loader2,
  MapPin,
  Plus,
  Repeat,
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
  onQuickCreateTask: (title: string, priority: TaskPriority, dueOn: string) => Promise<void>;
  onImportJobFromUrl: (url: string) => Promise<void>;
  onEditEvent: (event: AgendaEvent, occurrenceDate?: string) => void;
  onEditTask: (task: Task) => void;
  onEditJob: (job: JobApplication) => void;
  onToggleEventDone: (event: AgendaEvent, occurrenceDate?: string) => Promise<void>;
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
    return overview.agenda.pending_tasks.filter(
      (t) => Boolean(t.due_on && t.due_on <= overview.reference_date),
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
    return overview.jobs.upcoming_followups.filter(
      (job) =>
        Boolean(job.next_step_on && job.next_step_on <= overview.reference_date),
    );
  }, [overview]);

  if (loading && !overview) {
    return (
      <div className="space-y-5">
        <div className="h-28 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60" />
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="h-96 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60 lg:col-span-7" />
          <div className="h-96 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60 lg:col-span-5" />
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
      // Auto-route pasted URLs to job importer regardless of selected pill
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
    <div className="space-y-5">
      {/* 1. Day Command Header + Quick Capture Bar */}
      <section
        aria-label="Mesa de comando e captura rápida"
        className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-baseline sm:justify-between">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-50 sm:text-xl">
              {formatFullHeadingDate(referenceDate)}
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 tabular-nums">
              <span>
                <strong className="font-mono font-semibold text-slate-200">
                  {agenda.events_today_count}
                </strong>{" "}
                compromisso(s) restante(s)
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="font-mono font-semibold text-slate-200">
                  {agenda.pending_tasks_count}
                </strong>{" "}
                tarefa(s) pendente(s)
              </span>
              {jobsSection.summary.interviewing > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300">
                    <strong className="font-mono font-semibold">
                      {jobsSection.summary.interviewing}
                    </strong>{" "}
                    em entrevista
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                Saldo {formatMonthYearBR(finance.month_start)}:{" "}
                <strong
                  className={`font-mono ${
                    monthBalance >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {formatCurrencyBRL(monthBalance)}
                </strong>
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenNewEvent}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-700 hover:text-slate-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Compromisso
            </button>
            <button
              type="button"
              onClick={onOpenNewTransaction}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-700 hover:text-slate-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Lançamento completo
            </button>
          </div>
        </div>

        <form onSubmit={handleQuickCaptureSubmit} className="mt-4 space-y-2">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div
              role="group"
              aria-label="Tipo de captura rápida"
              className="inline-flex shrink-0 items-center gap-1 self-start rounded-xl border border-slate-800 bg-slate-950 p-1 sm:self-auto"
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
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? "bg-slate-800 text-slate-50"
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
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3.5 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none sm:text-sm"
                />
              </label>

              <button
                type="submit"
                disabled={captureSubmitting || !captureInput.trim()}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-50"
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

          {captureError && (
            <p
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            >
              {captureError}
            </p>
          )}
        </form>
      </section>

      {/* 2. Asymmetric Main Command Grid: Today & Now (7 cols) | Pulse (5 cols) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT COLUMN — TODAY & NOW */}
        <section
          aria-label="Linha do tempo de hoje"
          className="space-y-4 lg:col-span-7"
        >
          {/* Next / Now Focal Spotlight */}
          {nextSpotlightEvent && (
            <div className="rounded-2xl border border-amber-500/35 bg-slate-900/95 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                    <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                    <span>Próximo compromisso</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {nextSpotlightEvent.all_day
                        ? "Dia inteiro"
                        : (() => {
                            const t = getEffectiveEventTimesForDay(
                              nextSpotlightEvent,
                              referenceDate,
                            );
                            return `${t.startTime}–${t.endTime}`;
                          })()}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onEditEvent(
                        nextSpotlightEvent,
                        nextSpotlightEvent.original_occurrence_date ||
                          referenceDate,
                      )
                    }
                    className="mt-1 block truncate text-left text-base font-bold text-slate-50 hover:text-amber-200"
                  >
                    {nextSpotlightEvent.title}
                  </button>
                  {nextSpotlightEvent.location && (
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
                      <MapPin className="h-3 w-3 shrink-0" />
                      <span className="truncate">
                        {nextSpotlightEvent.location}
                      </span>
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void onToggleEventDone(
                        nextSpotlightEvent,
                        nextSpotlightEvent.original_occurrence_date ||
                          referenceDate,
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-400"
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
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-amber-500/40 hover:text-amber-200"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    Reagendar
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Unified Today Timeline */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5">
            <div className="mb-3.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <h3 className="text-sm font-bold text-slate-100">
                  Roteiro de hoje
                </h3>
                {totalTodayEvents > 0 && (
                  <span className="rounded-full border border-slate-800 bg-slate-950 px-2.5 py-0.5 text-[11px] font-semibold text-slate-300 tabular-nums">
                    {completedTodayEvents}/{totalTodayEvents} concluídos
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onNavigateAgenda}
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 transition-colors hover:text-amber-300"
              >
                Abrir agenda
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {agenda.today_events.length === 0 &&
            dueTodayOrOverdueTasks.length === 0 &&
            dueTodayJobFollowups.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 px-4 py-8 text-center">
                <p className="text-sm font-medium text-slate-300">
                  Agenda livre por hoje
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Use a barra acima para registrar uma tarefa ou aproveite para
                  adiantar itens sem data.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {/* Job follow-ups due today / overdue */}
                {dueTodayJobFollowups.map((job) => (
                  <div
                    key={`job-${job.id}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => onEditJob(job)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <Briefcase className="h-4 w-4 shrink-0 text-amber-300" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-amber-100 sm:text-sm">
                          Follow-up: {job.role_title} · {job.company}
                        </p>
                        <p className="text-[11px] text-amber-200/80 tabular-nums">
                          Agendado para {formatDateBR(job.next_step_on!)}
                        </p>
                      </div>
                    </button>
                    {job.url && (
                      <a
                        href={job.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Abrir link da vaga ${job.role_title}`}
                        className="rounded-lg border border-amber-500/30 bg-slate-950/60 p-1.5 text-amber-200 hover:bg-slate-950"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                ))}

                {/* Today's events & routines */}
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
                      className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
                        isDone
                          ? "border-slate-800/80 bg-slate-950/50 opacity-65"
                          : "border-slate-800 bg-slate-950 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => void onToggleEventDone(evt, occDate)}
                          aria-label={
                            isDone
                              ? `Reabrir ${evt.title}`
                              : `Concluir ${evt.title}`
                          }
                          className="mt-0.5 shrink-0 rounded-md p-0.5 text-sky-400 hover:bg-slate-800 hover:text-sky-300"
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
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-amber-300 tabular-nums">
                              {evt.all_day
                                ? "Dia todo"
                                : `${times.startTime}–${times.endTime}`}
                            </span>
                            <span
                              className={`truncate text-xs font-semibold sm:text-sm ${
                                isDone
                                  ? "text-slate-400 line-through"
                                  : "text-slate-100"
                              }`}
                            >
                              {evt.title}
                            </span>
                            {evt.is_routine && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                                <Repeat className="h-2.5 w-2.5" />
                                {evt.parent_event_id
                                  ? "Ajustado"
                                  : formatRecurrenceSummary(
                                      evt.recurrence_pattern,
                                      evt.recurrence_weekdays,
                                    )}
                              </span>
                            )}
                          </div>
                          {(evt.description || evt.location) && (
                            <p className="mt-0.5 truncate text-[11px] text-slate-400">
                              {evt.location ? `${evt.location}` : ""}
                              {evt.location && evt.description ? " · " : ""}
                              {evt.description ?? ""}
                            </p>
                          )}
                        </button>
                      </div>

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
                          className="shrink-0 rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-300 transition-colors hover:border-amber-500/40 hover:text-amber-300"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                        </button>
                      )}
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
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 hover:border-slate-700"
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
                          className="shrink-0 rounded-md p-0.5 text-amber-400 hover:bg-slate-800 hover:text-amber-300"
                        >
                          <Circle className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditTask(task)}
                          className="min-w-0 flex-1 truncate text-left text-xs font-medium text-slate-100 hover:text-amber-200 sm:text-sm"
                        >
                          {task.title}
                        </button>
                      </div>

                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                          isOverdue
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {isOverdue
                          ? `Atrasada (${formatDateBR(task.due_on!).slice(0, 5)})`
                          : "Tarefa · Hoje"}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Compact Upcoming 7 Days */}
            {agenda.upcoming_events.length > 0 && (
              <div className="mt-4 border-t border-slate-800/80 pt-3.5">
                <p className="mb-2 text-xs font-semibold text-slate-400">
                  Próximos dias
                </p>
                <ul className="divide-y divide-slate-800/70 rounded-xl border border-slate-800/80 bg-slate-950/60">
                  {agenda.upcoming_events.slice(0, 4).map((evt) => (
                    <li key={evt.id}>
                      <button
                        type="button"
                        onClick={() => onEditEvent(evt)}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-slate-900"
                      >
                        <span className="truncate font-medium text-slate-200">
                          {evt.title}
                        </span>
                        <span className="shrink-0 text-slate-400 tabular-nums">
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
          </div>
        </section>

        {/* RIGHT COLUMN — PULSE: FINANCE, JOBS RADAR & INBOX */}
        <div className="space-y-4 lg:col-span-5">
          {/* Financial Pulse */}
          <section
            aria-label="Pulso financeiro do mês"
            className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-100">
                Pulso financeiro · {formatMonthYearBR(finance.month_start)}
              </h3>
              <button
                type="button"
                onClick={onNavigateFinance}
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 transition-colors hover:text-amber-300"
              >
                Detalhes
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950 p-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-slate-400">Saldo do mês</span>
                <span
                  className={`font-mono text-lg font-bold tabular-nums ${
                    monthBalance >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {formatCurrencyBRL(monthBalance)}
                </span>
              </div>

              <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-900">
                <div
                  className={`h-full rounded-full transition-all ${
                    expenseSharePct >= 90
                      ? "bg-rose-400"
                      : expenseSharePct >= 70
                        ? "bg-amber-400"
                        : "bg-emerald-400"
                  }`}
                  style={{ width: `${expenseSharePct}%` }}
                />
              </div>

              <div className="mt-2.5 flex items-center justify-between text-xs tabular-nums">
                <span className="inline-flex items-center gap-1 text-emerald-300">
                  <ArrowUpRight className="h-3.5 w-3.5" />
                  {formatCurrencyBRL(totalIncome)}
                </span>
                <span className="text-[11px] text-slate-500">
                  {totalIncome > 0
                    ? `${expenseSharePct}% comprometido`
                    : `${finance.month_summary.transaction_count} lanç.`}
                </span>
                <span className="inline-flex items-center gap-1 text-rose-300">
                  <ArrowDownLeft className="h-3.5 w-3.5" />
                  {formatCurrencyBRL(totalExpense)}
                </span>
              </div>
            </div>

            {finance.recent_transactions.length > 0 && (
              <ul className="mt-3 divide-y divide-slate-800/80">
                {finance.recent_transactions.slice(0, 3).map((tx) => {
                  const isIncome = tx.kind === "income";
                  return (
                    <li
                      key={tx.id}
                      className="flex items-center justify-between gap-2 py-2 text-xs first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-200">
                          {tx.description}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">
                          {formatDateBR(tx.occurred_on).slice(0, 5)}
                          {tx.category_name ? ` · ${tx.category_name}` : ""}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 font-semibold tabular-nums ${
                          isIncome ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {isIncome ? "+" : "-"} {formatCurrencyBRL(tx.amount)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Career / Jobs Radar */}
          <section
            aria-label="Radar de vagas"
            className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-100">
                Radar de vagas
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenNewJob}
                  aria-label="Cadastrar nova vaga"
                  className="rounded-lg border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] font-semibold text-slate-300 hover:border-slate-700 hover:text-slate-100"
                >
                  + Vaga
                </button>
                <button
                  type="button"
                  onClick={onNavigateJobs}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 transition-colors hover:text-amber-300"
                >
                  Ver todas
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-4 gap-2 text-center tabular-nums">
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-2">
                <p className="text-sm font-bold text-slate-100">
                  {jobsSection.summary.saved}
                </p>
                <p className="text-[10px] text-slate-400">Salvas</p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-2">
                <p className="text-sm font-bold text-sky-300">
                  {jobsSection.summary.applied}
                </p>
                <p className="text-[10px] text-slate-400">Aplicadas</p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-2">
                <p className="text-sm font-bold text-amber-300">
                  {jobsSection.summary.interviewing}
                </p>
                <p className="text-[10px] text-slate-400">Entrevistas</p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-2">
                <p className="text-sm font-bold text-emerald-300">
                  {jobsSection.summary.offer}
                </p>
                <p className="text-[10px] text-slate-400">Propostas</p>
              </div>
            </div>

            {radarJobs.length === 0 ? (
              <p className="mt-3 text-center text-xs text-slate-500">
                Cole o link de uma vaga na barra acima para começar a rastrear.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-800/80">
                {radarJobs.map((job) => {
                  const meta = JOB_STATUS_META[job.status];
                  return (
                    <li key={job.id} className="py-2 first:pt-0 last:pb-0">
                      <button
                        type="button"
                        onClick={() => onEditJob(job)}
                        className="flex w-full items-center justify-between gap-2 text-left"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-slate-100 hover:text-emerald-300">
                            {job.role_title}
                          </p>
                          <p className="truncate text-[11px] text-slate-400">
                            {job.company}
                            {job.next_step_on
                              ? ` · Próx.: ${formatDateBR(job.next_step_on).slice(0, 5)}`
                              : ""}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Unscheduled Inbox / Stale Tasks Quick Pull */}
          {(unscheduledBacklogTasks.length > 0 ||
            agenda.stale_unscheduled_tasks_count > 0) && (
            <section
              aria-label="Tarefas sem data aguardando alocação"
              className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Inbox className="h-4 w-4 text-amber-400" />
                  <h3 className="text-sm font-bold text-slate-100">
                    Sem data ({unscheduledBacklogTasks.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={onOpenNewTask}
                  className="text-xs font-semibold text-slate-400 hover:text-slate-200"
                >
                  + Tarefa
                </button>
              </div>

              <ul className="mt-3 divide-y divide-slate-800/80">
                {unscheduledBacklogTasks.map((task) => (
                  <li
                    key={task.id}
                    className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                  >
                    <button
                      type="button"
                      onClick={() => onEditTask(task)}
                      className="min-w-0 flex-1 truncate text-left text-xs font-medium text-slate-200 hover:text-amber-200"
                    >
                      {task.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onScheduleTaskToday(task)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition-colors hover:border-emerald-500/40 hover:text-emerald-300"
                    >
                      <CalendarPlus className="h-3 w-3" />
                      Puxar p/ hoje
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
