import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Repeat, Sparkles, X } from "lucide-react";

import { formatDateBR, formatKanbanDayHeader } from "../lib/formatters";
import {
  buildSmartRescheduleSuggestions,
  type SuggestedSlot,
} from "../lib/smartReschedule";
import type { AgendaEvent } from "../types/agenda";

interface SmartRescheduleModalProps {
  open: boolean;
  event: AgendaEvent | null;
  occurrenceDate: string | null;
  allEvents: AgendaEvent[];
  onClose: () => void;
  onSelectSlot: (
    event: AgendaEvent,
    occurrenceDate: string,
    slot: SuggestedSlot,
  ) => Promise<void>;
}

export function SmartRescheduleModal({
  open,
  event,
  occurrenceDate,
  allEvents,
  onClose,
  onSelectSlot,
}: SmartRescheduleModalProps) {
  const groups = useMemo(() => {
    if (!open || !event || !occurrenceDate) {
      return [];
    }
    return buildSmartRescheduleSuggestions(event, occurrenceDate, allEvents);
  }, [allEvents, event, occurrenceDate, open]);

  const [selectedDay, setSelectedDay] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (groups.length > 0) {
      const firstWithSlots =
        groups.find((g) => g.slots.length > 0) || groups[0];
      setSelectedDay(firstWithSlots.dateIso);
    }
  }, [groups]);

  if (!open || !event || !occurrenceDate) {
    return null;
  }

  const activeGroup =
    groups.find((g) => g.dateIso === selectedDay) || groups[0];

  const handlePick = async (slot: SuggestedSlot) => {
    setSubmitting(true);
    try {
      await onSelectSlot(event, occurrenceDate, slot);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="smart-reschedule-title"
    >
      <div className="w-full max-w-md rounded-t-3xl border border-slate-800 bg-slate-900 p-5 shadow-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-amber-400" />
            <h2
              id="smart-reschedule-title"
              className="text-base font-bold text-slate-100"
            >
              Reagendamento inteligente
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fechar"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mb-4 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-semibold text-slate-100">
              {event.title}
            </p>
            {event.is_routine && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                <Repeat className="h-2.5 w-2.5" />
                Rotina
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            {event.is_routine
              ? `Reagendando apenas o dia ${formatDateBR(occurrenceDate)} — priorizando horários livres hoje e amanhã.`
              : "Escolha um dos próximos dias e horários livres identificados na sua agenda."}
          </p>
        </div>

        <div className="mb-3 flex flex-wrap gap-1.5">
          {groups.map((group) => {
            const { weekdayShort, dayMonth } = formatKanbanDayHeader(
              group.dateIso,
            );
            const active = group.dateIso === activeGroup?.dateIso;
            return (
              <button
                key={group.dateIso}
                type="button"
                disabled={submitting}
                onClick={() => setSelectedDay(group.dateIso)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-amber-400 text-slate-950"
                    : "border border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                }`}
              >
                {weekdayShort} {dayMonth} ({group.slots.length})
              </button>
            );
          })}
        </div>

        {!activeGroup || activeGroup.slots.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-800 py-6 text-center text-xs text-slate-400">
            Nenhum horário livre encontrado neste dia. Selecione outro dia acima.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {activeGroup.slots.map((slot) => (
              <button
                key={`${slot.dateIso}-${slot.startTime}`}
                type="button"
                disabled={submitting}
                onClick={() => void handlePick(slot)}
                className="flex items-center justify-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 font-mono text-xs font-bold text-amber-200 tabular-nums transition-colors hover:border-amber-400 hover:bg-amber-500/20 disabled:opacity-50"
              >
                <CalendarClock className="h-3.5 w-3.5 text-sky-400" />
                {slot.startTime} – {slot.endTime}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
