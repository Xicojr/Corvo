-- Fatia 4.2: Suporte a dias específicos da semana e exceções de horário em rotinas.

alter table public.agenda_events
    drop constraint if exists agenda_events_recurrence_pattern_check,
    add constraint agenda_events_recurrence_pattern_check
        check (recurrence_pattern in ('none', 'daily', 'weekdays', 'weekly', 'custom_weekly', 'monthly')),
    add column if not exists recurrence_weekdays text[] not null default '{}',
    add column if not exists recurrence_exceptions jsonb not null default '{}'::jsonb;

alter table public.agenda_events
    drop constraint if exists chk_agenda_events_recurrence_weekdays_valid,
    add constraint chk_agenda_events_recurrence_weekdays_valid
        check (recurrence_weekdays <@ array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']::text[]);

alter table public.agenda_events
    drop constraint if exists chk_agenda_events_recurrence_exceptions_object,
    add constraint chk_agenda_events_recurrence_exceptions_object
        check (jsonb_typeof(recurrence_exceptions) = 'object');

alter table public.tasks
    drop constraint if exists tasks_recurrence_pattern_check,
    add constraint tasks_recurrence_pattern_check
        check (recurrence_pattern in ('none', 'daily', 'weekdays', 'weekly', 'custom_weekly', 'monthly')),
    add column if not exists recurrence_weekdays text[] not null default '{}',
    add column if not exists recurrence_exceptions jsonb not null default '{}'::jsonb;

alter table public.tasks
    drop constraint if exists chk_tasks_recurrence_weekdays_valid,
    add constraint chk_tasks_recurrence_weekdays_valid
        check (recurrence_weekdays <@ array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']::text[]);

alter table public.tasks
    drop constraint if exists chk_tasks_recurrence_exceptions_object,
    add constraint chk_tasks_recurrence_exceptions_object
        check (jsonb_typeof(recurrence_exceptions) = 'object');
