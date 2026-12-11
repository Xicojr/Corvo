import { useEffect, useState, type FormEvent } from "react";
import { CalendarClock, Repeat, Trash2, X } from "lucide-react";

import {
  formatTimeBR,
  localIsoDateFromDateTime,
  todayIsoDate,
} from "../lib/formatters";
import type {
  AgendaEvent,
  AgendaEventCreate,
  AgendaEventUpdate,
  EventStatus,
  RecurrencePattern,
} from "../types/agenda";

interface EventModalProps {
  open: boolean;
  event?: AgendaEvent | null;
  defaultDate?: string | null;
  onClose: () => void;
  onCreate: (payload: AgendaEventCreate) => Promise<void>;
  onUpdate: (id: string, payload: AgendaEventUpdate) => Promise<void>;
  onDelete?: (event: AgendaEvent) => Promise<void>;
}

const RECURRENCE_OPTIONS: Array<{ value: RecurrencePattern; label: string }> = [
  { value: "none", label: "Não se repete" },
  { value: "daily", label: "Todos os dias" },
  { value: "weekdays", label: "Segunda a Sexta" },
  { value: "weekly", label: "Semanalmente" },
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
  defaultDate,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: EventModalProps) {
  const isEditing = Boolean(event);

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
  const [status, setStatus] = useState<EventStatus>("scheduled");
  const [syncWithGoogle, setSyncWithGoogle] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setError(null);
    if (event) {
      setTitle(event.title);
      setAllDay(event.all_day);
      setEventDate(localIsoDateFromDateTime(event.starts_at));
      setStartTime(formatTimeBR(event.starts_at));
      setEndTime(formatTimeBR(event.ends_at));
      setLocation(event.location || "");
      setDescription(event.description || "");
      setIsRoutine(event.is_routine);
      setRecurrencePattern(event.recurrence_pattern);
      setStatus(event.status);
      setSyncWithGoogle(event.sync_status !== "local_only");
    } else {
      const range = nextWholeHourRange();
      setTitle("");
      setAllDay(false);
      setEventDate(defaultDate || todayIsoDate());
      setStartTime(range.startTime);
      setEndTime(range.endTime);
      setLocation("");
      setDescription("");
      setIsRoutine(false);
      setRecurrencePattern("none");
      setStatus("scheduled");
      setSyncWithGoogle(false);
    }
  }, [defaultDate, event, open]);

  if (!open) {
    return null;
  }

  const handleRecurrenceChange = (pattern: RecurrencePattern) => {
    setRecurrencePattern(pattern);
    if (pattern !== "none") {
      setIsRoutine(true);
    }
  };

  const handleRoutineToggle = (checked: boolean) => {
    setIsRoutine(checked);
    if (!checked) {
      setRecurrencePattern("none");
    }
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

    setSubmitting(true);
    setError(null);
    try {
      if (event) {
        await onUpdate(event.id, {
          title: cleanedTitle,
          starts_at: startsAt,
          ends_at: endsAt,
          all_day: allDay,
          location: location.trim() || null,
          description: description.trim() || null,
          status,
          is_routine: isRoutine,
          recurrence_pattern: isRoutine ? recurrencePattern : "none",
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
          recurrence_pattern: isRoutine ? recurrencePattern : "none",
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
              {isEditing ? "Editar / Reagendar evento" : "Novo evento"}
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
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">
                  Frequência da rotina
                </label>
                <select
                  value={recurrencePattern}
                  onChange={(e) =>
                    handleRecurrenceChange(e.target.value as RecurrencePattern)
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
            )}
          </div>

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
              Observações (opcional)
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={submitting}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </div>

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
                className="rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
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
