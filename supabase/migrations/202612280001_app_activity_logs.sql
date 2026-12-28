-- Monitoramento & Auditoria de ações do usuário e consultas a APIs externas (Headless / Supabase + API).

create table if not exists public.app_activity_logs (
    id uuid primary key default gen_random_uuid(),
    source text not null check (source in ('user_action', 'external_api')),
    module text not null,
    action text not null,
    method text,
    path text,
    provider text,
    status text not null check (status in ('success', 'error')),
    status_code integer,
    duration_ms integer,
    summary text not null,
    metadata jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
);

create index if not exists idx_app_activity_logs_created_at
    on public.app_activity_logs (created_at desc);

create index if not exists idx_app_activity_logs_source_created_at
    on public.app_activity_logs (source, created_at desc);

create index if not exists idx_app_activity_logs_module_created_at
    on public.app_activity_logs (module, created_at desc);

alter table public.app_activity_logs enable row level security;

-- View pronta para leitura rápida no painel do Supabase (horário de Brasília)
create or replace view public.v_app_activity_logs_br
with (security_invoker = true) as
select
    to_char(created_at at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS') as horario_brt,
    source,
    module,
    status,
    status_code,
    duration_ms,
    summary,
    provider,
    method,
    path,
    action,
    metadata,
    id,
    created_at
from public.app_activity_logs
order by created_at desc;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
        revoke all on table public.app_activity_logs from anon;
        revoke all on table public.v_app_activity_logs_br from anon;
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
        revoke all on table public.app_activity_logs from authenticated;
        revoke all on table public.v_app_activity_logs_br from authenticated;
    end if;
end
$$;
