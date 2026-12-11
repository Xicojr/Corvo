import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  CloudCog,
  GripVertical,
  MapPin,
  Plus,
  Repeat,
  RotateCcw,
} from "lucide-react";

import {
  addDaysIsoDate,
  doesItemOccurOnDate,
  formatDateBR,
  formatKanbanDayHeader,
  formatRecurrenceSummary,
  formatWeekRangeLabel,
  getEffectiveEventTimesForDay,
  getEffectiveTaskTimeForDay,
  getWeekStartIso,
  localIsoDateFromDateTime,
  todayIsoDate,
} from "../lib/formatters";
import type {
  AgendaEvent,
  GoogleCalendarStatus,
  Task,
  TaskPriority,
} from "../types/agenda";

export type AgendaItemFilter = "all" | "routines" | "pending";

interface AgendaViewProps {
  events: AgendaEvent[];
  tasks: Task[];
  googleStatus: GoogleCalendarStatus | null;
  loading: boolean;
  anchorWeekStart: string;
  highlightedDate: string | null;
  itemFilter: AgendaItemFilter;
  onItemFilterChange: (filter: AgendaItemFilter) => void;
  onSelectDateWeek: (isoDate: string) => void;
  onShiftWeek: (deltaDays: number) => void;
  onResetCurrentWeek: () => void;
  onOpenNewEvent: (defaultDate?: string) => void;
  onOpenNewTask: (defaultDate?: string) => void;
  onEditEvent: (event: AgendaEvent) => void;
  onEditTask: (task: Task) => void;
  onMoveEventToDay: (event: AgendaEvent, targetDayIso: string) => void;
  onMoveTaskToDay: (task: Task, targetDayIso: string) => void;
  onToggleEventDone: (event: AgendaEvent) => void;
  onToggleTaskDone: (task: Task) => void;
}

const PRIORITY_STYLES: Record<TaskPriority, { label: string; cls: string }> = {
  high: { label: "Alta", cls: "bg-rose-500/15 text-rose-300" },
  medium: { label: "Média", cls: "bg-amber-500/15 text-amber-300" },
  low: { label: "Baixa", cls: "bg-slate-700/60 text-slate-300" },
};

type DragPayload =
  | { kind: "event"; id: string }
  | { kind: "task"; id: string };

