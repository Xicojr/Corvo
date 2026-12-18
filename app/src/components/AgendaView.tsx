import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent,
} from "react";
import {
  AlertTriangle,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  CloudCog,
  GripVertical,
  Inbox,
  MapPin,
  Plus,
  Repeat,
  RotateCcw,
  Sparkles,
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
import type { SuggestedSlot } from "../lib/smartReschedule";
import type {
  AgendaEvent,
  GoogleCalendarStatus,
  Task,
  TaskPriority,
} from "../types/agenda";
import { SmartRescheduleModal } from "./SmartRescheduleModal";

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
  onEditEvent: (event: AgendaEvent, occurrenceDate?: string) => void;
  onEditTask: (task: Task, occurrenceDate?: string) => void;
  onMoveEventToDay: (
    event: AgendaEvent,
    targetDayIso: string,
    occurrenceDate?: string,
  ) => void;
  onMoveTaskToDay: (
    task: Task,
    targetDayIso: string,
    occurrenceDate?: string,
  ) => void;
  onToggleEventDone: (event: AgendaEvent, occurrenceDate?: string) => void;
  onToggleTaskDone: (task: Task, occurrenceDate?: string) => void;
  onSmartRescheduleEvent: (
    event: AgendaEvent,
    occurrenceDate: string,
    slot: SuggestedSlot,
  ) => Promise<void>;
}

const PRIORITY_STYLES: Record<
  TaskPriority,
  { label: string; cls: string; rank: number }
> = {
  urgent: {
    label: "Urgente",
    cls: "bg-rose-500/20 text-rose-200 ring-1 ring-rose-500/40",
    rank: 0,
  },
  high: {
    label: "Alta",
    cls: "bg-amber-500/15 text-amber-300",
    rank: 1,
  },
  medium: {
    label: "Média",
    cls: "bg-sky-500/15 text-sky-300",
    rank: 2,
  },
  low: {
    label: "Baixa",
    cls: "bg-slate-700/60 text-slate-300",
    rank: 3,
  },
};

type BacklogFilter = "all" | "stale" | TaskPriority;

function daysSinceCreated(isoTimestamp: string): number {
  const createdMs = new Date(isoTimestamp).getTime();
  if (Number.isNaN(createdMs)) {
    return 0;
  }
  return Math.max(0, Math.floor((Date.now() - createdMs) / 86_400_000));
}

