-- Fatia 5: Autenticação sem senha via TOTP (Microsoft Authenticator),
-- rate limit persistente, anti-replay, códigos de recuperação e sessões HttpOnly.

create table if not exists public.auth_state (
    id smallint primary key default 1 check (id = 1),
    last_used_totp_step bigint,
    failed_attempts integer not null default 0 check (failed_attempts >= 0),
    locked_until timestamptz,
    backup_code_hashes text[] not null default '{}',
    updated_at timestamptz not null default now()
);

insert into public.auth_state (id)
values (1)
on conflict (id) do nothing;

create table if not exists public.auth_sessions (
    id uuid primary key default gen_random_uuid(),
    token_hash text not null unique,
    user_agent text,
    expires_at timestamptz not null,
    created_at timestamptz not null default now(),
    last_seen_at timestamptz not null default now()
);

create index if not exists idx_auth_sessions_expires_at
    on public.auth_sessions (expires_at);
