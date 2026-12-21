import {
  addDaysIsoDate,
  doesItemOccurOnDate,
  formatTimeBR,
  getEffectiveEventTimesForDay,
  localIsoDateFromDateTime,
} from "./formatters";
import type { AgendaEvent } from "../types/agenda";

export interface SuggestedSlot {
  dateIso: string;
  startTime: string;
  endTime: string;
}

export interface DaySuggestionGroup {
  dateIso: string;
  slots: SuggestedSlot[];
}

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) {
    return 0;
  }
  return h * 60 + m;
}

function minutesToHHMM(totalMinutes: number): string {
  const clamped = Math.min(23 * 60 + 59, Math.max(0, totalMinutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function getBusyIntervalsForDay(
  allEvents: AgendaEvent[],
  dayIso: string,
  ignoreEventId: string,
): Array<[number, number]> {
  const overriddenKeys = new Set<string>();
  for (const evt of allEvents) {
    if (evt.parent_event_id && evt.original_occurrence_date) {
      overriddenKeys.add(`${evt.parent_event_id}:${evt.original_occurrence_date}`);
    }
  }

  const busy: Array<[number, number]> = [];
  for (const evt of allEvents) {
    if (
      evt.id === ignoreEventId ||
      evt.is_skipped ||
      evt.status === "cancelled" ||
      evt.status === "not_done" ||
      evt.all_day
    ) {
      continue;
    }

    const startIso = localIsoDateFromDateTime(evt.starts_at);
    const endIso = localIsoDateFromDateTime(evt.ends_at);
    let occurs = false;
    if (evt.recurrence_pattern === "none") {
      occurs = dayIso >= startIso && dayIso <= endIso;
    } else if (
      !overriddenKeys.has(`${evt.id}:${dayIso}`) &&
      doesItemOccurOnDate(
        startIso,
        evt.recurrence_pattern,
        dayIso,
        evt.recurrence_weekdays,
      )
    ) {
      occurs = true;
    }

    if (!occurs) {
      continue;
    }
    const times = getEffectiveEventTimesForDay(evt, dayIso);
    const s = hhmmToMinutes(times.startTime);
    const e = hhmmToMinutes(times.endTime);
    if (e > s) {
      busy.push([s, e]);
    }
  }
  return busy;
}

/**
 * Suggests free time slots for rescheduling an event:
 * - Routines: prioritizes remaining free slots today and tomorrow (up to 5 slots per day).
 * - Non-routines: suggests up to 3 upcoming days with up to 5 free time slots each.
 */
export function buildSmartRescheduleSuggestions(
  targetEvent: AgendaEvent,
  occurrenceDate: string,
  allEvents: AgendaEvent[],
): DaySuggestionGroup[] {
  const startMin = hhmmToMinutes(formatTimeBR(targetEvent.starts_at));
  const endMin = hhmmToMinutes(formatTimeBR(targetEvent.ends_at));
  const durationMin = Math.max(30, endMin - startMin || 60);

  const candidateDays = targetEvent.is_routine
    ? [occurrenceDate, addDaysIsoDate(occurrenceDate, 1)]
    : [
        addDaysIsoDate(occurrenceDate, 1),
        addDaysIsoDate(occurrenceDate, 2),
        addDaysIsoDate(occurrenceDate, 3),
      ];

  const dayStartMin = 7 * 60; // 07:00
  const dayEndMin = 21 * 60 + 30; // 21:30
  const stepMin = 30;
  const maxSlotsPerDay = 5;

  const groups: DaySuggestionGroup[] = [];

  for (const dayIso of candidateDays) {
    const busy = getBusyIntervalsForDay(allEvents, dayIso, targetEvent.id);
    const slots: SuggestedSlot[] = [];

    // On the same day, start suggesting after the event's current start time
    const earliest =
      dayIso === occurrenceDate
        ? Math.max(dayStartMin, startMin + stepMin)
        : dayStartMin;

    for (
      let cursor = earliest;
      cursor + durationMin <= dayEndMin && slots.length < maxSlotsPerDay;
      cursor += stepMin
    ) {
      const candidateEnd = cursor + durationMin;
      const overlaps = busy.some(
        ([bStart, bEnd]) => cursor < bEnd && candidateEnd > bStart,
      );
      if (!overlaps) {
        slots.push({
          dateIso: dayIso,
          startTime: minutesToHHMM(cursor),
          endTime: minutesToHHMM(candidateEnd),
        });
        // Jump by at least 60 min so suggestions spread nicely across the day
        cursor += Math.max(stepMin, 60 - stepMin);
      }
    }

    groups.push({ dateIso: dayIso, slots });
  }

  return groups;
}
