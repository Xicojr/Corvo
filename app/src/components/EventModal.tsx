import { useEffect, useState, type FormEvent } from "react";
import { CalendarClock, CheckSquare, Plus, Repeat, Trash2, X } from "lucide-react";

import {
  addMinutesHHMM,
  diffMinutesHHMM,
  formatDateBR,
  formatTimeBR,
  getAllowedExceptionWeekdays,
  getEffectiveEventTimesForDay,
  getWeekdayKeyFromIsoDate,
  localIsoDateFromDateTime,
  todayIsoDate,
  WEEKDAY_KEYS,
  WEEKDAY_SHORT_LABELS,
} from "../lib/formatters";
import { ItemNotificationsField } from "./ItemNotificationsField";
import type {
  AgendaEvent,
  AgendaEventCreate,
  AgendaEventUpdate,
  CustomNotificationRule,
  EventOccurrenceUpsert,
  EventRecurrenceException,
  EventStatus,
  NotificationMode,
  RecurrencePattern,
  WeekdayKey,
} from "../types/agenda";

interface EventModalProps {
  open: boolean;
  event?: AgendaEvent | null;
  masterEvent?: AgendaEvent | null;
  occurrenceDate?: string | null;
  defaultDate?: string | null;
  initialDraft?: {
    title?: string;
    description?: string;
    date?: string;
  } | null;
  convertingFromTaskTitle?: string | null;
  onClose: () => void;
  onCreate: (payload: AgendaEventCreate) => Promise<void>;
  onUpdate: (id: string, payload: AgendaEventUpdate) => Promise<void>;
  onSaveOccurrence?: (
    masterId: string,
    occurrenceDate: string,
    payload: EventOccurrenceUpsert,
  ) => Promise<void>;
  onDelete?: (event: AgendaEvent) => Promise<void>;
  onSwitchToTask?: (draft: {
    title: string;
    notes: string;
    dueOn: string;
  }) => void;
}

const RECURRENCE_OPTIONS: Array<{ value: RecurrencePattern; label: string }> = [
  { value: "none", label: "Não se repete" },
  { value: "daily", label: "Todos os dias" },
  { value: "weekdays", label: "Segunda a Sexta" },
  { value: "weekly", label: "Semanalmente" },
  { value: "custom_weekly", label: "Dias específicos da semana" },
  { value: "monthly", label: "Mensalmente" },
];

function nextWholeHourRange(): { startTime: string; endTime: string } {
  const now = new Date();
  const startH = (now.getHours() + 1) % 24;
  const endH = (startH + 1) % 24;
  return {
    startTime: `${String(startH).padStart(2, "0")}:00`,
    endTime: `${String(endH).padStart(2, "0")}:00`,
  };
}