type DragPayload =
  | { kind: "event"; id: string; occurrenceDate?: string }
  | { kind: "task"; id: string; occurrenceDate?: string };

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
  onSmartRescheduleEvent,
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
  const [backlogFilter, setBacklogFilter] = useState<BacklogFilter>("all");
  const [scrollRequestNonce, setScrollRequestNonce] = useState(0);
  const [dragging, setDragging] = useState<DragPayload | null>(null);
  const [dropDay, setDropDay] = useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<{
    event: AgendaEvent;
    occurrenceDate: string;
  } | null>(null);
  const [isTouchDevice] = useState(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: coarse)").matches,
  );
  const swipeStartRef = useRef<{
    x: number;
    y: number;
    cardKey: string;
    pointerId: number;
    locked: boolean | null;
  } | null>(null);
  const swipeDxRef = useRef(0);
  const suppressClickRef = useRef(false);
  const suppressClickTimerRef = useRef<number | null>(null);
  const [swipeState, setSwipeState] = useState<{
    cardKey: string;
    dx: number;
  } | null>(null);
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

  const unscheduledTasks = useMemo(() => {
    return filteredTasks
      .filter((t) => !t.due_on)
      .sort((a, b) => {
        if (a.status !== b.status) {
          return a.status === "pending" ? -1 : 1;
        }
        const rankDiff =
          PRIORITY_STYLES[a.priority].rank - PRIORITY_STYLES[b.priority].rank;
        if (rankDiff !== 0) {
          return rankDiff;
        }
        return a.created_at.localeCompare(b.created_at);
      });
  }, [filteredTasks]);

  const staleUnscheduledTasks = useMemo(
    () =>
      unscheduledTasks.filter(
        (t) => t.status === "pending" && daysSinceCreated(t.created_at) >= 7,
      ),
    [unscheduledTasks],
  );

  const visibleBacklogTasks = useMemo(() => {
    if (backlogFilter === "all") {
      return unscheduledTasks;
    }
    if (backlogFilter === "stale") {
      return staleUnscheduledTasks;
    }
    return unscheduledTasks.filter((t) => t.priority === backlogFilter);
  }, [backlogFilter, staleUnscheduledTasks, unscheduledTasks]);

  const dayColumnsData = useMemo(() => {
    const map = new Map<string, { events: AgendaEvent[]; tasks: Task[] }>();
    for (const day of days) {
      map.set(day, { events: [], tasks: [] });
    }

    const overriddenEventKeys = new Set<string>();
    for (const evt of events) {
      if (evt.parent_event_id && evt.original_occurrence_date) {
        overriddenEventKeys.add(
          `${evt.parent_event_id}:${evt.original_occurrence_date}`,
        );
      }
    }

    const overriddenTaskKeys = new Set<string>();
    for (const task of tasks) {
      if (task.parent_task_id && task.original_occurrence_date) {
        overriddenTaskKeys.add(
          `${task.parent_task_id}:${task.original_occurrence_date}`,
        );
      }
    }

    for (const evt of filteredEvents) {
      if (evt.is_skipped) {
        continue;
      }
      const startIso = localIsoDateFromDateTime(evt.starts_at);
      const endIso = localIsoDateFromDateTime(evt.ends_at);
      for (const day of days) {
        if (evt.recurrence_pattern === "none") {
          if (day >= startIso && day <= endIso) {
            map.get(day)?.events.push(evt);
          }
        } else if (
          !overriddenEventKeys.has(`${evt.id}:${day}`) &&
          doesItemOccurOnDate(
            startIso,
            evt.recurrence_pattern,
            day,
            evt.recurrence_weekdays,
          )
        ) {
          map.get(day)?.events.push(evt);
        }
      }
    }

    for (const task of filteredTasks) {
      if (task.is_skipped || !task.due_on) {
        continue;
      }
      for (const day of days) {
        if (task.recurrence_pattern === "none") {
          if (day === task.due_on) {
            map.get(day)?.tasks.push(task);
          }
        } else if (
          !overriddenTaskKeys.has(`${task.id}:${day}`) &&
          doesItemOccurOnDate(
            task.due_on,
            task.recurrence_pattern,
            day,
            task.recurrence_weekdays,
          )
        ) {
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
  }, [days, events, filteredEvents, filteredTasks, tasks]);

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
        onMoveEventToDay(evt, targetDayIso, payload.occurrenceDate);
      }
    } else {
      const task = tasks.find((item) => item.id === payload.id);
      if (task) {
        onMoveTaskToDay(task, targetDayIso, payload.occurrenceDate);
      }
    }
  };

  const resetSwipe = () => {
    swipeStartRef.current = null;
    swipeDxRef.current = 0;
    setSwipeState(null);
  };

  const markClickSuppressed = () => {
    suppressClickRef.current = true;
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
    }
    suppressClickTimerRef.current = window.setTimeout(() => {
      suppressClickRef.current = false;
      suppressClickTimerRef.current = null;
    }, 350);
  };

  const consumeSuppressedClick = (): boolean => {
    if (!suppressClickRef.current) {
      return false;
    }
    suppressClickRef.current = false;
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
      suppressClickTimerRef.current = null;
    }
    return true;
  };

  const handleCardPointerDown = (
    e: PointerEvent<HTMLDivElement>,
    cardKey: string,
  ) => {
    if (e.pointerType === "mouse") {
      return;
    }
    swipeStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      cardKey,
      pointerId: e.pointerId,
      locked: null,
    };
    swipeDxRef.current = 0;
  };

  const handleCardPointerMove = (
    e: PointerEvent<HTMLDivElement>,
    cardKey: string,
    allowLeft = true,
  ) => {
    const start = swipeStartRef.current;
    if (!start || start.cardKey !== cardKey || start.pointerId !== e.pointerId) {
      return;
    }
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;

    if (start.locked === null && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
      const isHorizontal = Math.abs(dx) > Math.abs(dy) * 1.2;
      start.locked = isHorizontal;
      if (isHorizontal) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if capture is unavailable on this element/pointer.
        }
      } else {
        resetSwipe();
        return;
      }
    }

    if (start.locked) {
      const minDx = allowLeft ? -110 : 0;
      const clamped = Math.max(minDx, Math.min(110, dx));
      swipeDxRef.current = clamped;
      setSwipeState({ cardKey, dx: clamped });
    }
  };

  const handleCardPointerUp = (
    e: PointerEvent<HTMLDivElement>,
    cardKey: string,
    onSwipeRight: () => void,
    onSwipeLeft?: () => void,
  ) => {
    const start = swipeStartRef.current;
    if (!start || start.cardKey !== cardKey || start.pointerId !== e.pointerId) {
      return;
    }
    const activeDx = swipeDxRef.current;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors if capture was already lost.
    }
    resetSwipe();

    if (Math.abs(activeDx) > 10) {
      markClickSuppressed();
    }
    if (activeDx >= 68) {
      onSwipeRight();
    } else if (activeDx <= -68 && onSwipeLeft) {
      onSwipeLeft();
    }
  };

  const handleCardPointerCancel = (
    e: PointerEvent<HTMLDivElement>,
    cardKey: string,
  ) => {
    const start = swipeStartRef.current;
    if (!start || start.cardKey !== cardKey || start.pointerId !== e.pointerId) {
      return;
    }
    resetSwipe();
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
                        const occDate = evt.original_occurrence_date || dayIso;
                        const cardKey = `${dayIso}-evt-${evt.id}`;
                        const activeDx =
                          swipeState?.cardKey === cardKey ? swipeState.dx : 0;
                        const wasRescheduled = Boolean(
                          evt.parent_event_id &&
                            evt.original_occurrence_date &&
                            evt.original_occurrence_date !== dayIso,
                        );
                        return (
                          <div
                            key={cardKey}
                            className="relative overflow-hidden rounded-xl"
                          >
                            {activeDx !== 0 && (
                              <div
                                className={`pointer-events-none absolute inset-0 flex items-center px-3 text-[11px] font-bold ${
                                  activeDx > 0
                                    ? "justify-start bg-emerald-500/25 text-emerald-200"
                                    : "justify-end bg-amber-500/25 text-amber-200"
                                }`}
                              >
                                {activeDx > 0 ? "✓ Concluir" : "↻ Reagendar"}
                              </div>
                            )}
                            <div
                              draggable={!isTouchDevice}
                              onDragStart={(e) =>
                                handleDragStart(e, {
                                  kind: "event",
                                  id: evt.id,
                                  occurrenceDate: occDate,
                                })
                              }
                              onDragEnd={handleDragEnd}
                              onPointerDown={(e) =>
                                handleCardPointerDown(e, cardKey)
                              }
                              onPointerMove={(e) =>
                                handleCardPointerMove(e, cardKey, true)
                              }
                              onPointerUp={(e) =>
                                handleCardPointerUp(
                                  e,
                                  cardKey,
                                  () => onToggleEventDone(evt, occDate),
                                  () =>
                                    setRescheduleTarget({
                                      event: evt,
                                      occurrenceDate: occDate,
                                    }),
                                )
                              }
                              onPointerCancel={(e) =>
                                handleCardPointerCancel(e, cardKey)
                              }
                              onLostPointerCapture={(e) =>
                                handleCardPointerCancel(e, cardKey)
                              }
                              onClick={() => {
                                if (consumeSuppressedClick()) {
                                  return;
                                }
                                onEditEvent(evt, occDate);
                              }}
                              style={{
                                touchAction: "pan-y",
                                ...(activeDx !== 0
                                  ? {
                                      transform: `translateX(${activeDx}px)`,
                                    }
                                  : {}),
                              }}
                              className={`group relative cursor-pointer rounded-xl border p-2.5 ${
                                activeDx === 0 ? "transition" : "transition-colors"
                              } ${
                                isDone
                                  ? "border-slate-800 bg-slate-950/90 opacity-70"
                                  : "border-sky-500/30 bg-slate-900/95 hover:border-sky-400/60"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-1.5">
                                <div className="flex min-w-0 items-start gap-1.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onToggleEventDone(evt, occDate);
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
                                <div className="flex shrink-0 items-center gap-0.5">
                                  {!isDone && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setRescheduleTarget({
                                          event: evt,
                                          occurrenceDate: occDate,
                                        });
                                      }}
                                      title="Reagendamento inteligente"
                                      aria-label={`Reagendar ${evt.title}`}
                                      className="rounded p-0.5 text-amber-400/80 opacity-80 hover:bg-amber-500/15 hover:text-amber-300 group-hover:opacity-100"
                                    >
                                      <Sparkles className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  <GripVertical className="h-3.5 w-3.5 text-slate-500 opacity-60 group-hover:opacity-100" />
                                </div>
                              </div>

                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-sky-200/80">
                                <span className="inline-flex items-center gap-1">
                                  <CalendarClock className="h-3 w-3" />
                                  {evt.all_day
                                    ? "Dia inteiro"
                                    : `${effectiveTimes.startTime}–${effectiveTimes.endTime}`}
                                </span>
                                {wasRescheduled && evt.original_occurrence_date && (
                                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                                    De {formatDateBR(evt.original_occurrence_date).slice(0, 5)}
                                  </span>
                                )}
                                {!wasRescheduled && effectiveTimes.isException && (
                                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                                    Horário ajustado
                                  </span>
                                )}
                                {evt.is_routine && (
                                  <span className="inline-flex items-center gap-0.5 rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300">
                                    <Repeat className="h-2.5 w-2.5" />
                                    {evt.parent_event_id
                                      ? "Instância"
                                      : formatRecurrenceSummary(
                                          evt.recurrence_pattern,
                                          evt.recurrence_weekdays,
                                        )}
                                  </span>
                                )}
                              </div>

                              {evt.description && (
                                <p className="mt-1 line-clamp-2 text-[10px] text-slate-300/90">
                                  {evt.description}
                                </p>
                              )}

                              {evt.location && (
                                <p className="mt-1 flex items-center gap-1 truncate text-[10px] text-slate-400">
                                  <MapPin className="h-3 w-3 shrink-0" />
                                  <span className="truncate">{evt.location}</span>
                                </p>
                              )}
                            </div>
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
                        const occDate = task.original_occurrence_date || dayIso;
                        const cardKey = `${dayIso}-task-${task.id}`;
                        const activeDx =
                          swipeState?.cardKey === cardKey ? swipeState.dx : 0;

                        return (
                          <div
                            key={cardKey}
                            className="relative overflow-hidden rounded-xl"
                          >
                            {activeDx > 0 && (
                              <div className="pointer-events-none absolute inset-0 flex items-center justify-start bg-emerald-500/25 px-3 text-[11px] font-bold text-emerald-200">
                                ✓ Concluir
                              </div>
                            )}
                            <div
                              draggable={!isTouchDevice}
                              onDragStart={(e) =>
                                handleDragStart(e, {
                                  kind: "task",
                                  id: task.id,
                                  occurrenceDate: occDate,
                                })
                              }
                              onDragEnd={handleDragEnd}
                              onPointerDown={(e) =>
                                handleCardPointerDown(e, cardKey)
                              }
                              onPointerMove={(e) =>
                                handleCardPointerMove(e, cardKey, false)
                              }
                              onPointerUp={(e) =>
                                handleCardPointerUp(e, cardKey, () =>
                                  onToggleTaskDone(task, occDate),
                                )
                              }
                              onPointerCancel={(e) =>
                                handleCardPointerCancel(e, cardKey)
                              }
                              onLostPointerCapture={(e) =>
                                handleCardPointerCancel(e, cardKey)
                              }
                              onClick={() => {
                                if (consumeSuppressedClick()) {
                                  return;
                                }
                                onEditTask(task, occDate);
                              }}
                              style={{
                                touchAction: "pan-y",
                                ...(activeDx !== 0
                                  ? {
                                      transform: `translateX(${activeDx}px)`,
                                    }
                                  : {}),
                              }}
                              className={`group relative cursor-pointer rounded-xl border p-2.5 ${
                                activeDx === 0 ? "transition" : "transition-colors"
                              } ${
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
                                    onToggleTaskDone(task, occDate);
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

                            {task.notes && (
                              <p className="mt-1 line-clamp-2 text-[10px] text-slate-400">
                                {task.notes}
                              </p>
                            )}

                            <div className="mt-1.5 flex flex-wrap items-center gap-1">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                              {task.is_routine && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300">
                                  <Repeat className="h-2.5 w-2.5" />
                                  {task.parent_task_id
                                    ? "Instância"
                                    : formatRecurrenceSummary(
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

      {/* Dedicated Unscheduled Tasks & Backlog Space (with >7d stale alerts & importance filters) */}
      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Inbox className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-bold text-slate-100">
              Atividades sem data ({unscheduledTasks.length})
            </h3>
            {staleUnscheduledTasks.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold text-rose-300">
                <AlertTriangle className="h-3 w-3" />
                {staleUnscheduledTasks.length} parada(s) há +7 dias
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpenNewTask("")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-400/15 px-3 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-400/25"
          >
            <Plus className="h-3.5 w-3.5" />
            Nova sem data
          </button>
        </div>

        {staleUnscheduledTasks.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>
                Você tem{" "}
                <strong>{staleUnscheduledTasks.length} atividade(s)</strong>{" "}
                criada(s) há mais de 7 dias sem horário alocado. Arraste para um
                dia acima ou clique em <strong>Alocar hoje</strong>.
              </span>
            </div>
            {backlogFilter !== "stale" && (
              <button
                type="button"
                onClick={() => setBacklogFilter("stale")}
                className="rounded-lg bg-rose-500/20 px-2.5 py-1 text-[11px] font-bold text-rose-200 hover:bg-rose-500/30"
              >
                Filtrar paradas
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "all", label: "Todas" },
                { id: "stale", label: `Paradas +7d (${staleUnscheduledTasks.length})` },
                { id: "urgent", label: "Urgente" },
                { id: "high", label: "Alta" },
                { id: "medium", label: "Média" },
                { id: "low", label: "Baixa" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setBacklogFilter(opt.id)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  backlogFilter === opt.id
                    ? "bg-amber-400 text-slate-950"
                    : "border border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-500">
            Arraste para o Kanban acima ou clique para definir data/horário
          </span>
        </div>

        {visibleBacklogTasks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 py-6 text-center text-xs text-slate-500">
            {unscheduledTasks.length === 0
              ? "Nenhuma atividade sem data no momento. Use 'Nova sem data' para registrar ideias e pendências."
              : "Nenhuma atividade sem data corresponde a este filtro."}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {visibleBacklogTasks.map((task) => {
              const isDone = task.status === "done";
              const ageDays = daysSinceCreated(task.created_at);
              const isStale = !isDone && ageDays >= 7;
              const badge = PRIORITY_STYLES[task.priority];

              return (
                <div
                  key={task.id}
                  draggable
                  onDragStart={(e) =>
                    handleDragStart(e, { kind: "task", id: task.id })
                  }
                  onDragEnd={handleDragEnd}
                  onClick={() => onEditTask(task)}
                  className={`group flex cursor-pointer flex-col justify-between gap-2 rounded-xl border p-3 transition ${
                    isDone
                      ? "border-slate-800 bg-slate-950/40 opacity-65"
                      : isStale
                        ? "border-rose-500/40 bg-rose-500/5 hover:border-rose-400/70"
                        : "border-slate-800 bg-slate-950/80 hover:border-amber-400/50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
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
                      <div className="min-w-0">
                        <p
                          className={`text-xs font-semibold ${
                            isDone
                              ? "text-slate-500 line-through"
                              : "text-slate-100"
                          }`}
                        >
                          {task.title}
                        </p>
                        {task.notes && (
                          <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">
                            {task.notes}
                          </p>
                        )}
                      </div>
                    </div>
                    <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-600 opacity-70 group-hover:opacity-100" />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                      {isStale ? (
                        <span className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300">
                          <Clock className="h-2.5 w-2.5" />
                          Há {ageDays}d sem horário
                        </span>
                      ) : (
                        !isDone && (
                          <span className="text-[10px] text-slate-500">
                            {ageDays === 0 ? "Criada hoje" : `Há ${ageDays}d`}
                          </span>
                        )
                      )}
                      {task.is_routine && (
                        <Repeat className="h-3 w-3 text-violet-400" />
                      )}
                    </div>

                    {!isDone && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onMoveTaskToDay(task, today);
                        }}
                        className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300 hover:bg-sky-500/20"
                      >
                        Alocar hoje
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
      <SmartRescheduleModal
        open={Boolean(rescheduleTarget)}
        event={rescheduleTarget?.event ?? null}
        occurrenceDate={rescheduleTarget?.occurrenceDate ?? null}
        allEvents={events}
        onClose={() => setRescheduleTarget(null)}
        onSelectSlot={onSmartRescheduleEvent}
      />
    </div>
  );
}
