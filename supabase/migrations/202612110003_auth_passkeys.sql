-- Fatia 5.1: Suporte a Passkeys / WebAuthn (biometria: digital / Face ID / Windows Hello)
-- somado à autenticação TOTP e sessões HttpOnly.

create table if not exists public.auth_passkeys (
    id uuid primary key default gen_random_uuid(),
    credential_id text not null unique,
    public_key bytea not null,
    sign_count bigint not null default 0 check (sign_count >= 0),
    transports text[] not null default '{}',
    device_name text not null default 'Dispositivo',
    created_at timestamptz not null default now(),
    last_used_at timestamptz
);

create table if not exists public.auth_webauthn_challenges (
    id uuid primary key default gen_random_uuid(),
    challenge text not null unique,
    purpose text not null check (purpose in ('register', 'login')),
    expires_at timestamptz not null,
    created_at timestamptz not null default now()
);

create index if not exists idx_auth_webauthn_challenges_expires_at
    on public.auth_webauthn_challenges (expires_at);
