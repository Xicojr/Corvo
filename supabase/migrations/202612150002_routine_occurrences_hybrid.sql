-- Fatia 6.2: Modelo híbrido de rotinas (Série Mestre + Instâncias materializadas sob demanda).
-- Permite notas/observações, status concluído, pulo e remarcação individuais por dia
-- sem alterar a regra recorrente da série mestre.

alter table public.agenda_events
    add column if not exists parent_event_id uuid references public.agenda_events(id) on delete cascade,
    add column if not exists original_occurrence_date date,
    add column if not exists is_skipped boolean not null default false;

create unique index if not exists idx_agenda_events_parent_occurrence
    on public.agenda_events (parent_event_id, original_occurrence_date)
    where parent_event_id is not null;

create index if not exists idx_agenda_events_parent_id
    on public.agenda_events (parent_event_id)
    where parent_event_id is not null;

alter table public.tasks
    add column if not exists parent_task_id uuid references public.tasks(id) on delete cascade,
    add column if not exists original_occurrence_date date,
    add column if not exists is_skipped boolean not null default false;

create unique index if not exists idx_tasks_parent_occurrence
    on public.tasks (parent_task_id, original_occurrence_date)
    where parent_task_id is not null;

create index if not exists idx_tasks_parent_id
    on public.tasks (parent_task_id)
    where parent_task_id is not null;
