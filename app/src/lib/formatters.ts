import type {
  AgendaEvent,
  RecurrencePattern,
  Task,
  WeekdayKey,
} from "../types/agenda";

export const WEEKDAY_KEYS: WeekdayKey[] = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
];

export const WEEKDAY_SHORT_LABELS: Record<WeekdayKey, string> = {
  mon: "Seg",
  tue: "Ter",
  wed: "Qua",
  thu: "Qui",
  fri: "Sex",
  sat: "Sáb",
  sun: "Dom",
};

const JS_DAY_TO_WEEKDAY_KEY: WeekdayKey[] = [
  "sun",
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
];

const brlFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const monthYearFormatter = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
});

const WEEKDAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export function toNumericAmount(value: string | number): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatCurrencyBRL(value: string | number): string {
  return brlFormatter.format(toNumericAmount(value));
}

export function formatDateBR(isoDate: string): string {
  const parts = isoDate.split("T")[0]?.split("-");
  if (!parts || parts.length !== 3) {
    return isoDate;
  }
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatShortDateNoPad(isoDate: string): string {
  const [year, month, day] = isoDate.split("T")[0].split("-").map(Number);
  if (!year || !month || !day) {
    return isoDate;
  }
  return `${day}/${month}/${String(year).slice(-2)}`;
}

export function formatWeekRangeLabel(startIso: string, endIso: string): string {
  return `${formatShortDateNoPad(startIso)} - ${formatShortDateNoPad(endIso)}`;
}

export function formatTimeBR(isoDateTime: string): string {
  const parsed = new Date(isoDateTime);
  if (Number.isNaN(parsed.getTime())) {
    return isoDateTime;
  }
  return parsed.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatEventWhenBR(
  startsAt: string,
  endsAt: string,
  allDay: boolean,
): string {
  const startDate = new Date(startsAt);
  const endDate = new Date(endsAt);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return startsAt;
  }
  const datePart = startDate.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
  });
  if (allDay) {
    return `${datePart} • Dia inteiro`;
  }
  return `${datePart} • ${formatTimeBR(startsAt)} – ${formatTimeBR(endsAt)}`;
}

export function formatMonthYearBR(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) {
    return isoDate;
  }
  return monthYearFormatter.format(new Date(year, month - 1, day));
}

