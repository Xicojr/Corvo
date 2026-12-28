-- Notificações Web Push (PWA) e histórico deduplicado de disparos do Agente Proativo.

create table if not exists public.push_subscriptions (
    id uuid primary key default gen_random_uuid(),
    endpoint text not null unique,
    p256dh text not null,
    auth_key text not null,
    device_label text,
    user_agent text,
    is_active boolean not null default true,
    last_sent_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_push_subscriptions_active
    on public.push_subscriptions (is_active) where is_active = true;

create table if not exists public.notification_dispatches (
    id uuid primary key default gen_random_uuid(),
    dedupe_key text not null unique,
    category text not null check (category in ('agenda', 'finance', 'jobs', 'digest', 'test')),
    title text not null,
    body text not null,
    sent_count integer not null default 0,
    created_at timestamptz not null default now()
);

create index if not exists idx_notification_dispatches_created_at
    on public.notification_dispatches (created_at desc);

alter table public.push_subscriptions enable row level security;
alter table public.notification_dispatches enable row level security;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
        revoke all on table public.push_subscriptions from anon;
        revoke all on table public.notification_dispatches from anon;
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
        revoke all on table public.push_subscriptions from authenticated;
        revoke all on table public.notification_dispatches from authenticated;
    end if;
end
$$;