export function AgendaView({
  events,
  tasks,
  googleStatus,
  loading,
  anchorWeekStart,
  highlightedDate,
  itemFilter,
  onItemFilterChange,
  onSelectDateWeek,
  onShiftWeek,
  onResetCurrentWeek,
  onOpenNewEvent,
  onOpenNewTask,
  onEditEvent,
  onEditTask,
  onMoveEventToDay,
  onMoveTaskToDay,
  onToggleEventDone,
  onToggleTaskDone,
}: AgendaViewProps) {
  const today = todayIsoDate();
  const currentWeekStart = getWeekStartIso(today);
  const currentWeekScrollStart = useMemo(() => {
    const [y, m, d] = today.split("-").map(Number);
    const localToday = new Date(y, (m || 1) - 1, d || 1);
    const weekdayFromMonday = (localToday.getDay() + 6) % 7; // Seg=0 .. Dom=6
    const shiftDays = Math.max(0, weekdayFromMonday - 2); // Seg-Qua=0, Qui=1, Sex=2, Sáb=3, Dom=4
    return addDaysIsoDate(currentWeekStart, shiftDays);
  }, [currentWeekStart, today]);

  const initialScrollTarget =
    highlightedDate ||
    (anchorWeekStart === currentWeekStart
      ? currentWeekScrollStart
      : anchorWeekStart);

  const boardRef = useRef<HTMLDivElement | null>(null);
  const columnRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const datePickerRef = useRef<HTMLInputElement | null>(null);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerValue, setPickerValue] = useState(initialScrollTarget);
  const [scrollRequestNonce, setScrollRequestNonce] = useState(0);
  const [dragging, setDragging] = useState<DragPayload | null>(null);
  const [dropDay, setDropDay] = useState<string | null>(null);
  const [visibleRange, setVisibleRange] = useState<{
    start: string;
    end: string;
  }>({
    start: initialScrollTarget,
    end: addDaysIsoDate(initialScrollTarget, 6),
  });

  // Render 5 consecutive weeks (-14 days .. +20 days) so horizontal scrolling shows past & future days seamlessly.
  const days = useMemo(() => {
    const start = addDaysIsoDate(anchorWeekStart, -14);
    return Array.from({ length: 35 }, (_, idx) => addDaysIsoDate(start, idx));
  }, [anchorWeekStart]);

  const scrollBoardToDay = useCallback(
    (targetDayIso: string, behavior: ScrollBehavior = "smooth") => {
      const container = boardRef.current;
      const targetCol = columnRefs.current.get(targetDayIso);
      if (!container || !targetCol) {
        return;
      }
      const targetLeft =
        targetCol.getBoundingClientRect().left -
        container.getBoundingClientRect().left +
        container.scrollLeft;
      container.scrollTo({
        left: Math.max(0, targetLeft),
        behavior,
      });
    },
    [],
  );

  const isBoardReady = !(loading && events.length === 0 && tasks.length === 0);
  const hasPositionedBoardRef = useRef(false);

  // Position immediately on first paint when opening the Agenda tab, and smoothly on subsequent navigation.
  useLayoutEffect(() => {
    if (!isBoardReady) {
      hasPositionedBoardRef.current = false;
      return;
    }
    const targetDay =
      highlightedDate ||
      (anchorWeekStart === currentWeekStart
        ? currentWeekScrollStart
        : anchorWeekStart);

    setVisibleRange({
      start: targetDay,
      end: addDaysIsoDate(targetDay, 6),
    });
    setPickerValue(highlightedDate || targetDay);

    if (!hasPositionedBoardRef.current) {
      hasPositionedBoardRef.current = true;
      scrollBoardToDay(targetDay, "instant");
      const frame = window.requestAnimationFrame(() => {
        scrollBoardToDay(targetDay, "instant");
      });
      return () => window.cancelAnimationFrame(frame);
    }

    const frame = window.requestAnimationFrame(() => {
      scrollBoardToDay(targetDay, "smooth");
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    anchorWeekStart,
    currentWeekScrollStart,
    currentWeekStart,
    highlightedDate,
    isBoardReady,
    scrollBoardToDay,
    scrollRequestNonce,
  ]);

  const handleResetCurrentWeekClick = () => {
    onResetCurrentWeek();
    setScrollRequestNonce((n) => n + 1);
  };

  const handleBoardScroll = () => {
    const container = boardRef.current;
    if (!container) {
      return;
    }
    const containerLeft = container.getBoundingClientRect().left;
    let closestIdx = 14;
    let minDiff = Number.POSITIVE_INFINITY;

    days.forEach((day, idx) => {
      const el = columnRefs.current.get(day);
      if (!el) {
        return;
      }
      const diff = Math.abs(el.getBoundingClientRect().left - containerLeft);
      if (diff < minDiff) {
        minDiff = diff;
        closestIdx = idx;
      }
    });

    const nextStart = days[closestIdx];
    const nextEnd = days[Math.min(days.length - 1, closestIdx + 6)];
    setVisibleRange((prev) =>
      prev.start === nextStart && prev.end === nextEnd
        ? prev
        : { start: nextStart, end: nextEnd },
    );
  };

  const filteredEvents = useMemo(() => {
    return events.filter((evt) => {
      if (evt.status === "cancelled") {
        return false;
      }
      if (itemFilter === "routines") {
        return evt.is_routine;
      }
      if (itemFilter === "pending") {
        return evt.status === "scheduled";
      }
      return true;
    });
  }, [events, itemFilter]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (itemFilter === "routines") {
        return task.is_routine;
      }
      if (itemFilter === "pending") {
        return task.status === "pending";
      }
      return true;
    });
  }, [itemFilter, tasks]);

  const unscheduledTasks = useMemo(
    () => filteredTasks.filter((t) => !t.due_on),
    [filteredTasks],
  );

  const dayColumnsData = useMemo(() => {
    const map = new Map<string, { events: AgendaEvent[]; tasks: Task[] }>();
    for (const day of days) {
      map.set(day, { events: [], tasks: [] });
    }

    for (const evt of filteredEvents) {
      const startIso = localIsoDateFromDateTime(evt.starts_at);
      const endIso = localIsoDateFromDateTime(evt.ends_at);
      for (const day of days) {
        const matches =
          evt.recurrence_pattern === "none"
            ? day >= startIso && day <= endIso
            : doesItemOccurOnDate(
                startIso,
                evt.recurrence_pattern,
                day,
                evt.recurrence_weekdays,
              );
        if (matches) {
          map.get(day)?.events.push(evt);
        }
      }
    }

    for (const task of filteredTasks) {
      if (!task.due_on) {
        continue;
      }
      for (const day of days) {
        const matches =
          task.recurrence_pattern === "none"
            ? day === task.due_on
            : doesItemOccurOnDate(
                task.due_on,
                task.recurrence_pattern,
                day,
                task.recurrence_weekdays,
              );
        if (matches) {
          map.get(day)?.tasks.push(task);
        }
      }
    }

    for (const [day, bucket] of map.entries()) {
      bucket.events.sort((a, b) => {
        if (a.all_day !== b.all_day) {
          return a.all_day ? -1 : 1;
        }
        const ta = getEffectiveEventTimesForDay(a, day).startTime;
        const tb = getEffectiveEventTimesForDay(b, day).startTime;
        return ta.localeCompare(tb);
      });
      bucket.tasks.sort((a, b) => {
        const ta = getEffectiveTaskTimeForDay(a, day).dueTime || "99:99";
        const tb = getEffectiveTaskTimeForDay(b, day).dueTime || "99:99";
        return ta.localeCompare(tb);
      });
    }

    return map;
  }, [days, filteredEvents, filteredTasks]);

  const handleDragStart = (e: DragEvent, payload: DragPayload) => {
    setDragging(payload);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("application/json", JSON.stringify(payload));
  };

  const handleDragEnd = () => {
    setDragging(null);
    setDropDay(null);
  };

  const handleDropOnDay = (e: DragEvent, targetDayIso: string) => {
    e.preventDefault();
    setDropDay(null);

    let payload = dragging;
    if (!payload) {
      try {
        const raw = e.dataTransfer.getData("application/json");
        if (raw) {
          payload = JSON.parse(raw) as DragPayload;
        }
      } catch {
        payload = null;
      }
    }
    setDragging(null);
    if (!payload) {
      return;
    }

    if (payload.kind === "event") {
      const evt = events.find((item) => item.id === payload.id);
      if (evt) {
        onMoveEventToDay(evt, targetDayIso);
      }
    } else {
      const task = tasks.find((item) => item.id === payload.id);
      if (task) {
        onMoveTaskToDay(task, targetDayIso);
      }
    }
  };

  const isViewingCurrentWeek = visibleRange.start === currentWeekScrollStart;

  return (
    <div className="space-y-4">
      {/* Top toolbar: actions, filters, Google readiness */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: "all", label: "Todos" },
              { id: "pending", label: "Pendentes" },
              { id: "routines", label: "Rotinas" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => onItemFilterChange(f.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                itemFilter === f.id
                  ? "bg-sky-500 text-slate-950"
                  : "border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {googleStatus && (
            <span className="hidden items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-[11px] text-slate-400 md:inline-flex">
              <CloudCog className="h-3.5 w-3.5 text-sky-400" />
              Google Calendar:{" "}
              {googleStatus.configured ? "Conectado" : "Pronto"}
            </span>
          )}
          <button
            type="button"
            onClick={() => onOpenNewEvent(highlightedDate || today)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
          >
            <Plus className="h-4 w-4" />
            Evento
          </button>
          <button
            type="button"
            onClick={() => onOpenNewTask(highlightedDate || today)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
          >
            <Plus className="h-4 w-4" />
            Tarefa
          </button>
        </div>
      </div>

      {/* Week Range Header & Controls above Kanban */}
      <div className="relative flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onShiftWeek(-7)}
            aria-label="Semana anterior"
            title="Semana anterior"
            className="rounded-xl border border-slate-800 bg-slate-950 p-2 text-slate-300 hover:border-slate-700 hover:text-white"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setPickerOpen((prev) => !prev);
              window.setTimeout(() => datePickerRef.current?.focus(), 40);
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm font-bold text-slate-100 transition hover:border-sky-500/60 hover:text-sky-300"
            title="Clique para selecionar uma data e exibir a semana"
          >
            <Calendar className="h-4 w-4 text-sky-400" />
            <span>
              {formatWeekRangeLabel(visibleRange.start, visibleRange.end)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onShiftWeek(7)}
            aria-label="Próxima semana"
            title="Próxima semana"
            className="rounded-xl border border-slate-800 bg-slate-950 p-2 text-slate-300 hover:border-slate-700 hover:text-white"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleResetCurrentWeekClick}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
              isViewingCurrentWeek
                ? "border border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200"
                : "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Semana atual
          </button>
        </div>

        <p className="text-[11px] text-slate-400">
          Arraste para mover de dia • Clique no card para reagendar • Role para
          os lados
        </p>

        {pickerOpen && (
          <div className="absolute top-full left-3 z-40 mt-2 w-72 rounded-2xl border border-slate-700 bg-slate-900 p-3.5 shadow-2xl">
            <label className="mb-1.5 block text-xs font-semibold text-slate-200">
              Selecionar dia para abrir a semana:
            </label>
            <div className="flex gap-2">
              <input
                ref={datePickerRef}
                type="date"
                value={pickerValue}
                onChange={(e) => {
                  const val = e.target.value;
                  setPickerValue(val);
                  if (val) {
                    onSelectDateWeek(val);
                    setPickerOpen(false);
                  }
                }}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="rounded-xl border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Fechar
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Kanban Board (horizontally scrollable across past and future days) */}
      {loading && events.length === 0 && tasks.length === 0 ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/60 py-16">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-700 border-t-sky-400" />
        </div>
      ) : (
        <div
          ref={boardRef}
          onScroll={handleBoardScroll}
          className="relative flex snap-x snap-proximity gap-3 overflow-x-auto pb-3"
        >
          {days.map((dayIso) => {
            const { weekdayShort, dayMonth } = formatKanbanDayHeader(dayIso);
            const isToday = dayIso === today;
            const isSelected = highlightedDate === dayIso;
            const isDropTarget = dropDay === dayIso;
            const colData = dayColumnsData.get(dayIso) || {
              events: [],
              tasks: [],
            };
            const totalItems = colData.events.length + colData.tasks.length;

            return (
              <div
                key={dayIso}
                ref={(el) => {
                  if (el) {
                    columnRefs.current.set(dayIso, el);
                  } else {
                    columnRefs.current.delete(dayIso);
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dropDay !== dayIso) {
                    setDropDay(dayIso);
                  }
                }}
                onDragLeave={() => {
                  if (dropDay === dayIso) {
                    setDropDay(null);
                  }
                }}
                onDrop={(e) => handleDropOnDay(e, dayIso)}
                className={`flex min-h-[340px] w-[240px] shrink-0 snap-start flex-col rounded-2xl border transition ${
                  isDropTarget
                    ? "border-sky-400 bg-sky-500/10 ring-2 ring-sky-400/40"
                    : isToday
                      ? "border-emerald-500/50 bg-slate-900/90"
                      : isSelected
                        ? "border-sky-500/60 bg-slate-900/90"
                        : "border-slate-800 bg-slate-900/70"
                }`}
              >
                {/* Day Column Header */}
                <div className="flex items-center justify-between border-b border-slate-800/80 px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-xs font-bold uppercase ${
                        isToday ? "text-emerald-400" : "text-slate-300"
                      }`}
                    >
                      {weekdayShort}
                    </span>
                    <span className="text-xs font-semibold text-slate-400">
                      {dayMonth}
                    </span>
                    {isToday && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                        Hoje
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {totalItems > 0 && (
                      <span className="rounded-full bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">
                        {totalItems}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenNewEvent(dayIso)}
                      title={`Novo evento em ${formatDateBR(dayIso)}`}
                      aria-label={`Novo evento em ${formatDateBR(dayIso)}`}
                      className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-sky-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Day Column Cards */}
                <div className="flex-1 space-y-2 p-2.5">
                  {totalItems === 0 ? (
                    <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-slate-800/80 text-[11px] text-slate-600">
                      Sem itens
                    </div>
                  ) : (
                    <>
                      {colData.events.map((evt) => {
                        const isDone = evt.status === "completed";
                        const effectiveTimes = getEffectiveEventTimesForDay(
                          evt,
                          dayIso,
                        );
                        return (
                          <div
                            key={`${dayIso}-evt-${evt.id}`}
                            draggable
                            onDragStart={(e) =>
                              handleDragStart(e, { kind: "event", id: evt.id })
                            }
                            onDragEnd={handleDragEnd}
                            onClick={() => onEditEvent(evt)}
                            className={`group cursor-pointer rounded-xl border p-2.5 transition ${
                              isDone
                                ? "border-slate-800 bg-slate-950/50 opacity-70"
                                : "border-sky-500/30 bg-sky-500/10 hover:border-sky-400/60"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-1.5">
                              <div className="flex min-w-0 items-start gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleEventDone(evt);
                                  }}
                                  aria-label={`Alternar status de ${evt.title}`}
                                  className="mt-0.5 shrink-0 text-sky-400 hover:text-sky-300"
                                >
                                  {isDone ? (
                                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                                  ) : (
                                    <Circle className="h-4 w-4" />
                                  )}
                                </button>
                                <p
                                  className={`line-clamp-2 text-xs font-semibold ${
                                    isDone
                                      ? "text-slate-400 line-through"
                                      : "text-slate-100"
                                  }`}
                                >
                                  {evt.title}
                                </p>
                              </div>
                              <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-500 opacity-60 group-hover:opacity-100" />
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-sky-200/80">
                              <span className="inline-flex items-center gap-1">
                                <CalendarClock className="h-3 w-3" />
                                {evt.all_day
                                  ? "Dia inteiro"
                                  : `${effectiveTimes.startTime}–${effectiveTimes.endTime}`}
                              </span>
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
                            </div>

                            {evt.location && (
                              <p className="mt-1 flex items-center gap-1 truncate text-[10px] text-slate-400">
                                <MapPin className="h-3 w-3 shrink-0" />
                                <span className="truncate">{evt.location}</span>
                              </p>
                            )}
                          </div>
                        );
                      })}

                      {colData.tasks.map((task) => {
                        const isDone = task.status === "done";
                        const isOverdue =
                          !isDone && Boolean(task.due_on && task.due_on < today);
                        const badge = PRIORITY_STYLES[task.priority];
                        const effectiveTaskTime = getEffectiveTaskTimeForDay(
                          task,
                          dayIso,
                        );

                        return (
                          <div
                            key={`${dayIso}-task-${task.id}`}
                            draggable
                            onDragStart={(e) =>
                              handleDragStart(e, { kind: "task", id: task.id })
                            }
                            onDragEnd={handleDragEnd}
                            onClick={() => onEditTask(task)}
                            className={`group cursor-pointer rounded-xl border p-2.5 transition ${
                              isDone
                                ? "border-slate-800 bg-slate-950/50 opacity-70"
                                : "border-slate-700/80 bg-slate-950/80 hover:border-amber-400/50"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-1.5">
                              <div className="flex min-w-0 items-start gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleTaskDone(task);
                                  }}
                                  aria-label={`Alternar status de ${task.title}`}
                                  className="mt-0.5 shrink-0 text-amber-400 hover:text-amber-300"
                                >
                                  {isDone ? (
                                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                                  ) : (
                                    <Circle className="h-4 w-4" />
                                  )}
                                </button>
                                <p
                                  className={`line-clamp-2 text-xs font-semibold ${
                                    isDone
                                      ? "text-slate-400 line-through"
                                      : "text-slate-100"
                                  }`}
                                >
                                  {task.title}
                                </p>
                              </div>
                              <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-500 opacity-60 group-hover:opacity-100" />
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-1">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                              {task.is_routine && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300">
                                  <Repeat className="h-2.5 w-2.5" />
                                  {formatRecurrenceSummary(
                                    task.recurrence_pattern,
                                    task.recurrence_weekdays,
                                  )}
                                </span>
                              )}
                              {isOverdue && (
                                <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                                  Atrasada
                                </span>
                              )}
                              {effectiveTaskTime.dueTime && (
                                <span
                                  className={`text-[10px] ${
                                    effectiveTaskTime.isException
                                      ? "rounded bg-amber-500/20 px-1.5 py-0.5 font-semibold text-amber-200"
                                      : "text-slate-400"
                                  }`}
                                >
                                  {effectiveTaskTime.dueTime}
                                  {effectiveTaskTime.isException
                                    ? " (ajustado)"
                                    : ""}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Unscheduled Tasks Tray (also draggable into any day column) */}
      {unscheduledTasks.length > 0 && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3.5">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">
              Tarefas sem data ({unscheduledTasks.length})
            </h3>
            <span className="text-[11px] text-slate-500">
              Arraste para um dia acima ou clique para agendar
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {unscheduledTasks.map((task) => {
              const isDone = task.status === "done";
              return (
                <div
                  key={task.id}
                  draggable
                  onDragStart={(e) =>
                    handleDragStart(e, { kind: "task", id: task.id })
                  }
                  onDragEnd={handleDragEnd}
                  onClick={() => onEditTask(task)}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs hover:border-amber-400/60"
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleTaskDone(task);
                    }}
                    className="text-amber-400"
                  >
                    {isDone ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <Circle className="h-4 w-4" />
                    )}
                  </button>
                  <span
                    className={
                      isDone ? "text-slate-500 line-through" : "text-slate-100"
                    }
                  >
                    {task.title}
                  </span>
                  {task.is_routine && (
                    <Repeat className="h-3 w-3 text-violet-400" />
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