export function parseIsoDateLocal(isoDate: string): Date {
  const [year, month, day] = isoDate.split("T")[0].split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function toIsoDateLocal(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayIsoDate(): string {
  return toIsoDateLocal(new Date());
}

export function addDaysIsoDate(isoDate: string, days: number): string {
  const dt = parseIsoDateLocal(isoDate);
  dt.setDate(dt.getDate() + days);
  return toIsoDateLocal(dt);
}

export function getWeekStartIso(isoDate: string): string {
  const dt = parseIsoDateLocal(isoDate);
  const dayOfWeek = dt.getDay(); // 0=Sun, 1=Mon, ...
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  dt.setDate(dt.getDate() + diffToMonday);
  return toIsoDateLocal(dt);
}

export function formatKanbanDayHeader(isoDate: string): {
  weekdayShort: string;
  dayMonth: string;
} {
  const dt = parseIsoDateLocal(isoDate);
  return {
    weekdayShort: WEEKDAYS_SHORT[dt.getDay()],
    dayMonth: `${dt.getDate()}/${dt.getMonth() + 1}`,
  };
}

export function localIsoDateFromDateTime(isoDateTime: string): string {
  const dt = new Date(isoDateTime);
  if (Number.isNaN(dt.getTime())) {
    return isoDateTime.split("T")[0] || todayIsoDate();
  }
  return toIsoDateLocal(dt);
}

export function shiftEventRangeToTargetDay(
  startsAtIso: string,
  endsAtIso: string,
  targetIsoDate: string,
): { starts_at: string; ends_at: string } {
  const start = new Date(startsAtIso);
  const end = new Date(endsAtIso);
  const durationMs = Math.max(0, end.getTime() - start.getTime());
  const target = parseIsoDateLocal(targetIsoDate);
  target.setHours(start.getHours(), start.getMinutes(), start.getSeconds(), 0);
  const nextEnd = new Date(target.getTime() + durationMs);
  return {
    starts_at: target.toISOString(),
    ends_at: nextEnd.toISOString(),
  };
}

export function getWeekdayKeyFromIsoDate(isoDate: string): WeekdayKey {
  const dt = parseIsoDateLocal(isoDate);
  return JS_DAY_TO_WEEKDAY_KEY[dt.getDay()];
}

export function getAllowedExceptionWeekdays(
  pattern: RecurrencePattern,
  recurrenceWeekdays: WeekdayKey[] = [],
): WeekdayKey[] {
  if (pattern === "daily") {
    return [...WEEKDAY_KEYS];
  }
  if (pattern === "weekdays") {
    return ["mon", "tue", "wed", "thu", "fri"];
  }
  if (pattern === "custom_weekly") {
    return WEEKDAY_KEYS.filter((day) => recurrenceWeekdays.includes(day));
  }
  return [];
}

export function formatRecurrenceSummary(
  pattern: RecurrencePattern,
  recurrenceWeekdays: WeekdayKey[] = [],
): string {
  if (pattern === "none") {
    return "Rotina";
  }
  if (pattern === "daily") {
    return "Diária";
  }
  if (pattern === "weekdays") {
    return "Seg–Sex";
  }
  if (pattern === "weekly") {
    return "Semanal";
  }
  if (pattern === "monthly") {
    return "Mensal";
  }
  if (pattern === "custom_weekly") {
    const ordered = WEEKDAY_KEYS.filter((d) => recurrenceWeekdays.includes(d));
    return ordered.length > 0
      ? ordered.map((d) => WEEKDAY_SHORT_LABELS[d]).join(", ")
      : "Dias específicos";
  }
  return "Rotina";
}

export function doesItemOccurOnDate(
  anchorIsoDate: string,
  pattern: RecurrencePattern,
  targetIsoDate: string,
  recurrenceWeekdays: WeekdayKey[] = [],
): boolean {
  if (targetIsoDate < anchorIsoDate) {
    return false;
  }
  if (pattern === "none") {
    return targetIsoDate === anchorIsoDate;
  }
  if (pattern === "daily") {
    return true;
  }
  const anchor = parseIsoDateLocal(anchorIsoDate);
  const target = parseIsoDateLocal(targetIsoDate);
  if (pattern === "weekdays") {
    const day = target.getDay();
    return day >= 1 && day <= 5;
  }
  if (pattern === "weekly") {
    return target.getDay() === anchor.getDay();
  }
  if (pattern === "custom_weekly") {
    const targetKey = JS_DAY_TO_WEEKDAY_KEY[target.getDay()];
    return recurrenceWeekdays.includes(targetKey);
  }
  if (pattern === "monthly") {
    return target.getDate() === anchor.getDate();
  }
  return false;
}

export function getEffectiveEventTimesForDay(
  event: AgendaEvent,
  targetIsoDate: string,
): { startTime: string; endTime: string; isException: boolean } {
  const defaultStart = formatTimeBR(event.starts_at);
  const defaultEnd = formatTimeBR(event.ends_at);
  if (event.all_day || event.recurrence_pattern === "none") {
    return { startTime: defaultStart, endTime: defaultEnd, isException: false };
  }
  const dayKey = getWeekdayKeyFromIsoDate(targetIsoDate);
  const exc = event.recurrence_exceptions?.[dayKey];
  if (!exc) {
    return { startTime: defaultStart, endTime: defaultEnd, isException: false };
  }
  return {
    startTime: exc.start_time,
    endTime: exc.end_time,
    isException: true,
  };
}

export function getEffectiveTaskTimeForDay(
  task: Task,
  targetIsoDate: string,
): { dueTime: string | null; isException: boolean } {
  const defaultTime = task.due_time ? task.due_time.slice(0, 5) : null;
  if (task.recurrence_pattern === "none") {
    return { dueTime: defaultTime, isException: false };
  }
  const dayKey = getWeekdayKeyFromIsoDate(targetIsoDate);
  const exc = task.recurrence_exceptions?.[dayKey];
  if (!exc) {
    return { dueTime: defaultTime, isException: false };
  }
  return { dueTime: exc.due_time, isException: true };
}

export interface ResolvedEventOccurrence {
  event: AgendaEvent;
  originalDate: string;
  startTime: string;
  endTime: string;
  isException: boolean;
  rescheduledFrom: string | null;
}

export function resolveEventOccurrenceForDay(
  event: AgendaEvent,
  targetIsoDate: string,
): ResolvedEventOccurrence | null {
  const startIso = localIsoDateFromDateTime(event.starts_at);
  const endIso = localIsoDateFromDateTime(event.ends_at);
  const defaultStart = formatTimeBR(event.starts_at);
  const defaultEnd = formatTimeBR(event.ends_at);

  if (event.recurrence_pattern === "none") {
    if (targetIsoDate >= startIso && targetIsoDate <= endIso) {
      return {
        event,
        originalDate: startIso,
        startTime: defaultStart,
        endTime: defaultEnd,
        isException: false,
        rescheduledFrom: null,
      };
    }
    return null;
  }

  const dateExceptions = event.recurrence_date_exceptions || {};

  // 1. Check if another occurrence was rescheduled onto targetIsoDate
  for (const [origDate, exc] of Object.entries(dateExceptions)) {
    if (exc.action === "reschedule" && exc.target_date === targetIsoDate) {
      const origWeekdayTimes = getEffectiveEventTimesForDay(event, origDate);
      return {
        event,
        originalDate: origDate,
        startTime: exc.start_time || origWeekdayTimes.startTime,
        endTime: exc.end_time || origWeekdayTimes.endTime,
        isException: true,
        rescheduledFrom: origDate !== targetIsoDate ? origDate : null,
      };
    }
  }

  // 2. Check standard recurrence rule
  if (
    !doesItemOccurOnDate(
      startIso,
      event.recurrence_pattern,
      targetIsoDate,
      event.recurrence_weekdays,
    )
  ) {
    return null;
  }

  // 3. Check if targetIsoDate itself was skipped or moved away
  const ownExc = dateExceptions[targetIsoDate];
  if (ownExc) {
    if (ownExc.action === "skip") {
      return null;
    }
    if (ownExc.action === "reschedule" && ownExc.target_date !== targetIsoDate) {
      return null;
    }
  }

  const effective = getEffectiveEventTimesForDay(event, targetIsoDate);
  return {
    event,
    originalDate: targetIsoDate,
    startTime: effective.startTime,
    endTime: effective.endTime,
    isException: effective.isException,
    rescheduledFrom: null,
  };
}

export interface ResolvedTaskOccurrence {
  task: Task;
  originalDate: string;
  dueTime: string | null;
  isException: boolean;
  rescheduledFrom: string | null;
}

export function resolveTaskOccurrenceForDay(
  task: Task,
  targetIsoDate: string,
): ResolvedTaskOccurrence | null {
  if (!task.due_on) {
    return null;
  }
  const defaultTime = task.due_time ? task.due_time.slice(0, 5) : null;

  if (task.recurrence_pattern === "none") {
    if (task.due_on === targetIsoDate) {
      return {
        task,
        originalDate: task.due_on,
        dueTime: defaultTime,
        isException: false,
        rescheduledFrom: null,
      };
    }
    return null;
  }

  const dateExceptions = task.recurrence_date_exceptions || {};

  // 1. Check if another occurrence was rescheduled onto targetIsoDate
  for (const [origDate, exc] of Object.entries(dateExceptions)) {
    if (exc.action === "reschedule" && exc.target_date === targetIsoDate) {
      const origTime = getEffectiveTaskTimeForDay(task, origDate);
      return {
        task,
        originalDate: origDate,
        dueTime: exc.due_time ?? origTime.dueTime,
        isException: true,
        rescheduledFrom: origDate !== targetIsoDate ? origDate : null,
      };
    }
  }

  // 2. Check standard recurrence rule
  if (
    !doesItemOccurOnDate(
      task.due_on,
      task.recurrence_pattern,
      targetIsoDate,
      task.recurrence_weekdays,
    )
  ) {
    return null;
  }

  // 3. Check if targetIsoDate itself was skipped or moved away
  const ownExc = dateExceptions[targetIsoDate];
  if (ownExc) {
    if (ownExc.action === "skip") {
      return null;
    }
    if (ownExc.action === "reschedule" && ownExc.target_date !== targetIsoDate) {
      return null;
    }
  }

  const effective = getEffectiveTaskTimeForDay(task, targetIsoDate);
  return {
    task,
    originalDate: targetIsoDate,
    dueTime: effective.dueTime,
    isException: effective.isException,
    rescheduledFrom: null,
  };
}

export function diffMinutesHHMM(startHHMM: string, endHHMM: string): number {
  const [sh, sm] = startHHMM.split(":").map(Number);
  const [eh, em] = endHHMM.split(":").map(Number);
  if (
    Number.isNaN(sh) ||
    Number.isNaN(sm) ||
    Number.isNaN(eh) ||
    Number.isNaN(em)
  ) {
    return 60;
  }
  return Math.max(0, eh * 60 + em - (sh * 60 + sm));
}

export function addMinutesHHMM(hhmm: string, deltaMinutes: number): string {
  const [h, m] = hhmm.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) {
    return hhmm;
  }
  const total = Math.min(23 * 60 + 59, Math.max(0, h * 60 + m + deltaMinutes));
  const nh = Math.floor(total / 60);
  const nm = total % 60;
  return `${String(nh).padStart(2, "0")}:${String(nm).padStart(2, "0")}`;
}

export function defaultDateTimeRangeLocal(baseIsoDate?: string): {
  start: string;
  end: string;
} {
  const now = new Date();
  const base = baseIsoDate ? parseIsoDateLocal(baseIsoDate) : new Date();
  base.setHours(now.getHours() + 1, 0, 0, 0);
  const end = new Date(base.getTime() + 60 * 60 * 1000);
  return {
    start: toDateTimeLocalValue(base),
    end: toDateTimeLocalValue(end),
  };
}

export function toDateTimeLocalValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const h = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d}T${h}:${min}`;
}

export function isoDateTimeToLocalInput(isoDateTime: string): string {
  const dt = new Date(isoDateTime);
  if (Number.isNaN(dt.getTime())) {
    return "";
  }
  return toDateTimeLocalValue(dt);
}

export function dateTimeLocalToIso(localValue: string): string {
  const parsed = new Date(localValue);
  if (Number.isNaN(parsed.getTime())) {
    return localValue;
  }
  return parsed.toISOString();
}

export function parsePtBrAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const normalized = trimmed.includes(",")
    ? trimmed.replace(/\./g, "").replace(",", ".")
    : trimmed;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}
