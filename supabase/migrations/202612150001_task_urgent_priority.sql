-- Fatia 6.1: Adiciona nível de importância 'urgent' para tarefas/atividades sem data.

alter table public.tasks
    drop constraint if exists tasks_priority_check,
    add constraint tasks_priority_check
        check (priority in ('low', 'medium', 'high', 'urgent'));
