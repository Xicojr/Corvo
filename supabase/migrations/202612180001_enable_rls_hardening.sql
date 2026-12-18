-- Hardening do schema public para os avisos do Supabase Security Advisor:
-- 1. Garante RLS habilitado em todas as tabelas do schema public (o backend conecta como owner postgres).
-- 2. Fixa search_path explícito na função public.set_updated_at() (elimina function_search_path_mutable).
-- 3. Revoga permissões diretas dos roles PostgREST (anon, authenticated) quando existirem (compatível com CI Postgres puro).

alter table public.agenda_events enable row level security;
alter table public.auth_passkeys enable row level security;
alter table public.auth_sessions enable row level security;
alter table public.auth_state enable row level security;
alter table public.auth_webauthn_challenges enable row level security;
alter table public.financial_categories enable row level security;
alter table public.financial_transactions enable row level security;
alter table public.job_applications enable row level security;
alter table public.tasks enable row level security;

alter function public.set_updated_at() set search_path = public, pg_temp;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
        revoke all on all tables in schema public from anon;
        revoke all on all sequences in schema public from anon;
        alter default privileges in schema public revoke all on tables from anon;
        alter default privileges in schema public revoke all on sequences from anon;
    end if;

    if exists (select 1 from pg_roles where rolname = 'authenticated') then
        revoke all on all tables in schema public from authenticated;
        revoke all on all sequences in schema public from authenticated;
        alter default privileges in schema public revoke all on tables from authenticated;
        alter default privileges in schema public revoke all on sequences from authenticated;
    end if;
end
$$;
