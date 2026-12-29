import {
  useCallback,
  useEffect,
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
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  CloudCog,
  Columns3,
  Flag,
  GripVertical,
  Inbox,
  ListTodo,
  MapPin,
  Plus,
  Repeat,
  RotateCcw,
  RotateCw,
  XCircle,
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
  MilestoneDetail,
  MilestoneSummary,
  Task,
  TaskPriority,
} from "../types/agenda";
import { MilestonesView } from "./MilestonesView";
import { SmartRescheduleModal } from "./SmartRescheduleModal";

export type AgendaItemFilter = "all" | "routines" | "pending";

interface AgendaViewProps {
  events: AgendaEvent[];
  tasks: Task[];
  milestones: MilestoneSummary[];
  initialViewMode?: "day" | "week" | "milestones" | null;
  selectedMilestoneId: string | null;
  onSelectMilestone: (id: string | null) => void;
  onOpenNewMilestone: () => void;
  onEditMilestone: (milestone: MilestoneSummary) => void;
  onTogglePinMilestone: (milestone: MilestoneSummary) => Promise<void>;
  onDeleteMilestone: (milestone: MilestoneSummary) => Promise<void>;
  onDeleteTask: (task: Task) => Promise<void>;
  onRefreshAgenda: () => Promise<void>;
  onPlanMilestoneWithAI?: (milestone: MilestoneDetail) => void;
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
  onToggleEventNotDone: (event: AgendaEvent, occurrenceDate?: string) => void;
  onToggleTaskNotDone: (task: Task, occurrenceDate?: string) => void;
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
  milestones,
  initialViewMode,
  selectedMilestoneId,
  onSelectMilestone,
  onOpenNewMilestone,
  onEditMilestone,
  onTogglePinMilestone,
  onDeleteMilestone,
  onDeleteTask,
  onRefreshAgenda,
  onPlanMilestoneWithAI,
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
  onToggleEventNotDone,
  onToggleTaskNotDone,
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
  const [viewMode, setViewMode] = useState<"day" | "week" | "milestones">(() =>
    initialViewMode
      ? initialViewMode
      : selectedMilestoneId
        ? "milestones"
        : typeof window !== "undefined" && window.innerWidth < 640
          ? "day"
          : "week",
  );

