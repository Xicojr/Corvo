import type { FinancialSummary, Transaction } from "./finance";
import type { JobApplication, JobFunnelSummary } from "./jobs";

export type EventStatus = "scheduled" | "completed" | "not_done" | "cancelled";
export type AgendaSource = "manual" | "natural_language" | "google_calendar";
export type GoogleSyncStatus =
  | "local_only"
  | "pending_sync"
  | "synced"
  | "sync_error";
export type RecurrencePattern =
  | "none"
  | "daily"
  | "weekdays"
  | "weekly"
  | "custom_weekly"
  | "monthly";
export type WeekdayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export interface EventRecurrenceException {
  start_time: string;
  end_time: string;
}

export interface TaskRecurrenceException {
  due_time: string;
}

export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type TaskStatus = "pending" | "done" | "not_done";

export interface AgendaEvent {
  id: string;
  parent_event_id: string | null;
  original_occurrence_date: string | null;
  is_skipped: boolean;
  title: string;
  description: string | null;
  location: string | null;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  status: EventStatus;
  source: AgendaSource;
  is_routine: boolean;
  recurrence_pattern: RecurrencePattern;
  recurrence_weekdays: WeekdayKey[];
  recurrence_exceptions: Partial<Record<WeekdayKey, EventRecurrenceException>>;
  google_calendar_id: string | null;
  google_event_id: string | null;
  google_etag: string | null;
  sync_status: GoogleSyncStatus;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgendaEventCreate {
  title: string;
  description?: string | null;
  location?: string | null;
  starts_at: string;
  ends_at: string;
  all_day?: boolean;
  status?: EventStatus;
  source?: AgendaSource;
  is_routine?: boolean;
  recurrence_pattern?: RecurrencePattern;
  recurrence_weekdays?: WeekdayKey[];
  recurrence_exceptions?: Partial<Record<WeekdayKey, EventRecurrenceException>>;
  google_calendar_id?: string | null;
  sync_with_google?: boolean;
}

export interface AgendaEventUpdate {
  title?: string;
  description?: string | null;
  location?: string | null;
  starts_at?: string;
  ends_at?: string;
  all_day?: boolean;
  status?: EventStatus;
  is_routine?: boolean;
  recurrence_pattern?: RecurrencePattern;
  recurrence_weekdays?: WeekdayKey[];
  recurrence_exceptions?: Partial<Record<WeekdayKey, EventRecurrenceException>>;
}

export interface EventOccurrenceUpsert {
  title?: string;
  description?: string | null;
  location?: string | null;
  starts_at?: string;
  ends_at?: string;
  all_day?: boolean;
  status?: EventStatus;
  is_skipped?: boolean;
}

export interface TaskOccurrenceUpsert {
  title?: string;
  notes?: string | null;
  due_on?: string | null;
  due_time?: string | null;
  priority?: TaskPriority;
  status?: TaskStatus;
  is_skipped?: boolean;
}

export interface Task {
  id: string;
  parent_task_id: string | null;
  original_occurrence_date: string | null;
  is_skipped: boolean;
  title: string;
  notes: string | null;
  due_on: string | null;
  due_time: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  completed_at: string | null;
  source: AgendaSource;
  is_routine: boolean;
  recurrence_pattern: RecurrencePattern;
  recurrence_weekdays: WeekdayKey[];
  recurrence_exceptions: Partial<Record<WeekdayKey, TaskRecurrenceException>>;
  google_calendar_id: string | null;
  google_event_id: string | null;
  sync_status: GoogleSyncStatus;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskCreate {
  title: string;
  notes?: string | null;
  due_on?: string | null;
  due_time?: string | null;
  priority?: TaskPriority;
  source?: AgendaSource;
  is_routine?: boolean;
  recurrence_pattern?: RecurrencePattern;
  recurrence_weekdays?: WeekdayKey[];
  recurrence_exceptions?: Partial<Record<WeekdayKey, TaskRecurrenceException>>;
  google_calendar_id?: string | null;
  sync_with_google?: boolean;
}

export interface TaskUpdate {
  title?: string;
  notes?: string | null;
  due_on?: string | null;
  due_time?: string | null;
  priority?: TaskPriority;
  status?: TaskStatus;
  is_routine?: boolean;
  recurrence_pattern?: RecurrencePattern;
  recurrence_weekdays?: WeekdayKey[];
  recurrence_exceptions?: Partial<Record<WeekdayKey, TaskRecurrenceException>>;
}

export interface GoogleCalendarStatus {
  enabled: boolean;
  configured: boolean;
  pending_events_count: number;
  pending_tasks_count: number;
  synced_events_count: number;
}

export interface DashboardOverview {
  reference_date: string;
  finance: {
    month_start: string;
    month_end: string;
    month_summary: FinancialSummary;
    recent_transactions: Transaction[];
  };
  agenda: {
    today_events: AgendaEvent[];
    upcoming_events: AgendaEvent[];
    pending_tasks: Task[];
    stale_unscheduled_tasks: Task[];
    events_today_count: number;
    pending_tasks_count: number;
    overdue_tasks_count: number;
    stale_unscheduled_tasks_count: number;
    google_calendar: GoogleCalendarStatus;
  };
  jobs?: {
    summary: JobFunnelSummary;
    upcoming_followups: JobApplication[];
    recent_active: JobApplication[];
  };
}
