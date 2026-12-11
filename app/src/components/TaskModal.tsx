import { useEffect, useState, type FormEvent } from "react";
import { CheckSquare, Repeat, Trash2, X } from "lucide-react";

import { todayIsoDate } from "../lib/formatters";
import type {
  RecurrencePattern,
  Task,
  TaskCreate,
  TaskPriority,
  TaskStatus,
  TaskUpdate,
} from "../types/agenda";

interface TaskModalProps {
  open: boolean;
  task?: Task | null;
  defaultDate?: string | null;
  onClose: () => void;
  onCreate: (payload: TaskCreate) => Promise<void>;
  onUpdate: (id: string, payload: TaskUpdate) => Promise<void>;
  onDelete?: (task: Task) => Promise<void>;
}

const RECURRENCE_OPTIONS: Array<{ value: RecurrencePattern; label: string }> = [
  { value: "none", label: "Não se repete" },
  { value: "daily", label: "Todos os dias" },
  { value: "weekdays", label: "Segunda a Sexta" },
  { value: "weekly", label: "Semanalmente" },
  { value: "monthly", label: "Mensalmente" },
];

export function TaskModal({
  open,
  task,
  defaultDate,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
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
      setSyncWithGoogle(task.sync_status !== "local_only");
    } else {
      setTitle("");
      setDueOn(defaultDate ?? todayIsoDate());
      setDueTime("");
      setPriority("medium");
      setStatus("pending");
      setNotes("");
      setIsRoutine(false);
      setRecurrencePattern("none");
      setSyncWithGoogle(false);
    }
  }, [defaultDate, open, task]);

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
      setError("Informe o título da tarefa.");
      return;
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
          recurrence_pattern: isRoutine ? recurrencePattern : "none",
        });
      } else {
        await onCreate({
          title: cleanedTitle,
          due_on: dueOn || null,
          due_time: dueTime ? `${dueTime}:00` : null,
          priority,
          notes: notes.trim() || null,
          is_routine: isRoutine,
          recurrence_pattern: isRoutine ? recurrencePattern : "none",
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
              {isEditing ? "Editar / Reagendar tarefa" : "Nova tarefa"}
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
              Prioridade
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { value: "low", label: "Baixa" },
                  { value: "medium", label: "Média" },
                  { value: "high", label: "Alta" },
                ] as const
              ).map((item) => (
                <button
                  key={item.value}
                  type="button"
                  disabled={submitting}
                  onClick={() => setPriority(item.value)}
                  className={`rounded-xl py-2 text-xs font-semibold transition ${
                    priority === item.value
                      ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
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
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                disabled={submitting}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
              >
                <option value="pending">Pendente</option>
                <option value="done">Concluída</option>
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
                className="rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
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
