import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Circle,
  CloudCog,
  Plus,
  Repeat,
} from "lucide-react";

import {
  formatCurrencyBRL,
  formatDateBR,
  formatEventWhenBR,
  formatMonthYearBR,
  formatRecurrenceSummary,
  getEffectiveEventTimesForDay,
} from "../lib/formatters";
import type { AgendaEvent, DashboardOverview, Task } from "../types/agenda";
import { SummaryCards } from "./SummaryCards";

interface OverviewViewProps {
  overview: DashboardOverview | null;
  loading: boolean;
  onOpenNewTransaction: () => void;
  onOpenNewEvent: () => void;
  onOpenNewTask: () => void;
  onEditEvent: (event: AgendaEvent) => void;
  onNavigateFinance: () => void;
  onNavigateAgenda: () => void;
  onToggleTaskDone: (task: Task) => void;
}

export function OverviewView({
  overview,
  loading,
  onOpenNewTransaction,
  onOpenNewEvent,
  onOpenNewTask,
  onEditEvent,
  onNavigateFinance,
  onNavigateAgenda,
  onToggleTaskDone,
}: OverviewViewProps) {
  if (loading && !overview) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/60 py-16">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-700 border-t-emerald-400" />
      </div>
    );
  }

  if (!overview) {
    return null;
  }

  const { finance, agenda, reference_date } = overview;

  return (
    <div className="space-y-6">
      <section
        aria-label="Atalhos rápidos"
        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5"
      >
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpenNewTransaction}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            <Plus className="h-4 w-4" />
            Lançamento
          </button>
          <button
            type="button"
            onClick={onOpenNewEvent}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
          >
            <Plus className="h-4 w-4" />
            Compromisso
          </button>
          <button
            type="button"
            onClick={onOpenNewTask}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
          >
            <Plus className="h-4 w-4" />
            Tarefa
          </button>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-950 px-3 py-1 text-[11px] font-medium text-slate-400">
          <CloudCog className="h-3.5 w-3.5 text-sky-400" />
          Google Agenda:{" "}
          {agenda.google_calendar.configured ? "Conectado" : "Pronto p/ conectar"}
        </span>
      </section>

      <section aria-label="Resumo da agenda" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-100">
              Agenda de hoje ({formatDateBR(reference_date)})
            </h2>
            <p className="text-xs text-slate-400">
              {agenda.events_today_count} compromisso(s) hoje •{" "}
              {agenda.pending_tasks_count} tarefa(s) pendente(s)
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateAgenda}
            className="inline-flex items-center gap-1 text-xs font-semibold text-sky-400 hover:text-sky-300"
          >
            Abrir agenda
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {agenda.overdue_tasks_count > 0 && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              Você tem {agenda.overdue_tasks_count} tarefa(s) com prazo vencido.
            </span>
          </div>
        )}

        {agenda.stale_unscheduled_tasks_count > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>
                {agenda.stale_unscheduled_tasks_count} atividade(s) sem data há
                mais de 7 dias aguardando um horário.
              </span>
            </div>
            <button
              type="button"
              onClick={onNavigateAgenda}
              className="rounded-lg bg-rose-500/20 px-2.5 py-1 text-[11px] font-bold text-rose-200 hover:bg-rose-500/30"
            >
              Ver e alocar
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <CalendarClock className="h-4 w-4 text-sky-400" />
                Compromissos de hoje e próximos dias
              </h3>
            </div>

            {agenda.today_events.length === 0 &&
            agenda.upcoming_events.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                Nenhum compromisso para hoje nem nos próximos 7 dias.
              </p>
            ) : (
              <div className="space-y-3">
                {agenda.today_events.length > 0 && (
                  <ul className="space-y-2">
                    {agenda.today_events.map((evt) => {
                      const effectiveTimes = getEffectiveEventTimesForDay(
                        evt,
                        reference_date,
                      );
                      return (
                        <li
                          key={evt.id}
                          onClick={() => onEditEvent(evt)}
                          className="cursor-pointer rounded-xl border border-sky-500/20 bg-sky-500/10 px-3 py-2.5 transition hover:border-sky-400/50"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-semibold text-slate-100">
                              {evt.title}
                            </span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {effectiveTimes.isException && (
                                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                                  Horário ajustado
                                </span>
                              )}
                              {evt.is_routine && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300">
                                  <Repeat className="h-2.5 w-2.5" />
                                  {formatRecurrenceSummary(
                                    evt.recurrence_pattern,
                                    evt.recurrence_weekdays,
                                  )}
                                </span>
                              )}
                              <span className="text-[11px] font-semibold text-sky-300">
                                Hoje
                              </span>
                            </div>
                          </div>
                          <p className="mt-0.5 text-xs text-sky-200/80">
                            {evt.all_day
                              ? "Dia inteiro"
                              : `${effectiveTimes.startTime}–${effectiveTimes.endTime}`}
                            {evt.location ? ` • ${evt.location}` : ""}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {agenda.upcoming_events.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Próximos 7 dias
                    </p>
                    <ul className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60">
                      {agenda.upcoming_events.map((evt) => (
                        <li
                          key={evt.id}
                          onClick={() => onEditEvent(evt)}
                          className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-900"
                        >
                          <span className="truncate font-medium text-slate-200">
                            {evt.title}
                          </span>
                          <span className="shrink-0 text-slate-400">
                            {formatEventWhenBR(
                              evt.starts_at,
                              evt.ends_at,
                              evt.all_day,
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-100">
              <CheckCircle2 className="h-4 w-4 text-amber-400" />
              Tarefas pendentes
            </h3>

            {agenda.pending_tasks.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                Tudo em dia! Nenhuma tarefa pendente.
              </p>
            ) : (
              <ul className="divide-y divide-slate-800">
                {agenda.pending_tasks.map((task) => {
                  const overdue = Boolean(
                    task.due_on && task.due_on < reference_date,
                  );
                  return (
                    <li
                      key={task.id}
                      className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                    >
                      <button
                        type="button"
                        onClick={() => onToggleTaskDone(task)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <Circle className="h-4 w-4 shrink-0 text-amber-400" />
                        <span className="truncate text-sm text-slate-100">
                          {task.title}
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {overdue && (
                          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                            Atrasada
                          </span>
                        )}
                        {task.due_on && (
                          <span className="text-xs text-slate-400">
                            {formatDateBR(task.due_on)}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section aria-label="Resumo financeiro do mês" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-100">
              Financeiro — {formatMonthYearBR(finance.month_start)}
            </h2>
            <p className="text-xs text-slate-400">
              Período de {formatDateBR(finance.month_start)} a{" "}
              {formatDateBR(finance.month_end)}
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateFinance}
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
          >
            Abrir financeiro
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <SummaryCards summary={finance.month_summary} />

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <h3 className="mb-3 text-sm font-semibold text-slate-100">
            Últimos lançamentos do mês
          </h3>
          {finance.recent_transactions.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-400">
              Nenhum lançamento registrado neste mês ainda.
            </p>
          ) : (
            <ul className="divide-y divide-slate-800">
              {finance.recent_transactions.map((tx) => {
                const isIncome = tx.kind === "income";
                const Icon = isIncome ? ArrowUpRight : ArrowDownLeft;
                return (
                  <li
                    key={tx.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                          isIncome
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-rose-500/15 text-rose-400"
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-100">
                          {tx.description}
                        </p>
                        <p className="truncate text-xs text-slate-400">
                          {formatDateBR(tx.occurred_on)}
                          {tx.category_name ? ` • ${tx.category_name}` : ""}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 text-sm font-bold ${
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
        </div>
      </section>
    </div>
  );
}
