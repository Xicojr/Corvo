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
export type MilestoneKind = "training" | "study" | "project";
export type MilestoneStatus = "active" | "completed" | "archived";
export type NotificationMode = "default" | "custom" | "muted";
export type NotificationOffsetUnit = "minutes" | "hours" | "days" | "weeks";
export type NotificationAnchor = "before_start" | "before_end";

export interface CustomNotificationRule {
  value: number;
  unit: NotificationOffsetUnit;
  anchor: NotificationAnchor;
}

export const MILESTONE_KIND_META: Record<
  MilestoneKind,
  { label: string; shortLabel: string; badgeClass: string; barColor: string }
> = {
  training: {
    label: "Corrida / Treino",
    shortLabel: "Treino",
    badgeClass: "border-amber-500/35 bg-amber-500/12 text-amber-400",
    barColor: "#EE9B1B",
  },
  study: {
    label: "Concurso / Estudo",
    shortLabel: "Estudo",
    badgeClass: "border-sky-500/35 bg-sky-500/12 text-sky-400",
    barColor: "#38BDF8",
  },
  project: {
    label: "Grande Evento / Projeto",
    shortLabel: "Projeto",
    badgeClass: "border-emerald-500/35 bg-emerald-500/12 text-emerald-400",
    barColor: "#34D399",
  },
};

export interface MilestoneSummary {
  id: string;
  title: string;
  target_date: string;
  kind: MilestoneKind;
  status: MilestoneStatus;
  pinned_on_today: boolean;
  notes: string | null;
  notification_mode?: NotificationMode;
  custom_notifications?: CustomNotificationRule[];
  days_remaining: number;
  total_items: number;
  completed_items: number;
  progress_percent: number;
  next_item_title: string | null;
  next_item_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface MilestoneDetail extends MilestoneSummary {
  tasks: Task[];
  events: AgendaEvent[];
}

export interface MilestoneCreate {
  title: string;
  target_date: string;
  kind?: MilestoneKind;
  pinned_on_today?: boolean;
  notes?: string | null;
  notification_mode?: NotificationMode;
  custom_notifications?: CustomNotificationRule[];
}

export interface MilestoneUpdate {
  title?: string;
  target_date?: string;
  kind?: MilestoneKind;
  status?: MilestoneStatus;
  pinned_on_today?: boolean;
  notes?: string | null;
  notification_mode?: NotificationMode;
  custom_notifications?: CustomNotificationRule[];
}

export interface MilestoneDistributeTopicsPayload {
  titles: string[];
  start_date?: string | null;
  weekdays?: WeekdayKey[];
  priority?: TaskPriority;
}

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
  recurrence_until?: string | null;
  milestone_id?: string | null;
  notification_mode?: NotificationMode;
  custom_notifications?: CustomNotificationRule[];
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
  recurrence_until?: string | null;
  milestone_id?: string | null;
  notification_mode?: NotificationMode;
  custom_notifications?: CustomNotificationRule[];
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
  recurrence_until?: string | null;
  milestone_id?: string | null;
  notification_mode?: NotificationMode;
  custom_notifications?: CustomNotificationRule[];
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
  recurrence_until?: string | null;
  milestone_id?: string | null;
  notification_mode?: NotificationMode;
  custom_notifications?: CustomNotificationRule[];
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
  recurrence_until?: string | null;
  milestone_id?: string | null;
  notification_mode?: NotificationMode;
  custom_notifications?: CustomNotificationRule[];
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
  recurrence_until?: string | null;
  milestone_id?: string | null;
  notification_mode?: NotificationMode;
  custom_notifications?: CustomNotificationRule[];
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
    milestones?: MilestoneSummary[];
    google_calendar: GoogleCalendarStatus;
  };
  jobs?: {
    summary: JobFunnelSummary;
    upcoming_followups: JobApplication[];
    recent_active: JobApplication[];
  };
}