export function EventModal({
  open,
  event,
  masterEvent,
  occurrenceDate,
  defaultDate,
  initialDraft,
  convertingFromTaskTitle,
  onClose,
  onCreate,
  onUpdate,
  onSaveOccurrence,
  onDelete,
  onSwitchToTask,
}: EventModalProps) {
  const isEditing = Boolean(event);
  const resolvedMaster = event?.parent_event_id
    ? (masterEvent ?? null)
    : event && event.recurrence_pattern !== "none"
      ? event
      : null;
  const resolvedOccDate =
    event?.original_occurrence_date || occurrenceDate || null;
  const supportsScopeSwitch = Boolean(
    isEditing && resolvedMaster && resolvedOccDate && onSaveOccurrence,
  );

  const [editScope, setEditScope] = useState<"occurrence" | "series">(
    "occurrence",
  );
  const [title, setTitle] = useState("");
  const [allDay, setAllDay] = useState(false);
  const [eventDate, setEventDate] = useState(todayIsoDate());
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:00");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [isRoutine, setIsRoutine] = useState(false);
  const [recurrencePattern, setRecurrencePattern] =
    useState<RecurrencePattern>("none");
  const [recurrenceWeekdays, setRecurrenceWeekdays] = useState<WeekdayKey[]>(
    [],
  );
  const [recurrenceExceptions, setRecurrenceExceptions] = useState<
    Partial<Record<WeekdayKey, EventRecurrenceException>>
  >({});
  const [status, setStatus] = useState<EventStatus>("scheduled");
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
    if (event) {
      const nextScope: "occurrence" | "series" = supportsScopeSwitch
        ? "occurrence"
        : "series";
      setEditScope(nextScope);
      const source =
        nextScope === "series" && resolvedMaster ? resolvedMaster : event;
      const targetDate =
        nextScope === "occurrence" && resolvedOccDate
          ? event.parent_event_id
            ? localIsoDateFromDateTime(event.starts_at)
            : resolvedOccDate
          : localIsoDateFromDateTime(source.starts_at);
      const effectiveTimes =
        nextScope === "occurrence" && resolvedOccDate && !event.parent_event_id
          ? getEffectiveEventTimesForDay(event, resolvedOccDate)
          : {
              startTime: formatTimeBR(source.starts_at),
              endTime: formatTimeBR(source.ends_at),
            };
      setTitle(source.title);
      setAllDay(source.all_day);
      setEventDate(targetDate);
      setStartTime(effectiveTimes.startTime);
      setEndTime(effectiveTimes.endTime);
      setLocation(source.location || "");
      setDescription(source.description || "");
      setIsRoutine(source.is_routine);
      setRecurrencePattern(source.recurrence_pattern);
      setRecurrenceWeekdays(source.recurrence_weekdays || []);
      setRecurrenceExceptions(source.recurrence_exceptions || {});
      setStatus(source.status);
      setNotificationMode(source.notification_mode || "default");
      setCustomNotifications(source.custom_notifications || []);
      setSyncWithGoogle(source.sync_status !== "local_only");
    } else {
      setEditScope("series");
      const range = nextWholeHourRange();
      setTitle(initialDraft?.title || "");
      setAllDay(false);
      setEventDate(initialDraft?.date || defaultDate || todayIsoDate());
      setStartTime(range.startTime);
      setEndTime(range.endTime);
      setLocation("");
      setDescription(initialDraft?.description || "");
      setIsRoutine(false);
      setRecurrencePattern("none");
      setRecurrenceWeekdays([]);
      setRecurrenceExceptions({});
      setStatus("scheduled");
      setNotificationMode("default");
      setCustomNotifications([]);
      setSyncWithGoogle(false);
    }
  }, [
    defaultDate,
    event,
    initialDraft,
    open,
    resolvedMaster,
    resolvedOccDate,
    supportsScopeSwitch,
  ]);

  const handleScopeChange = (nextScope: "occurrence" | "series") => {
    setEditScope(nextScope);
    if (!event) {
      return;
    }
    const source =
      nextScope === "series" && resolvedMaster ? resolvedMaster : event;
    const targetDate =
      nextScope === "occurrence" && resolvedOccDate
        ? event.parent_event_id
          ? localIsoDateFromDateTime(event.starts_at)
          : resolvedOccDate
        : localIsoDateFromDateTime(source.starts_at);
    const effectiveTimes =
      nextScope === "occurrence" && resolvedOccDate && !event.parent_event_id
        ? getEffectiveEventTimesForDay(event, resolvedOccDate)
        : {
            startTime: formatTimeBR(source.starts_at),
            endTime: formatTimeBR(source.ends_at),
          };
    setTitle(source.title);
    setAllDay(source.all_day);
    setEventDate(targetDate);
    setStartTime(effectiveTimes.startTime);
    setEndTime(effectiveTimes.endTime);
    setLocation(source.location || "");
    setDescription(source.description || "");
    setIsRoutine(source.is_routine);
    setRecurrencePattern(source.recurrence_pattern);
    setRecurrenceWeekdays(source.recurrence_weekdays || []);
    setRecurrenceExceptions(source.recurrence_exceptions || {});
    setStatus(source.status);
  };

  const handleSkipOccurrence = async () => {
    if (!resolvedMaster || !resolvedOccDate || !onSaveOccurrence) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSaveOccurrence(resolvedMaster.id, resolvedOccDate, {
        is_skipped: true,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao pular ocorrência.",
      );
    } finally {
      setSubmitting(false);
    }
  };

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
      const next: Partial<Record<WeekdayKey, EventRecurrenceException>> = {};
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
      nextDays = [getWeekdayKeyFromIsoDate(eventDate || todayIsoDate())];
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
      [nextDay]: { start_time: startTime, end_time: endTime },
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

  const handleExceptionStartChange = (day: WeekdayKey, nextStart: string) => {
    const duration = diffMinutesHHMM(startTime, endTime);
    setRecurrenceExceptions((prev) => {
      const current = prev[day] || { start_time: startTime, end_time: endTime };
      return {
        ...prev,
        [day]: {
          ...current,
          start_time: nextStart,
          end_time: addMinutesHHMM(nextStart, duration),
        },
      };
    });
  };

  const handleExceptionEndChange = (day: WeekdayKey, nextEnd: string) => {
    setRecurrenceExceptions((prev) => {
      const current = prev[day] || { start_time: startTime, end_time: endTime };
      return {
        ...prev,
        [day]: {
          ...current,
          end_time: nextEnd,
        },
      };
    });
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
      setError("Informe o título do compromisso.");
      return;
    }
    if (!eventDate) {
      setError("Informe a data do compromisso.");
      return;
    }

    const startsAt = allDay
      ? new Date(`${eventDate}T00:00:00`).toISOString()
      : new Date(`${eventDate}T${startTime}:00`).toISOString();
    const endsAt = allDay
      ? new Date(`${eventDate}T23:59:00`).toISOString()
      : new Date(`${eventDate}T${endTime}:00`).toISOString();

    if (new Date(endsAt) < new Date(startsAt)) {
      setError("O horário de término não pode ser anterior ao início.");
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
      Record<WeekdayKey, EventRecurrenceException>
    > = {};
    if (!allDay && effectivePattern !== "none") {
      for (const day of configuredExceptionDays) {
        const exc = recurrenceExceptions[day];
        if (!exc) {
          continue;
        }
        if (exc.end_time < exc.start_time) {
          setError(
            `Na exceção de ${WEEKDAY_SHORT_LABELS[day]}, o término não pode ser anterior ao início.`,
          );
          return;
        }
        effectiveExceptions[day] = exc;
      }
    }

    setSubmitting(true);
    setError(null);
    try {
      if (
        supportsScopeSwitch &&
        editScope === "occurrence" &&
        resolvedMaster &&
        resolvedOccDate &&
        onSaveOccurrence
      ) {
        await onSaveOccurrence(resolvedMaster.id, resolvedOccDate, {
          title: cleanedTitle,
          starts_at: startsAt,
          ends_at: endsAt,
          all_day: allDay,
          location: location.trim() || null,
          description: description.trim() || null,
          status,
          is_skipped: false,
        });
      } else if (event) {
        const targetId =
          editScope === "series" && resolvedMaster
            ? resolvedMaster.id
            : event.id;
        await onUpdate(targetId, {
          title: cleanedTitle,
          starts_at: startsAt,
          ends_at: endsAt,
          all_day: allDay,
          location: location.trim() || null,
          description: description.trim() || null,
          status,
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
          starts_at: startsAt,
          ends_at: endsAt,
          all_day: allDay,
          location: location.trim() || null,
          description: description.trim() || null,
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
      setError(
        err instanceof Error ? err.message : "Erro ao salvar compromisso.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteClick = async () => {
    if (!event || !onDelete) {
      return;
    }
    setSubmitting(true);
    try {
      await onDelete(event);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao remover compromisso.",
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
      aria-labelledby="event-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-800 bg-slate-900 p-5 shadow-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-sky-400" />
            <h2
              id="event-modal-title"
              className="text-lg font-bold text-slate-100"
            >
              {isEditing
                ? "Editar compromisso"
                : convertingFromTaskTitle
                  ? "Alocar horário na agenda"
                  : onSwitchToTask
                    ? "Nova atividade"
                    : "Novo compromisso"}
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
          {!isEditing && !convertingFromTaskTitle && onSwitchToTask && (
            <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
              <div
                role="tablist"
                aria-label="Tipo de atividade"
                className="grid grid-cols-2 gap-1.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected="true"
                  className="bg-brand text-brand-fg inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-bold transition"
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  Compromisso
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected="false"
                  disabled={submitting}
                  onClick={() =>
                    onSwitchToTask({
                      title,
                      notes: description,
                      dueOn: eventDate,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-2 text-xs font-semibold text-slate-300 transition hover:border-slate-700 hover:text-slate-100"
                >
                  <CheckSquare className="h-3.5 w-3.5 text-amber-400" />
                  Tarefa
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">
                <strong className="text-slate-200">Horário marcado:</strong>{" "}
                bloqueia um intervalo real na grade (início → fim) e ocupa
                disponibilidade no Reagendamento Inteligente.
              </p>
            </div>
          )}

          {convertingFromTaskTitle && (
            <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
              Alocando horário para a tarefa{" "}
              <strong className="text-sky-100">
                “{convertingFromTaskTitle}”
              </strong>
              . Ao salvar, ela será convertida neste compromisso.
            </div>
          )}
          {supportsScopeSwitch && resolvedOccDate && (
            <div className="space-y-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5">
              <p className="text-[11px] font-semibold text-violet-200">
                O que você deseja editar?
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleScopeChange("occurrence")}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    editScope === "occurrence"
                      ? "bg-brand text-brand-fg"
                      : "border border-slate-700 bg-slate-950/70 text-slate-300 hover:text-slate-50"
                  }`}
                >
                  Apenas este dia ({formatDateBR(resolvedOccDate).slice(0, 5)})
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleScopeChange("series")}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    editScope === "series"
                      ? "bg-brand text-brand-fg"
                      : "border border-slate-700 bg-slate-950/70 text-slate-300 hover:text-slate-50"
                  }`}
                >
                  Toda a rotina
                </button>
              </div>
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
              placeholder="Ex.: Reunião com cliente, Academia"
              disabled={submitting}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className={allDay ? "sm:col-span-3" : "sm:col-span-1"}>
              <label className="mb-1 block text-xs font-medium text-slate-400">
                Data
              </label>
              <input
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                disabled={submitting}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            {!allDay && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">
                    Início
                  </label>
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    disabled={submitting}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">
                    Término
                  </label>
                  <input
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    disabled={submitting}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </>
            )}
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-slate-300">
            <input
              type="checkbox"
              checked={allDay}
              onChange={(e) => setAllDay(e.target.checked)}
              disabled={submitting}
              className="h-4 w-4 rounded border-slate-600 bg-slate-950 accent-sky-500"
            />
            Compromisso de dia inteiro
          </label>

          {!(supportsScopeSwitch && editScope === "occurrence") && (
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
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 focus:border-violet-500 focus:outline-none"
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

                {!allDay && allowedExceptionDays.length > 0 && (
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
                                className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-1.5 py-1 text-xs font-medium text-slate-100 focus:border-violet-500 focus:outline-none"
                              >
                                {dayChoices.map((choice) => (
                                  <option key={choice} value={choice}>
                                    {WEEKDAY_SHORT_LABELS[choice]}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="time"
                                value={exc.start_time}
                                onChange={(e) =>
                                  handleExceptionStartChange(
                                    day,
                                    e.target.value,
                                  )
                                }
                                disabled={submitting}
                                aria-label={`Início exceção ${WEEKDAY_SHORT_LABELS[day]}`}
                                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-violet-500 focus:outline-none"
                              />
                              <span className="text-[11px] text-slate-500">
                                –
                              </span>
                              <input
                                type="time"
                                value={exc.end_time}
                                onChange={(e) =>
                                  handleExceptionEndChange(day, e.target.value)
                                }
                                disabled={submitting}
                                aria-label={`Término exceção ${WEEKDAY_SHORT_LABELS[day]}`}
                                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:border-violet-500 focus:outline-none"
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
          )}

          {isEditing && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as EventStatus)}
                disabled={submitting}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                <option value="scheduled">Agendado</option>
                <option value="completed">Concluído</option>
                <option value="not_done">Não cumprido</option>
                <option value="cancelled">Cancelado</option>
              </select>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">
              Local ou link (opcional)
            </label>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Ex.: Google Meet, Escritório"
              disabled={submitting}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">
              {supportsScopeSwitch && editScope === "occurrence"
                ? "Notas / observações deste dia"
                : "Observações (opcional)"}
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                supportsScopeSwitch && editScope === "occurrence"
                  ? "Ex.: O que estudei hoje, resumo do treino, anotações específicas deste dia..."
                  : ""
              }
              disabled={submitting}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          {(!supportsScopeSwitch || editScope === "series") && (
            <ItemNotificationsField
              mode={notificationMode}
              rules={customNotifications}
              supportsBeforeEnd
              disabled={submitting}
              defaultSummary={
                isRoutine
                  ? "10 min antes de terminar (com próxima) · 5 min antes de começar"
                  : "Escada 30d · 14d · 7d · 3d · 1d · No dia (08:05) + 15m e 5m antes"
              }
              suggestedRules={
                isRoutine
                  ? [
                      { value: 5, unit: "minutes", anchor: "before_start" },
                      { value: 10, unit: "minutes", anchor: "before_end" },
                    ]
                  : [
                      { value: 3, unit: "days", anchor: "before_start" },
                      { value: 1, unit: "days", anchor: "before_start" },
                      { value: 6, unit: "hours", anchor: "before_start" },
                    ]
              }
              onChange={(nextMode, nextRules) => {
                setNotificationMode(nextMode);
                setCustomNotifications(nextRules);
              }}
            />
          )}

          {!isEditing && (
            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={syncWithGoogle}
                onChange={(e) => setSyncWithGoogle(e.target.checked)}
                disabled={submitting}
                className="h-4 w-4 rounded border-slate-600 bg-slate-950 accent-sky-500"
              />
              <span>
                Marcar para sincronizar com Google Calendar (próxima etapa)
              </span>
            </label>
          )}

          {error && (
            <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-2">
            {supportsScopeSwitch && editScope === "occurrence" ? (
              <button
                type="button"
                onClick={() => void handleSkipOccurrence()}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
              >
                Pular só este dia
              </button>
            ) : isEditing && onDelete ? (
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
                className="bg-brand hover:bg-brand-hover text-brand-fg rounded-lg px-5 py-2.5 text-sm font-bold transition-colors disabled:opacity-50"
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
