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

  const livePreview = useMemo(() => {
    const raw = captureInput.trim();
    if (!raw) {
      return null;
    }
    if (captureMode === "job_url" || isLikelyUrl(raw)) {
      return isLikelyUrl(raw)
        ? { text: "Importar URL", tone: "text-sage-300" }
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
      <div className="space-y-7">
        <div className="h-24 animate-pulse rounded-xl bg-slate-900/70" />
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="h-72 animate-pulse rounded-xl bg-slate-900/70 lg:col-span-7" />
          <div className="h-72 animate-pulse rounded-xl bg-slate-900/70 lg:col-span-5" />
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
            <span className="rounded-md border border-[#22312A] bg-[#0F1613] px-2.5 py-1">
              {agenda.events_today_count} compromissos
            </span>
            <span className="rounded-md border border-[#22312A] bg-[#0F1613] px-2.5 py-1">
              {agenda.pending_tasks_count} tarefas
            </span>
            {jobsSection.summary.interviewing > 0 && (
              <button
                type="button"
                onClick={onNavigateJobs}
                className="text-sage-300 hover:border-sage-400/50 rounded-md border border-[#273A31] bg-[#14201B] px-2.5 py-1 transition-colors"
              >
                {jobsSection.summary.interviewing} entrevista(s)
              </button>
            )}
          </div>
        </div>

        <form onSubmit={handleQuickCaptureSubmit} className="space-y-2.5">
          <div className="focus-within:border-sage-400/65 flex flex-col gap-2 rounded-xl border border-[#23322B] bg-[#0D1411] p-1.5 transition-colors sm:flex-row sm:items-center">
            <div
              role="group"
              aria-label="Tipo de captura rápida"
              className="inline-flex shrink-0 items-center gap-0.5 self-start rounded-lg bg-[#131C18] p-0.5 sm:self-auto"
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
                  className="w-full bg-transparent py-1.5 text-xs text-slate-100 placeholder:text-[#637A70] focus:outline-none sm:text-sm"
                />
              </label>

              {livePreview && (
                <span
                  className={`hidden shrink-0 rounded-md border border-[#24342C] bg-[#131D18] px-2 py-0.5 font-mono text-xs font-semibold tabular-nums md:inline-block ${livePreview.tone}`}
                >
                  {livePreview.text}
                </span>
              )}

              <button
                type="submit"
                disabled={captureSubmitting || !captureInput.trim()}
                className="bg-pine-500 hover:bg-pine-400 inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-[#F4F8F6] transition-colors disabled:opacity-40"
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
              className="inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-xs text-slate-400 transition-colors hover:border-[#24342C] hover:bg-[#16201C] hover:text-slate-200"
            >
              <Plus className="text-sage-300 h-3 w-3" />
              Compromisso
            </button>
            <button
              type="button"
              onClick={onOpenNewTask}
              className="inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-xs text-slate-400 transition-colors hover:border-[#24342C] hover:bg-[#16201C] hover:text-slate-200"
            >
              <Plus className="text-sage-300 h-3 w-3" />
              Tarefa detalhada
            </button>
            <button
              type="button"
              onClick={onOpenNewTransaction}
              className="inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-xs text-slate-400 transition-colors hover:border-[#24342C] hover:bg-[#16201C] hover:text-slate-200"
            >
              <Plus className="text-sage-300 h-3 w-3" />
              Lançamento completo
            </button>
            <button
              type="button"
              onClick={onOpenNewJob}
              className="inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-xs text-slate-400 transition-colors hover:border-[#24342C] hover:bg-[#16201C] hover:text-slate-200"
            >
              <Briefcase className="text-sage-300 h-3 w-3" />
              Vaga manual
            </button>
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

      {/* Immediate Next Commitment Spotlight */}
      {nextSpotlightEvent && (
        <div className="flex flex-col gap-3 rounded-xl border border-[#283C33] bg-[#16221D] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span className="text-sage-300 shrink-0 rounded-md border border-[#293E34] bg-[#0F1714] px-2 py-1 font-mono text-xs font-semibold tabular-nums">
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
                className="hover:text-sage-200 block w-full truncate text-left text-sm font-semibold text-slate-50 transition-colors"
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
              className="bg-pine-500 hover:bg-pine-400 inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-[#F4F8F6] transition-colors"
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
              className="inline-flex items-center gap-1 rounded-lg border border-[#2A3D34] bg-[#111A16] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-[#395246] hover:text-slate-100"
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
            <div className="flex items-center justify-between gap-3 border-b border-[#212E28] pb-2.5">
              <div className="flex items-center gap-3">
                <h2 className="text-sm font-semibold text-slate-200">
                  Roteiro de hoje
                </h2>
                {totalTodayEvents > 0 && (
                  <span className="inline-flex items-center gap-2 font-mono text-xs text-slate-400 tabular-nums">
                    <span>
                      {completedTodayEvents}/{totalTodayEvents}
                    </span>
                    <span className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-[#0D1411] sm:inline-block">
                      <span
                        className="bg-sage-400 block h-full rounded-full transition-all duration-200"
                        style={{ width: `${todayCompletionPct}%` }}
                      />
                    </span>
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onNavigateAgenda}
                className="text-sage-300 hover:text-sage-200 inline-flex items-center gap-1 text-xs font-medium transition-colors"
              >
                Abrir Agenda
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            {agenda.today_events.length === 0 &&
            dueTodayOrOverdueTasks.length === 0 &&
            dueTodayJobFollowups.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 py-7">
                <p className="text-xs text-slate-400">
                  Nenhum compromisso ou prazo pendente para hoje.
                </p>
                <button
                  type="button"
                  onClick={onOpenNewEvent}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#273830] bg-[#16201C] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1C2823]"
                >
                  <Plus className="text-sage-300 h-3.5 w-3.5" />
                  Agendar compromisso
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#1D2823]">
                {dueTodayJobFollowups.map((job) => (
                  <div
                    key={`job-${job.id}`}
                    className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-[#17221D]"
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
                      className={`group -mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-[#17221D] ${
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
                          className="text-slate-400 hover:text-sage-300 shrink-0 rounded-md p-1 transition-colors"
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
                          <span className="text-sage-300 w-12 shrink-0 font-mono text-xs font-semibold tabular-nums">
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
                            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-[#1E2B25] hover:text-slate-100"
                          >
                            <RotateCw className="h-3.5 w-3.5" />
                          </button>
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
                      className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-[#17221D]"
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
                          className="text-slate-400 hover:text-sage-300 shrink-0 rounded-md p-1 transition-colors"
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

          {agenda.upcoming_events.length > 0 && (
            <div>
              <div className="border-b border-[#212E28] pb-2.5">
                <h2 className="text-sm font-semibold text-slate-200">
                  Próximos dias
                </h2>
              </div>
              <ul className="divide-y divide-[#1D2823]">
                {agenda.upcoming_events.slice(0, 5).map((evt) => (
                  <li key={evt.id}>
                    <button
                      type="button"
                      onClick={() => onEditEvent(evt)}
                      className="-mx-2 flex w-full items-baseline justify-between gap-3 rounded-lg px-2 py-2.5 text-left text-xs transition-colors hover:bg-[#17221D]"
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
            <div className="flex items-center justify-between gap-2 border-b border-[#212E28] pb-2.5">
              <h2 className="text-sm font-semibold text-slate-200">
                Pulso de {formatMonthYearBR(finance.month_start)}
              </h2>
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
                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#0D1411]">
                  <div
                    className={`h-full rounded-full transition-all duration-200 ${
                      expenseSharePct >= 90
                        ? "bg-rose-400"
                        : expenseSharePct >= 75
                          ? "bg-amber-400"
                          : "bg-sage-400"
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
                return (
                  <div
                    key={tx.id}
                    className="flex items-baseline justify-between gap-2 py-2.5 text-xs"
                  >
                    <div className="flex min-w-0 items-baseline gap-2.5">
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

          {/* Radar de Vagas */}
          <section aria-label="Radar de vagas">
            <div className="flex items-center justify-between gap-2 border-b border-[#212E28] pb-2.5">
              <h2 className="text-sm font-semibold text-slate-200">
                Carreira & Vagas
              </h2>
              <button
                type="button"
                onClick={onNavigateJobs}
                className="text-sage-300 hover:text-sage-200 inline-flex items-center gap-1 text-xs font-medium transition-colors"
              >
                Funil ({jobsSection.summary.total})
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="divide-y divide-[#1D2823]">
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
                      className="-mx-2 flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-xs transition-colors hover:bg-[#17221D] hover:text-slate-50"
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
              <div className="flex items-center justify-between gap-2 border-b border-[#212E28] pb-2.5">
                <h2 className="text-sm font-semibold text-slate-200">
                  Fila sem data
                </h2>
                <button
                  type="button"
                  onClick={onOpenNewTask}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 transition-colors hover:text-slate-200"
                >
                  <Plus className="h-3 w-3" />
                  Nova
                </button>
              </div>

              <ul className="divide-y divide-[#1D2823]">
                {unscheduledBacklogTasks.map((task) => (
                  <li
                    key={task.id}
                    className="-mx-2 flex items-center justify-between gap-2 rounded-lg px-2 py-2 text-xs transition-colors hover:bg-[#17221D]"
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
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#273830] bg-[#18221E] px-2 py-1 text-[11px] font-medium text-[#A4BDB2] transition-colors hover:border-[#395246] hover:text-slate-100"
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
