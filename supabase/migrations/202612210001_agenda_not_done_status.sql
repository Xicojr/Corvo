-- Fatia 9: Adiciona status 'not_done' ('Não cumprido') em compromissos/rotinas e tarefas.
-- Itens marcados como 'not_done' saem da fila ativa de Hoje (Overview), mas permanecem
-- registrados em seu dia e horário original na Agenda como histórico fiel do dia.

alter table public.agenda_events
    drop constraint if exists agenda_events_status_check,
    add constraint agenda_events_status_check
        check (status in ('scheduled', 'completed', 'not_done', 'cancelled'));

alter table public.tasks
    drop constraint if exists tasks_status_check,
    add constraint tasks_status_check
        check (status in ('pending', 'done', 'not_done'));