  useEffect(() => {
    if (selectedMilestoneId || initialViewMode === "milestones") {
      setViewMode("milestones");
    }
  }, [initialViewMode, selectedMilestoneId]);
  const [selectedDay, setSelectedDay] = useState<string>(
    () => highlightedDate || today,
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

  useEffect(() => {
    if (highlightedDate) {
      setSelectedDay(highlightedDate);
    }
  }, [highlightedDate]);

  // Position immediately on first paint when opening the Agenda tab (Week mode), and smoothly on subsequent navigation.
  useLayoutEffect(() => {
    if (!isBoardReady || viewMode !== "week") {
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
    viewMode,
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
            evt.recurrence_until,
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
            task.recurrence_until,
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
    if (e.pointerType === "mouse" && e.button !== 0) {
      return;
    }
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest("button, a, input, select, textarea")) {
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

    if (start.locked === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      const isHorizontal = Math.abs(dx) > Math.abs(dy) * 1.15;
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
      const minDx = allowLeft ? -128 : 0;
      const clamped = Math.max(minDx, Math.min(128, dx));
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

    if (Math.abs(activeDx) > 8) {
      markClickSuppressed();
    }
    if (activeDx >= 64) {
      onSwipeRight();
    } else if (activeDx <= -64 && onSwipeLeft) {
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

  const navigateSelectedDay = (nextDayIso: string) => {
    setSelectedDay(nextDayIso);
    setPickerValue(nextDayIso);
    if (
      days.length === 0 ||
      nextDayIso < days[0] ||
      nextDayIso > days[days.length - 1]
    ) {
      onSelectDateWeek(nextDayIso);
    }
  };

  const selectedDayWeekDays = useMemo(() => {
    const weekStart = getWeekStartIso(selectedDay);
    return Array.from({ length: 7 }, (_, idx) => addDaysIsoDate(weekStart, idx));
  }, [selectedDay]);

  const selectedDayColData = dayColumnsData.get(selectedDay) || {
    events: [],
    tasks: [],
  };

  return (
    <div className="space-y-6">
      {/* Integrated Page Header & Toolbar */}
      <header className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-[-0.025em] text-slate-50">
              Agenda & Rotinas
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Compromissos bloqueiam horário na grade · Tarefas ficam na lista
              de entregas
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {googleStatus && (
              <span className="border-hairline bg-well hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs text-slate-400 md:inline-flex">
                <CloudCog className="text-accent h-3.5 w-3.5" />
                Google Calendar:{" "}
                {googleStatus.configured ? "Conectado" : "Pronto"}
              </span>
            )}
            <button
              type="button"
              onClick={() =>
                onOpenNewEvent(
                  viewMode === "day" ? selectedDay : highlightedDate || today,
                )
              }
              className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors"
            >
              <Plus className="h-4 w-4" />
              Nova atividade
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Modo de visualização da agenda"
              className="bg-cover border-edge inline-flex items-center gap-0.5 rounded-lg border p-0.5"
            >
              <button
                type="button"
                onClick={() => setViewMode("day")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  viewMode === "day"
                    ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                    : "border border-transparent text-slate-400 hover:text-slate-100"
                }`}
              >
                <ListTodo className="h-3.5 w-3.5" />
                Dia
              </button>
              <button
                type="button"
                onClick={() => setViewMode("week")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  viewMode === "week"
                    ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                    : "border border-transparent text-slate-400 hover:text-slate-100"
                }`}
              >
                <Columns3 className="h-3.5 w-3.5" />
                Semana
              </button>
              <button
                type="button"
                onClick={() => setViewMode("milestones")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  viewMode === "milestones"
                    ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                    : "border border-transparent text-slate-400 hover:text-slate-100"
                }`}
              >
                <Flag className="h-3.5 w-3.5" />
                Marcos
                {milestones.length > 0 && (
                  <span className="font-mono text-[10px] opacity-80">
                    ({milestones.length})
                  </span>
                )}
              </button>
            </div>

            <div className="bg-cover border-edge inline-flex items-center gap-0.5 rounded-lg border p-0.5">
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
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    itemFilter === f.id
                      ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                      : "border border-transparent text-slate-400 hover:text-slate-100"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      {/* Range / Day Header & Controls (hidden in Marcos mode) */}
      {viewMode !== "milestones" && (
      <div className="border-hairline relative flex flex-wrap items-center justify-between gap-3 border-y py-2.5">
        {viewMode === "day" ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigateSelectedDay(addDaysIsoDate(selectedDay, -1))}
                aria-label="Dia anterior"
                title="Dia anterior"
                className="border-edge bg-well hover:bg-hover rounded-lg border p-2 text-slate-300 transition-colors hover:text-slate-50"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setPickerValue(selectedDay);
                  setPickerOpen((prev) => !prev);
                  window.setTimeout(() => datePickerRef.current?.focus(), 40);
                }}
                className="hover:border-accent/60 border-edge bg-well inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 font-mono text-xs font-semibold text-slate-100 transition-colors sm:text-sm"
                title="Selecionar uma data"
              >
                <Calendar className="text-accent h-4 w-4" />
                <span className="tabular-nums">{formatDateBR(selectedDay)}</span>
                {selectedDay === today && (
                  <span className="rounded border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-emerald-300">
                    Hoje
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => navigateSelectedDay(addDaysIsoDate(selectedDay, 1))}
                aria-label="Próximo dia"
                title="Próximo dia"
                className="border-edge bg-well hover:bg-hover rounded-lg border p-2 text-slate-300 transition-colors hover:text-slate-50"
              >
                <ChevronRight className="h-4 w-4" />
              </button>

              {selectedDay !== today && (
                <button
                  type="button"
                  onClick={() => navigateSelectedDay(today)}
                  className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Ir para hoje
                </button>
              )}
            </div>

            <p className="text-xs text-slate-500">
              Arraste p/ direita (concluir) ou p/ esquerda (reagendar)
            </p>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onShiftWeek(-7)}
                aria-label="Semana anterior"
                title="Semana anterior"
                className="border-edge bg-well hover:bg-hover rounded-lg border p-2 text-slate-300 transition-colors hover:text-slate-50"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setPickerOpen((prev) => !prev);
                  window.setTimeout(() => datePickerRef.current?.focus(), 40);
                }}
                className="hover:border-accent/60 border-edge bg-well inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold text-slate-100 transition-colors sm:text-sm"
                title="Clique para selecionar uma data e exibir a semana"
              >
                <Calendar className="text-accent h-4 w-4" />
                <span>
                  {formatWeekRangeLabel(visibleRange.start, visibleRange.end)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onShiftWeek(7)}
                aria-label="Próxima semana"
                title="Próxima semana"
                className="border-edge bg-well hover:bg-hover rounded-lg border p-2 text-slate-300 transition-colors hover:text-slate-50"
              >
                <ChevronRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={handleResetCurrentWeekClick}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  isViewingCurrentWeek
                    ? "border-edge bg-well border text-slate-400 hover:text-slate-100"
                    : "bg-brand hover:bg-brand-hover text-brand-fg font-bold"
                }`}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Semana atual
              </button>
            </div>

            <p className="text-xs text-slate-500">
              Arraste entre colunas para mudar de dia · Ações rápidas em 1 clique
            </p>
          </>
        )}

        {pickerOpen && (
          <div className="corvo-surface-enter border-edge bg-panel absolute top-full left-0 z-40 mt-2 w-72 rounded-xl border p-3.5 shadow-[0_18px_40px_rgba(0,0,0,0.4)]">
            <label className="mb-1.5 block text-xs font-semibold text-slate-200">
              Ir para data:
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
                    setSelectedDay(val);
                    onSelectDateWeek(val);
                    setPickerOpen(false);
                  }
                }}
                className="focus:border-accent border-edge bg-well flex-1 rounded-lg border px-3 py-2 font-mono text-xs text-slate-100 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="border-edge hover:bg-hover rounded-lg border px-3 py-2 text-xs font-semibold text-slate-300"
              >
                Fechar
              </button>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Main Agenda Surface: Milestones, Vertical Day List, OR Weekly Kanban */}
      {viewMode === "milestones" ? (
        <MilestonesView
          milestones={milestones}
          loading={loading}
          selectedMilestoneId={selectedMilestoneId}
          onSelectMilestone={onSelectMilestone}
          onOpenNewMilestone={onOpenNewMilestone}
          onEditMilestone={onEditMilestone}
          onTogglePinMilestone={onTogglePinMilestone}
          onDeleteMilestone={onDeleteMilestone}
          onRefreshAll={onRefreshAgenda}
          onToggleTaskDone={async (task) => {
            await onToggleTaskDone(task);
          }}
          onDeleteTask={onDeleteTask}
          onPlanWithAI={onPlanMilestoneWithAI}
        />
      ) : loading && events.length === 0 && tasks.length === 0 ? (
        <div className="border-hairline bg-well flex items-center justify-center rounded-2xl border py-16">
          <div className="border-t-accent h-7 w-7 animate-spin rounded-full border-2 border-slate-700" />
        </div>
      ) : viewMode === "day" ? (
        <div className="space-y-3">
          {/* 7-day quick strip */}
          <div className="grid grid-cols-7 gap-1.5">
            {selectedDayWeekDays.map((dayIso) => {
              const { weekdayShort, dayMonth } = formatKanbanDayHeader(dayIso);
              const isDaySelected = dayIso === selectedDay;
              const isDayToday = dayIso === today;
              const dayItems = dayColumnsData.get(dayIso);
              const dayTotal =
                (dayItems?.events.length ?? 0) + (dayItems?.tasks.length ?? 0);
              return (
                <button
                  key={dayIso}
                  type="button"
                  onClick={() => navigateSelectedDay(dayIso)}
                  className={`flex flex-col items-center justify-center rounded-lg px-1 py-2 text-center transition-colors ${
                    isDaySelected
                      ? "bg-brand text-brand-fg font-bold"
                      : isDayToday
                        ? "border-edge bg-panel text-accent hover:bg-hover border"
                        : "hover:bg-hover text-slate-300"
                  }`}
                >
                  <span className="text-[10px] uppercase opacity-80">
                    {weekdayShort}
                  </span>
                  <span className="mt-0.5 text-xs font-bold tabular-nums">
                    {dayMonth.slice(0, 2)}
                  </span>
                  <span
                    className={`mt-1 h-1.5 w-1.5 rounded-full ${
                      dayTotal === 0
                        ? "bg-transparent"
                        : isDaySelected
                          ? "bg-current opacity-85"
                          : "bg-accent"
                    }`}
                  />
                </button>
              );
            })}
          </div>

          {/* Full-width vertical list with reliable Touch + Mouse Swipe AND 1-click buttons */}
          <div className="divide-hairline border-hairline divide-y border-y">
            {selectedDayColData.events.length === 0 &&
            selectedDayColData.tasks.length === 0 ? (
              <div className="border-hairline flex flex-col items-center justify-center rounded-xl border border-dashed py-10 text-center">
                <p className="text-sm font-medium text-slate-300">
                  Dia livre em {formatDateBR(selectedDay)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Adicione um compromisso ou tarefa para esta data.
                </p>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenNewEvent(selectedDay)}
                    className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Nova atividade
                  </button>
                </div>
              </div>
            ) : (
              <>
                {selectedDayColData.events.length > 0 &&
                  selectedDayColData.tasks.length > 0 && (
                    <div className="bg-well/50 flex items-center justify-between px-3 py-1.5">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                        <CalendarClock className="h-3.5 w-3.5 text-sky-400" />
                        Horários marcados ({selectedDayColData.events.length})
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Bloqueiam janela na grade
                      </span>
                    </div>
                  )}
                {selectedDayColData.events.map((evt) => {
                  const isDone = evt.status === "completed";
                  const isNotDone = evt.status === "not_done";
                  const isResolved = isDone || isNotDone;
                  const effectiveTimes = getEffectiveEventTimesForDay(
                    evt,
                    selectedDay,
                  );
                  const occDate = evt.original_occurrence_date || selectedDay;
                  const cardKey = `day-${selectedDay}-evt-${evt.id}`;
                  const activeDx =
                    swipeState?.cardKey === cardKey ? swipeState.dx : 0;
                  const wasRescheduled = Boolean(
                    evt.parent_event_id &&
                      evt.original_occurrence_date &&
                      evt.original_occurrence_date !== selectedDay,
                  );

                  return (
                    <div
                      key={cardKey}
                      className="relative overflow-hidden"
                    >
                      {activeDx !== 0 && (
                        <div
                          className={`pointer-events-none absolute inset-0 flex items-center gap-1.5 px-4 text-xs font-bold ${
                            activeDx > 0
                              ? "justify-start bg-emerald-500/25 text-emerald-200"
                              : "justify-end bg-amber-500/25 text-amber-200"
                          }`}
                        >
                          {activeDx > 0 ? (
                            <>
                              <Check className="h-4 w-4" />
                              <span>{isResolved ? "Reabrir" : "Concluir"}</span>
                            </>
                          ) : (
                            <>
                              <span>Reagendar</span>
                              <RotateCw className="h-4 w-4" />
                            </>
                          )}
                        </div>
                      )}

                      <div
                        onPointerDown={(e) => handleCardPointerDown(e, cardKey)}
                        onPointerMove={(e) =>
                          handleCardPointerMove(e, cardKey, !isResolved)
                        }
                        onPointerUp={(e) =>
                          handleCardPointerUp(
                            e,
                            cardKey,
                            () =>
                              isNotDone
                                ? onToggleEventNotDone(evt, occDate)
                                : onToggleEventDone(evt, occDate),
                            !isResolved
                              ? () =>
                                  setRescheduleTarget({
                                    event: evt,
                                    occurrenceDate: occDate,
                                  })
                              : undefined,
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
                                userSelect: "none",
                              }
                            : {}),
                        }}
                        className={`bg-sheet relative flex cursor-pointer items-center justify-between gap-3 px-2 py-3 select-none ${
                          activeDx === 0 ? "transition" : "transition-colors"
                        } ${
                          isDone
                            ? "opacity-60"
                            : isNotDone
                              ? "opacity-75"
                              : "hover:bg-hover"
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isNotDone) {
                                onToggleEventNotDone(evt, occDate);
                              } else {
                                onToggleEventDone(evt, occDate);
                              }
                            }}
                            aria-label={
                              isResolved
                                ? `Reabrir ${evt.title}`
                                : `Concluir ${evt.title}`
                            }
                            className="mt-0.5 shrink-0 rounded-lg p-1 text-sky-400 hover:bg-slate-800 hover:text-sky-300"
                          >
                            {isDone ? (
                              <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                            ) : isNotDone ? (
                              <XCircle className="h-5 w-5 text-rose-400" />
                            ) : (
                              <Circle className="h-5 w-5" />
                            )}
                          </button>

                          <div className="min-w-0 flex-1">
                            <p
                              className={`truncate text-sm font-semibold ${
                                isDone
                                  ? "text-slate-400 line-through"
                                  : isNotDone
                                    ? "text-slate-400 line-through decoration-rose-400/60"
                                    : "text-slate-100"
                              }`}
                            >
                              {evt.title}
                            </p>

                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                              <span className="inline-flex items-center gap-1 font-medium text-sky-300 tabular-nums">
                                <CalendarClock className="h-3.5 w-3.5" />
                                {evt.all_day
                                  ? "Dia inteiro"
                                  : `${effectiveTimes.startTime}–${effectiveTimes.endTime}`}
                              </span>
                              {isNotDone && (
                                <span className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-rose-400">
                                  Não cumprido
                                </span>
                              )}
                              {wasRescheduled && evt.original_occurrence_date && (
                                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                                  De{" "}
                                  {formatDateBR(
                                    evt.original_occurrence_date,
                                  ).slice(0, 5)}
                                </span>
                              )}
                              {!wasRescheduled && effectiveTimes.isException && (
                                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                                  Horário ajustado
                                </span>
                              )}
                              {evt.is_routine && (
                                <span className="inline-flex items-center gap-1 rounded bg-slate-800/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                                  <Repeat className="h-2.5 w-2.5" />
                                  {evt.parent_event_id
                                    ? "Instância"
                                    : formatRecurrenceSummary(
                                        evt.recurrence_pattern,
                                        evt.recurrence_weekdays,
                                      )}
                                </span>
                              )}
                              {evt.location && (
                                <span className="inline-flex items-center gap-1 truncate">
                                  <MapPin className="h-3 w-3 shrink-0" />
                                  <span className="truncate">{evt.location}</span>
                                </span>
                              )}
                            </div>

                            {evt.description && (
                              <p className="mt-1 line-clamp-2 text-xs text-slate-400">
                                {evt.description}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {!isResolved && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleEventNotDone(evt, occDate);
                                }}
                                title="Marcar como não cumprido"
                                aria-label={`Marcar ${evt.title} como não cumprido`}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-400 transition-colors hover:bg-rose-500/20"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Não cumpri</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setRescheduleTarget({
                                    event: evt,
                                    occurrenceDate: occDate,
                                  });
                                }}
                                title="Reagendar compromisso"
                                aria-label={`Reagendar ${evt.title}`}
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/20"
                              >
                                <RotateCw className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Reagendar</span>
                              </button>
                            </>
                          )}
                          {isNotDone && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleEventNotDone(evt, occDate);
                              }}
                              title="Reabrir compromisso"
                              aria-label={`Reabrir ${evt.title}`}
                              className="border-edge bg-panel hover:bg-hover inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span className="hidden sm:inline">Reabrir</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {selectedDayColData.events.length > 0 &&
                  selectedDayColData.tasks.length > 0 && (
                    <div className="bg-well/50 flex items-center justify-between px-3 py-1.5">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                        <ListTodo className="h-3.5 w-3.5 text-amber-400" />
                        Tarefas do dia ({selectedDayColData.tasks.length})
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Entregáveis sem bloco fixo
                      </span>
                    </div>
                  )}

                {selectedDayColData.tasks.map((task) => {
                  const isDone = task.status === "done";
                  const isNotDone = task.status === "not_done";
                  const isResolved = isDone || isNotDone;
                  const isOverdue =
                    !isResolved && Boolean(task.due_on && task.due_on < today);
                  const badge = PRIORITY_STYLES[task.priority];
                  const effectiveTaskTime = getEffectiveTaskTimeForDay(
                    task,
                    selectedDay,
                  );
                  const occDate = task.original_occurrence_date || selectedDay;
                  const cardKey = `day-${selectedDay}-task-${task.id}`;
                  const activeDx =
                    swipeState?.cardKey === cardKey ? swipeState.dx : 0;

                  return (
                    <div
                      key={cardKey}
                      className="relative overflow-hidden"
                    >
                      {activeDx > 0 && (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-start gap-1.5 bg-emerald-500/25 px-4 text-xs font-bold text-emerald-200">
                          <Check className="h-4 w-4" />
                          <span>{isResolved ? "Reabrir" : "Concluir"}</span>
                        </div>
                      )}

                      <div
                        onPointerDown={(e) => handleCardPointerDown(e, cardKey)}
                        onPointerMove={(e) =>
                          handleCardPointerMove(e, cardKey, false)
                        }
                        onPointerUp={(e) =>
                          handleCardPointerUp(e, cardKey, () =>
                            isNotDone
                              ? onToggleTaskNotDone(task, occDate)
                              : onToggleTaskDone(task, occDate),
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
                                userSelect: "none",
                              }
                            : {}),
                        }}
                        className={`bg-sheet relative flex cursor-pointer items-center justify-between gap-3 px-2 py-3 select-none ${
                          activeDx === 0 ? "transition" : "transition-colors"
                        } ${
                          isDone
                            ? "opacity-60"
                            : isNotDone
                              ? "opacity-75"
                              : "hover:bg-hover"
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isNotDone) {
                                onToggleTaskNotDone(task, occDate);
                              } else {
                                onToggleTaskDone(task, occDate);
                              }
                            }}
                            aria-label={
                              isResolved
                                ? `Reabrir tarefa ${task.title}`
                                : `Concluir tarefa ${task.title}`
                            }
                            className="mt-0.5 shrink-0 rounded-lg p-1 text-amber-400 hover:bg-slate-800 hover:text-amber-300"
                          >
                            {isDone ? (
                              <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                            ) : isNotDone ? (
                              <XCircle className="h-5 w-5 text-rose-400" />
                            ) : (
                              <Circle className="h-5 w-5" />
                            )}
                          </button>

                          <div className="min-w-0 flex-1">
                            <p
                              className={`truncate text-sm font-semibold ${
                                isDone
                                  ? "text-slate-400 line-through"
                                  : isNotDone
                                    ? "text-slate-400 line-through decoration-rose-400/60"
                                    : "text-slate-100"
                              }`}
                            >
                              {task.title}
                            </p>

                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              {isNotDone && (
                                <span className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-rose-400">
                                  Não cumprida
                                </span>
                              )}
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                              {task.is_routine && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-slate-800/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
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
                                <span className="text-xs text-slate-400 tabular-nums">
                                  {effectiveTaskTime.dueTime}
                                </span>
                              )}
                            </div>

                            {task.notes && (
                              <p className="mt-1 line-clamp-2 text-xs text-slate-400">
                                {task.notes}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {!isResolved && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleTaskNotDone(task, occDate);
                              }}
                              title="Marcar tarefa como não cumprida"
                              aria-label={`Marcar tarefa ${task.title} como não cumprida`}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-400 transition-colors hover:bg-rose-500/20"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              <span className="hidden sm:inline">Não cumpri</span>
                            </button>
                          )}
                          {isNotDone && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleTaskNotDone(task, occDate);
                              }}
                              title="Reabrir tarefa"
                              aria-label={`Reabrir tarefa ${task.title}`}
                              className="border-edge bg-panel hover:bg-hover inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span className="hidden sm:inline">Reabrir</span>
                            </button>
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
                className={`flex min-h-[340px] w-[250px] shrink-0 snap-start flex-col rounded-xl border transition-colors ${
                  isDropTarget
                    ? "border-accent bg-hover ring-accent/40 ring-1"
                    : isToday
                      ? "border-accent/55 bg-panel"
                      : isSelected
                        ? "border-accent/45 bg-panel"
                        : "border-hairline bg-well"
                }`}
              >
                {/* Day Column Header */}
                <div className="border-hairline flex items-center justify-between border-b px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-xs font-bold uppercase ${
                        isToday ? "text-accent" : "text-slate-200"
                      }`}
                    >
                      {weekdayShort}
                    </span>
                    <span className="font-mono text-xs text-slate-400 tabular-nums">
                      {dayMonth}
                    </span>
                    {isToday && (
                      <span className="bg-brand text-brand-fg rounded px-1.5 py-0.5 text-[10px] font-bold">
                        Hoje
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {totalItems > 0 && (
                      <span className="bg-tag text-tag-fg rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums">
                        {totalItems}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenNewEvent(dayIso)}
                      title={`Novo evento em ${formatDateBR(dayIso)}`}
                      aria-label={`Novo evento em ${formatDateBR(dayIso)}`}
                      className="hover:text-accent hover:bg-hover rounded-md p-1 text-slate-400 transition-colors"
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
                        const isNotDone = evt.status === "not_done";
                        const isResolved = isDone || isNotDone;
                        const effectiveTimes = getEffectiveEventTimesForDay(
                          evt,
                          dayIso,
                        );
                        const occDate = evt.original_occurrence_date || dayIso;
                        const cardKey = `${dayIso}-evt-${evt.id}`;
                        const wasRescheduled = Boolean(
                          evt.parent_event_id &&
                            evt.original_occurrence_date &&
                            evt.original_occurrence_date !== dayIso,
                        );
                        return (
                          <div
                            key={cardKey}
                            draggable
                            onDragStart={(e) =>
                              handleDragStart(e, {
                                kind: "event",
                                id: evt.id,
                                occurrenceDate: occDate,
                              })
                            }
                            onDragEnd={handleDragEnd}
                            onClick={() => onEditEvent(evt, occDate)}
                            className={`group relative cursor-pointer rounded-lg border p-2.5 transition-colors ${
                              isDone
                                ? "border-hairline bg-well/70 opacity-65"
                                : isNotDone
                                  ? "border-rose-500/25 bg-rose-500/[0.04] opacity-80"
                                  : "border-edge bg-panel hover:border-accent/60"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-1.5">
                              <div className="flex min-w-0 items-start gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (isNotDone) {
                                      onToggleEventNotDone(evt, occDate);
                                    } else {
                                      onToggleEventDone(evt, occDate);
                                    }
                                  }}
                                  title={isResolved ? "Reabrir" : "Concluir"}
                                  aria-label={`Alternar status de ${evt.title}`}
                                  className="mt-0.5 shrink-0 rounded p-0.5 text-sky-400 hover:bg-slate-800 hover:text-sky-300"
                                >
                                  {isDone ? (
                                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                                  ) : isNotDone ? (
                                    <XCircle className="h-4 w-4 text-rose-400" />
                                  ) : (
                                    <Circle className="h-4 w-4" />
                                  )}
                                </button>
                                <p
                                  className={`line-clamp-2 text-xs font-semibold ${
                                    isDone
                                      ? "text-slate-400 line-through"
                                      : isNotDone
                                        ? "text-slate-400 line-through decoration-rose-400/60"
                                        : "text-slate-100"
                                  }`}
                                >
                                  {evt.title}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-0.5">
                                {!isResolved && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onToggleEventNotDone(evt, occDate);
                                      }}
                                      title="Marcar como não cumprido"
                                      aria-label={`Marcar ${evt.title} como não cumprido`}
                                      className="rounded-md border border-rose-500/30 bg-rose-500/10 p-1 text-rose-400 transition-colors hover:bg-rose-500/25"
                                    >
                                      <XCircle className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setRescheduleTarget({
                                          event: evt,
                                          occurrenceDate: occDate,
                                        });
                                      }}
                                      title="Reagendar em 1 clique"
                                      aria-label={`Reagendar ${evt.title}`}
                                      className="rounded-md border border-amber-500/30 bg-amber-500/10 p-1 text-amber-300 transition-colors hover:bg-amber-500/25"
                                    >
                                      <RotateCw className="h-3 w-3" />
                                    </button>
                                  </>
                                )}
                                <GripVertical className="h-3.5 w-3.5 text-slate-500 opacity-60 group-hover:opacity-100" />
                              </div>
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-sky-200/80">
                              <span className="inline-flex items-center gap-1 tabular-nums">
                                <CalendarClock className="h-3 w-3" />
                                {evt.all_day
                                  ? "Dia inteiro"
                                  : `${effectiveTimes.startTime}–${effectiveTimes.endTime}`}
                              </span>
                              {isNotDone && (
                                <span className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-rose-400">
                                  Não cumprido
                                </span>
                              )}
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
                                <span className="inline-flex items-center gap-0.5 rounded bg-slate-800/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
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
                        );
                      })}

                      {colData.tasks.map((task) => {
                        const isDone = task.status === "done";
                        const isNotDone = task.status === "not_done";
                        const isResolved = isDone || isNotDone;
                        const isOverdue =
                          !isResolved &&
                          Boolean(task.due_on && task.due_on < today);
                        const badge = PRIORITY_STYLES[task.priority];
                        const effectiveTaskTime = getEffectiveTaskTimeForDay(
                          task,
                          dayIso,
                        );
                        const occDate = task.original_occurrence_date || dayIso;
                        const cardKey = `${dayIso}-task-${task.id}`;

                        return (
                          <div
                            key={cardKey}
                            draggable
                            onDragStart={(e) =>
                              handleDragStart(e, {
                                kind: "task",
                                id: task.id,
                                occurrenceDate: occDate,
                              })
                            }
                            onDragEnd={handleDragEnd}
                            onClick={() => onEditTask(task, occDate)}
                            className={`group relative cursor-pointer rounded-xl border p-2.5 transition-colors ${
                              isDone
                                ? "border-hairline bg-well/60 opacity-70"
                                : isNotDone
                                  ? "border-rose-500/25 bg-rose-500/[0.04] opacity-80"
                                  : "border-edge bg-panel hover:border-accent/60"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-1.5">
                              <div className="flex min-w-0 items-start gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (isNotDone) {
                                      onToggleTaskNotDone(task, occDate);
                                    } else {
                                      onToggleTaskDone(task, occDate);
                                    }
                                  }}
                                  title={isResolved ? "Reabrir" : "Concluir"}
                                  aria-label={`Alternar status de ${task.title}`}
                                  className="mt-0.5 shrink-0 rounded p-0.5 text-amber-400 hover:bg-slate-800 hover:text-amber-300"
                                >
                                  {isDone ? (
                                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                                  ) : isNotDone ? (
                                    <XCircle className="h-4 w-4 text-rose-400" />
                                  ) : (
                                    <Circle className="h-4 w-4" />
                                  )}
                                </button>
                                <p
                                  className={`line-clamp-2 text-xs font-semibold ${
                                    isDone
                                      ? "text-slate-400 line-through"
                                      : isNotDone
                                        ? "text-slate-400 line-through decoration-rose-400/60"
                                        : "text-slate-100"
                                  }`}
                                >
                                  {task.title}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-0.5">
                                {!isResolved && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onToggleTaskNotDone(task, occDate);
                                    }}
                                    title="Marcar tarefa como não cumprida"
                                    aria-label={`Marcar tarefa ${task.title} como não cumprida`}
                                    className="rounded-md border border-rose-500/30 bg-rose-500/10 p-1 text-rose-400 transition-colors hover:bg-rose-500/25"
                                  >
                                    <XCircle className="h-3 w-3" />
                                  </button>
                                )}
                                <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-500 opacity-60 group-hover:opacity-100" />
                              </div>
                            </div>

                            {task.notes && (
                              <p className="mt-1 line-clamp-2 text-[10px] text-slate-400">
                                {task.notes}
                              </p>
                            )}

                            <div className="mt-1.5 flex flex-wrap items-center gap-1">
                              {isNotDone && (
                                <span className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-rose-400">
                                  Não cumprida
                                </span>
                              )}
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                              {task.is_routine && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-slate-800/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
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
                                  className={`text-[10px] tabular-nums ${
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

      {/* Open Unscheduled Tasks & Backlog Section (No Outer Nested Card Box) */}
      <section className="border-hairline space-y-3.5 border-t pt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <Inbox className="text-accent h-4 w-4" />
            <h2 className="text-sm font-semibold text-slate-200">
              Atividades sem data ({unscheduledTasks.length})
            </h2>
            {staleUnscheduledTasks.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/12 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
                <AlertTriangle className="h-3 w-3" />
                {staleUnscheduledTasks.length} parada(s) há +7 dias
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpenNewTask("")}
            className="border-edge bg-panel hover:bg-hover inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors"
          >
            <Plus className="text-accent h-3.5 w-3.5" />
            Nova sem data
          </button>
        </div>

        {staleUnscheduledTasks.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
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
                className="rounded-lg bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/30"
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
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  backlogFilter === opt.id
                    ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                    : "hover:bg-hover border border-transparent text-slate-400 hover:text-slate-100"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500">
            Arraste para o Kanban acima ou clique para definir data
          </span>
        </div>

        {visibleBacklogTasks.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            {unscheduledTasks.length === 0
              ? "Nenhuma atividade sem data no momento. Use 'Nova sem data' para registrar pendências."
              : "Nenhuma atividade sem data corresponde a este filtro."}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleBacklogTasks.map((task) => {
              const isDone = task.status === "done";
              const isNotDone = task.status === "not_done";
              const isResolved = isDone || isNotDone;
              const ageDays = daysSinceCreated(task.created_at);
              const isStale = !isResolved && ageDays >= 7;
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
                  className={`group flex cursor-pointer flex-col justify-between gap-2.5 rounded-xl border p-3 transition-colors ${
                    isDone
                      ? "border-hairline bg-well/65 opacity-65"
                      : isNotDone
                        ? "border-rose-500/25 bg-rose-500/[0.04] opacity-80"
                        : isStale
                          ? "border-rose-500/35 bg-rose-500/5 hover:border-rose-400/60"
                          : "border-edge bg-panel hover:border-accent/60"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isNotDone) {
                            onToggleTaskNotDone(task);
                          } else {
                            onToggleTaskDone(task);
                          }
                        }}
                        aria-label={`Alternar status de ${task.title}`}
                        className="hover:text-accent mt-0.5 shrink-0 text-slate-400"
                      >
                        {isDone ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        ) : isNotDone ? (
                          <XCircle className="h-4 w-4 text-rose-400" />
                        ) : (
                          <Circle className="h-4 w-4" />
                        )}
                      </button>
                      <div className="min-w-0">
                        <p
                          className={`text-xs font-semibold ${
                            isDone
                              ? "text-slate-500 line-through"
                              : isNotDone
                                ? "text-slate-400 line-through decoration-rose-400/60"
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
                    <div className="flex shrink-0 items-center gap-1">
                      {!isResolved && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleTaskNotDone(task);
                          }}
                          title="Marcar como não cumprida"
                          aria-label={`Marcar ${task.title} como não cumprida`}
                          className="rounded-md border border-rose-500/30 bg-rose-500/10 p-1 text-rose-400 transition-colors hover:bg-rose-500/25"
                        >
                          <XCircle className="h-3 w-3" />
                        </button>
                      )}
                      <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-600 opacity-70 group-hover:opacity-100" />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1">
                      {isNotDone && (
                        <span className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-rose-400">
                          Não cumprida
                        </span>
                      )}
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                      {isStale ? (
                        <span className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-300 tabular-nums">
                          <Clock className="h-2.5 w-2.5" />
                          Há {ageDays}d
                        </span>
                      ) : (
                        !isResolved && (
                          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                            {ageDays === 0 ? "Hoje" : `Há ${ageDays}d`}
                          </span>
                        )
                      )}
                      {task.is_routine && (
                        <Repeat className="text-accent h-3 w-3" />
                      )}
                    </div>

                    {!isResolved && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onMoveTaskToDay(task, today);
                        }}
                        className="border-tag-edge bg-tag text-tag-fg hover:border-accent/55 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors hover:text-slate-50"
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
