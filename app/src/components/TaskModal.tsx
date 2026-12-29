import { useEffect, useState, type FormEvent } from "react";
import { CalendarClock, CheckSquare, Plus, Repeat, Trash2, X } from "lucide-react";

import {
  getAllowedExceptionWeekdays,
  getWeekdayKeyFromIsoDate,
  todayIsoDate,
  WEEKDAY_KEYS,
  WEEKDAY_SHORT_LABELS,
} from "../lib/formatters";
import { ItemNotificationsField } from "./ItemNotificationsField";
import type {
  CustomNotificationRule,
  NotificationMode,
  RecurrencePattern,
  Task,
  TaskCreate,
  TaskPriority,
  TaskRecurrenceException,
  TaskStatus,
  TaskUpdate,
  WeekdayKey,
} from "../types/agenda";

interface TaskModalProps {
  open: boolean;
  task?: Task | null;
  defaultDate?: string | null;
  initialDraft?: {
    title?: string;
    notes?: string;
    dueOn?: string;
  } | null;
  onClose: () => void;
  onCreate: (payload: TaskCreate) => Promise<void>;
  onUpdate: (id: string, payload: TaskUpdate) => Promise<void>;
  onDelete?: (task: Task) => Promise<void>;
  onSwitchToEvent?: (draft: {
    title: string;
    description: string;
    date: string;
  }) => void;
  onConvertToEvent?: (task: Task) => void;
}

const RECURRENCE_OPTIONS: Array<{ value: RecurrencePattern; label: string }> = [
  { value: "none", label: "Não se repete" },
  { value: "daily", label: "Todos os dias" },
  { value: "weekdays", label: "Segunda a Sexta" },
  { value: "weekly", label: "Semanalmente" },
  { value: "custom_weekly", label: "Dias específicos da semana" },
  { value: "monthly", label: "Mensalmente" },
];

