-- Fatia 4.1: Suporte a rotinas e recorrência em compromissos e tarefas.

alter table public.agenda_events
    add column if not exists is_routine boolean not null default false,
    add column if not exists recurrence_pattern text not null default 'none'
        check (recurrence_pattern in ('none', 'daily', 'weekdays', 'weekly', 'monthly'));

create index if not exists idx_agenda_events_routine_recurrence
    on public.agenda_events (is_routine, recurrence_pattern);

alter table public.tasks
    add column if not exists is_routine boolean not null default false,
    add column if not exists recurrence_pattern text not null default 'none'
        check (recurrence_pattern in ('none', 'daily', 'weekdays', 'weekly', 'monthly'));

create index if not exists idx_tasks_routine_recurrence
    on public.tasks (is_routine, recurrence_pattern);
