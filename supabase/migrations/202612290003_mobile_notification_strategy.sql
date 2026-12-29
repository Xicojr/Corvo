-- Preferências da estratégia de notificações mobile (anti-fadiga TDAH, escada de prazos, silêncio noturno e customização por item).

create table if not exists public.notification_preferences (
    id smallint primary key default 1 check (id = 1),
    routine_wrapup_enabled boolean not null default true,
    routine_start_enabled boolean not null default true,
    critical_deadlines_enabled boolean not null default true,
    finance_and_jobs_enabled boolean not null default true,
    quiet_hours_enabled boolean not null default true,
    quiet_start_time time not null default time '22:00',
    quiet_end_time time not null default time '04:35',
    pause_routine_on date,
    updated_at timestamptz not null default now()
);

insert into public.notification_preferences (id)
values (1)
on conflict (id) do nothing;

alter table public.notification_preferences enable row level security;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
        revoke all on table public.notification_preferences from anon;
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
        revoke all on table public.notification_preferences from authenticated;
    end if;
end
$$;

-- Customização opcional de notificações por item (default = sugestão aplicada automaticamente, custom = regras sob medida, muted = silenciado)
alter table public.agenda_events
    add column if not exists notification_mode text not null default 'default'
        check (notification_mode in ('default', 'custom', 'muted')),
    add column if not exists custom_notifications jsonb not null default '[]'::jsonb;

alter table public.tasks
    add column if not exists notification_mode text not null default 'default'
        check (notification_mode in ('default', 'custom', 'muted')),
    add column if not exists custom_notifications jsonb not null default '[]'::jsonb;

alter table public.agenda_milestones
    add column if not exists notification_mode text not null default 'default'
        check (notification_mode in ('default', 'custom', 'muted')),
    add column if not exists custom_notifications jsonb not null default '[]'::jsonb;