export function TaskModal({
  open,
  task,
  defaultDate,
  initialDraft,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
  onSwitchToEvent,
  onConvertToEvent,
}: TaskModalProps) {
  const isEditing = Boolean(task);

  const [title, setTitle] = useState("");
  const [dueOn, setDueOn] = useState<string>(todayIsoDate());
  const [dueTime, setDueTime] = useState<string>("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [status, setStatus] = useState<TaskStatus>("pending");
  const [notes, setNotes] = useState("");
  const [isRoutine, setIsRoutine] = useState(false);
  const [recurrencePattern, setRecurrencePattern] =
    useState<RecurrencePattern>("none");
  const [recurrenceWeekdays, setRecurrenceWeekdays] = useState<WeekdayKey[]>(
    [],
  );
  const [recurrenceExceptions, setRecurrenceExceptions] = useState<
    Partial<Record<WeekdayKey, TaskRecurrenceException>>
  >({});
  const [notificationMode, setNotificationMode] =
    useState<NotificationMode>("default");
  const [customNotifications, setCustomNotifications] = useState<
    CustomNotificationRule[]
  >([]);
  const [syncWithGoogle, setSyncWithGoogle] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setError(null);
    if (task) {
      setTitle(task.title);
      setDueOn(task.due_on || "");
      setDueTime(task.due_time ? task.due_time.slice(0, 5) : "");
      setPriority(task.priority);
      setStatus(task.status);
      setNotes(task.notes || "");
      setIsRoutine(task.is_routine);
      setRecurrencePattern(task.recurrence_pattern);
      setRecurrenceWeekdays(task.recurrence_weekdays || []);
      setRecurrenceExceptions(task.recurrence_exceptions || {});
      setNotificationMode(task.notification_mode || "default");
      setCustomNotifications(task.custom_notifications || []);
      setSyncWithGoogle(task.sync_status !== "local_only");
    } else {
      setTitle(initialDraft?.title || "");
      setDueOn(
        initialDraft?.dueOn !== undefined
          ? initialDraft.dueOn
          : defaultDate !== undefined && defaultDate !== null
            ? defaultDate
            : todayIsoDate(),
      );
      setDueTime("");
      setPriority("medium");
      setStatus("pending");
      setNotes(initialDraft?.notes || "");
      setIsRoutine(false);
      setRecurrencePattern("none");
      setRecurrenceWeekdays([]);
      setRecurrenceExceptions({});
      setNotificationMode("default");
      setCustomNotifications([]);
      setSyncWithGoogle(false);
    }
  }, [defaultDate, initialDraft, open, task]);

  if (!open) {
    return null;
  }

  const allowedExceptionDays = getAllowedExceptionWeekdays(
    recurrencePattern,
    recurrenceWeekdays,
  );
  const configuredExceptionDays = WEEKDAY_KEYS.filter(
    (day) => Boolean(recurrenceExceptions[day]),
  );
  const remainingExceptionDays = allowedExceptionDays.filter(
    (day) => !recurrenceExceptions[day],
  );

  const pruneExceptionsFor = (
    nextPattern: RecurrencePattern,
    nextDays: WeekdayKey[],
  ) => {
    const allowed = new Set(getAllowedExceptionWeekdays(nextPattern, nextDays));
    setRecurrenceExceptions((prev) => {
      const next: Partial<Record<WeekdayKey, TaskRecurrenceException>> = {};
      for (const key of WEEKDAY_KEYS) {
        if (allowed.has(key) && prev[key]) {
          next[key] = prev[key];
        }
      }
      return next;
    });
  };

  const handleRecurrenceChange = (pattern: RecurrencePattern) => {
    setRecurrencePattern(pattern);
    if (pattern !== "none") {
      setIsRoutine(true);
    }
    let nextDays = recurrenceWeekdays;
    if (pattern === "custom_weekly" && recurrenceWeekdays.length === 0) {
      nextDays = [getWeekdayKeyFromIsoDate(dueOn || todayIsoDate())];
      setRecurrenceWeekdays(nextDays);
    } else if (pattern !== "custom_weekly") {
      nextDays = [];
      setRecurrenceWeekdays([]);
    }
    pruneExceptionsFor(pattern, nextDays);
  };

  const handleRoutineToggle = (checked: boolean) => {
    setIsRoutine(checked);
    if (!checked) {
      setRecurrencePattern("none");
      setRecurrenceWeekdays([]);
      setRecurrenceExceptions({});
    }
  };

  const handleToggleWeekday = (day: WeekdayKey) => {
    const nextDays = recurrenceWeekdays.includes(day)
      ? recurrenceWeekdays.filter((d) => d !== day)
      : WEEKDAY_KEYS.filter(
          (d) => d === day || recurrenceWeekdays.includes(d),
        );
    setRecurrenceWeekdays(nextDays);
    pruneExceptionsFor(recurrencePattern, nextDays);
  };

  const handleAddException = () => {
    const nextDay = remainingExceptionDays[0];
    if (!nextDay) {
      return;
    }
    setRecurrenceExceptions((prev) => ({
      ...prev,
      [nextDay]: { due_time: dueTime || "09:00" },
    }));
  };

  const handleExceptionDayChange = (oldDay: WeekdayKey, newDay: WeekdayKey) => {
    if (oldDay === newDay) {
      return;
    }
    setRecurrenceExceptions((prev) => {
      const entry = prev[oldDay];
      if (!entry) {
        return prev;
      }
      const next = { ...prev };
      delete next[oldDay];
      next[newDay] = entry;
      return next;
    });
  };

  const handleExceptionTimeChange = (day: WeekdayKey, nextTime: string) => {
    setRecurrenceExceptions((prev) => ({
      ...prev,
      [day]: { due_time: nextTime },
    }));
  };

  const handleRemoveException = (day: WeekdayKey) => {
    setRecurrenceExceptions((prev) => {
      const next = { ...prev };
      delete next[day];
      return next;
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedTitle = title.trim();
    if (!cleanedTitle) {
      setError("Informe o título da tarefa.");
      return;
    }

    const effectivePattern: RecurrencePattern = isRoutine
      ? recurrencePattern
      : "none";
    const effectiveWeekdays: WeekdayKey[] =
      effectivePattern === "custom_weekly" ? recurrenceWeekdays : [];
    if (
      effectivePattern === "custom_weekly" &&
      effectiveWeekdays.length === 0
    ) {
      setError("Selecione ao menos um dia da semana para a rotina.");
      return;
    }

    const effectiveExceptions: Partial<
      Record<WeekdayKey, TaskRecurrenceException>
    > = {};
    if (effectivePattern !== "none") {
      for (const day of configuredExceptionDays) {
        const exc = recurrenceExceptions[day];
        if (!exc || !exc.due_time) {
          continue;
        }
        effectiveExceptions[day] = exc;
      }
    }

    setSubmitting(true);
    setError(null);
    try {
      if (task) {
        await onUpdate(task.id, {
          title: cleanedTitle,
          due_on: dueOn || null,
          due_time: dueTime ? `${dueTime}:00` : null,
          priority,
          status,
          notes: notes.trim() || null,
          is_routine: isRoutine,
          recurrence_pattern: effectivePattern,
          recurrence_weekdays: effectiveWeekdays,
          recurrence_exceptions: effectiveExceptions,
          notification_mode: notificationMode,
          custom_notifications:
            notificationMode === "custom" ? customNotifications : [],
        });
      } else {
        await onCreate({
          title: cleanedTitle,
          due_on: dueOn || null,
          due_time: dueTime ? `${dueTime}:00` : null,
          priority,
          notes: notes.trim() || null,
          is_routine: isRoutine,
          recurrence_pattern: effectivePattern,
          recurrence_weekdays: effectiveWeekdays,
          recurrence_exceptions: effectiveExceptions,
          notification_mode: notificationMode,
          custom_notifications:
            notificationMode === "custom" ? customNotifications : [],
          sync_with_google: syncWithGoogle,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar tarefa.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteClick = async () => {
    if (!task || !onDelete) {
      return;
    }
    setSubmitting(true);
    try {
      await onDelete(task);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao remover tarefa.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-800 bg-slate-900 p-5 shadow-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckSquare className="h-5 w-5 text-amber-400" />
            <h2
              id="task-modal-title"
              className="text-lg font-bold text-slate-100"
            >
              {isEditing
                ? "Editar tarefa"
                : onSwitchToEvent
                  ? "Nova atividade"
                  : "Nova tarefa"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fechar modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {!isEditing && onSwitchToEvent && (
            <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
              <div
                role="tablist"
                aria-label="Tipo de atividade"
                className="grid grid-cols-2 gap-1.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected="false"
                  disabled={submitting}
                  onClick={() =>
                    onSwitchToEvent({
                      title,
                      description: notes,
                      date: dueOn || todayIsoDate(),
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-2 text-xs font-semibold text-slate-300 transition hover:border-slate-700 hover:text-slate-100"
                >
                  <CalendarClock className="h-3.5 w-3.5 text-sky-400" />
                  Compromisso
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected="true"
                  className="bg-brand text-brand-fg inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-bold transition"
                >
                  <CheckSquare className="h-3.5 w-3.5" />
                  Tarefa
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">
                <strong className="text-slate-200">Lista / Entregável:</strong>{" "}
                ação pontual com prioridade e prazo opcional (ou fila Sem Data),
                sem bloquear horário fixo na grade.
              </p>
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">
              Título
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Enviar proposta, Revisar despesas"
              disabled={submitting}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-400">
                Data (opcional)
              </label>
              <input
                type="date"
                value={dueOn}
                onChange={(e) => setDueOn(e.target.value)}
                disabled={submitting}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">
                Hora (opcional)
              </label>
              <input
                type="time"
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
                disabled={submitting}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">
              Nível de importância
            </label>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  { value: "low", label: "Baixa", activeCls: "bg-slate-700/70 text-slate-100 ring-1 ring-slate-500/50" },
                  { value: "medium", label: "Média", activeCls: "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40" },
                  { value: "high", label: "Alta", activeCls: "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40" },
                  { value: "urgent", label: "Urgente", activeCls: "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/50" },
                ] as const
              ).map((item) => (
                <button
                  key={item.value}
                  type="button"
                  disabled={submitting}
                  onClick={() => setPriority(item.value)}
                  className={`rounded-xl py-2 text-xs font-semibold transition ${
                    priority === item.value
                      ? item.activeCls
                      : "border border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-slate-200">
              <span className="flex items-center gap-2">
                <Repeat className="h-4 w-4 text-violet-400" />
                Cadastrar como rotina
              </span>
              <input
                type="checkbox"
                checked={isRoutine}
                onChange={(e) => handleRoutineToggle(e.target.checked)}
                disabled={submitting}
                className="h-4 w-4 rounded border-slate-600 bg-slate-950 accent-violet-500"
              />
            </label>

            {isRoutine && (
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Frequência da rotina
                  </label>
                  <select
                    value={recurrencePattern}
                    onChange={(e) =>
                      handleRecurrenceChange(
                        e.target.value as RecurrencePattern,
                      )
                    }
                    disabled={submitting}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                  >
                    {RECURRENCE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {recurrencePattern === "custom_weekly" && (
                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-slate-400">
                      Dias da semana
                    </label>
                    <div className="grid grid-cols-7 gap-1">
                      {WEEKDAY_KEYS.map((day) => {
                        const active = recurrenceWeekdays.includes(day);
                        return (
                          <button
                            key={day}
                            type="button"
                            disabled={submitting}
                            onClick={() => handleToggleWeekday(day)}
                            className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                              active
                                ? "bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/60"
                                : "border border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {WEEKDAY_SHORT_LABELS[day]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {allowedExceptionDays.length > 0 && (
                  <div className="space-y-2 border-t border-slate-800/80 pt-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-semibold text-slate-300">
                          Exceções de horário
                        </p>
                        <p className="text-[10px] text-slate-500">
                          Defina um horário diferente para dias específicos da
                          rotina.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddException}
                        disabled={
                          submitting || remainingExceptionDays.length === 0
                        }
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
                      >
                        <Plus className="h-3 w-3" />
                        Exceção
                      </button>
                    </div>

                    {configuredExceptionDays.length > 0 && (
                      <div className="space-y-1.5">
                        {configuredExceptionDays.map((day) => {
                          const exc = recurrenceExceptions[day]!;
                          const dayChoices = allowedExceptionDays.filter(
                            (d) => d === day || !recurrenceExceptions[d],
                          );
                          return (
                            <div
                              key={day}
                              className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/90 p-1.5"
                            >
                              <select
                                value={day}
                                onChange={(e) =>
                                  handleExceptionDayChange(
                                    day,
                                    e.target.value as WeekdayKey,
                                  )
                                }
                                disabled={submitting}
                                className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-1.5 py-1 text-xs font-medium text-slate-100 focus:border-amber-500 focus:outline-none"
                              >
                                {dayChoices.map((choice) => (
                                  <option key={choice} value={choice}>
                                    {WEEKDAY_SHORT_LABELS[choice]}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="time"
                                value={exc.due_time}
                                onChange={(e) =>
                                  handleExceptionTimeChange(day, e.target.value)
                                }
                                disabled={submitting}
                                aria-label={`Horário exceção ${WEEKDAY_SHORT_LABELS[day]}`}
                                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleRemoveException(day)}
                                disabled={submitting}
                                aria-label={`Remover exceção de ${WEEKDAY_SHORT_LABELS[day]}`}
                                className="rounded-lg p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {isEditing && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                disabled={submitting}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
              >
                <option value="pending">Pendente</option>
                <option value="done">Concluída</option>
                <option value="not_done">Não cumprida</option>
              </select>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">
              Notas (opcional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={submitting}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
            />
          </div>

          {!isEditing && (
            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={syncWithGoogle}
                onChange={(e) => setSyncWithGoogle(e.target.checked)}
                disabled={submitting}
                className="h-4 w-4 rounded border-slate-600 bg-slate-950 accent-amber-500"
              />
              <span>
                Marcar para sincronizar com Google Calendar (próxima etapa)
              </span>
            </label>
          )}

          {dueOn && (
            <ItemNotificationsField
              mode={notificationMode}
              rules={customNotifications}
              disabled={submitting}
              defaultSummary={
                priority === "urgent" || priority === "high"
                  ? "Escada 30d · 14d · 7d · 3d · 1d · No dia (08:05 e 14:30 se pendente)"
                  : "Apenas no resumo matinal (sem alerta individual)"
              }
              suggestedRules={[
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
          )}

          {isEditing && task && !task.parent_task_id && onConvertToEvent && (
            <button
              type="button"
              onClick={() => onConvertToEvent(task)}
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/20 disabled:opacity-50"
            >
              <CalendarClock className="h-4 w-4 text-sky-400" />
              Alocar horário na agenda (converter em compromisso)
            </button>
          )}

          {error && (
            <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-2">
            {isEditing && onDelete ? (
              <button
                type="button"
                onClick={handleDeleteClick}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                Excluir
              </button>
            ) : (
              <span />
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-300 hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="bg-brand hover:bg-brand-hover text-brand-fg rounded-xl px-5 py-2.5 text-sm font-bold transition-colors disabled:opacity-50"
              >
                {submitting
                  ? "Salvando..."
                  : isEditing
                    ? "Salvar alterações"
                    : "Salvar"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
