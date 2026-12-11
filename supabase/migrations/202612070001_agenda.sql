-- Fatia 4: Schema de agenda (compromissos e tarefas/rotinas) com campos preparados para Google Calendar.

create table if not exists public.agenda_events (
    id uuid primary key default gen_random_uuid(),
    title text not null check (char_length(trim(title)) > 0),
    description text,
    location text,
    starts_at timestamptz not null,
    ends_at timestamptz not null,
    all_day boolean not null default false,
    status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'cancelled')),
    source text not null default 'manual' check (source in ('manual', 'natural_language', 'google_calendar')),
    google_calendar_id text,
    google_event_id text,
    google_etag text,
    sync_status text not null default 'local_only' check (sync_status in ('local_only', 'pending_sync', 'synced', 'sync_error')),
    last_synced_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint chk_agenda_events_time_order check (ends_at >= starts_at)
);

create index if not exists idx_agenda_events_starts_at
    on public.agenda_events (starts_at asc);

create index if not exists idx_agenda_events_status_starts_at
    on public.agenda_events (status, starts_at asc);

create unique index if not exists uq_agenda_events_google_event
    on public.agenda_events (google_calendar_id, google_event_id)
    where google_event_id is not null;

create trigger trg_agenda_events_updated_at
    before update on public.agenda_events
    for each row
    execute function public.set_updated_at();

create table if not exists public.tasks (
    id uuid primary key default gen_random_uuid(),
    title text not null check (char_length(trim(title)) > 0),
    notes text,
    due_on date,
    due_time time,
    priority text not null default 'medium' check (priority in ('low', 'medium', 'high')),
    status text not null default 'pending' check (status in ('pending', 'done')),
    completed_at timestamptz,
    source text not null default 'manual' check (source in ('manual', 'natural_language', 'google_calendar')),
    google_calendar_id text,
    google_event_id text,
    sync_status text not null default 'local_only' check (sync_status in ('local_only', 'pending_sync', 'synced', 'sync_error')),
    last_synced_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_tasks_status_due_on
    on public.tasks (status, due_on asc nulls last);

create unique index if not exists uq_tasks_google_event
    on public.tasks (google_calendar_id, google_event_id)
    where google_event_id is not null;

create trigger trg_tasks_updated_at
    before update on public.tasks
    for each row
    execute function public.set_updated_at();
