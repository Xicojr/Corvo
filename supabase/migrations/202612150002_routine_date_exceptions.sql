-- Fatia 6.2: Suporte a exceções pontuais por data específica (pular ou remarcar 1 ocorrência)
-- em rotinas de eventos e tarefas sem alterar a regra recorrente.

alter table public.agenda_events
    add column if not exists recurrence_date_exceptions jsonb not null default '{}'::jsonb;

alter table public.agenda_events
    drop constraint if exists chk_agenda_events_recurrence_date_exceptions_object,
    add constraint chk_agenda_events_recurrence_date_exceptions_object
        check (jsonb_typeof(recurrence_date_exceptions) = 'object');

alter table public.tasks
    add column if not exists recurrence_date_exceptions jsonb not null default '{}'::jsonb;

alter table public.tasks
    drop constraint if exists chk_tasks_recurrence_date_exceptions_object,
    add constraint chk_tasks_recurrence_date_exceptions_object
        check (jsonb_typeof(recurrence_date_exceptions) = 'object');
