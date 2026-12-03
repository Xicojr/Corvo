-- Fatia 1: Schema inicial do domínio de controle financeiro (categorias e lançamentos).

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

create table if not exists public.financial_categories (
    id uuid primary key default gen_random_uuid(),
    name text not null check (char_length(trim(name)) > 0),
    kind text not null check (kind in ('income', 'expense')),
    color text check (color is null or color ~ '^#[0-9A-Fa-f]{6}$'),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create unique index if not exists uq_financial_categories_name_kind
    on public.financial_categories (lower(trim(name)), kind);

create trigger trg_financial_categories_updated_at
    before update on public.financial_categories
    for each row
    execute function public.set_updated_at();

create table if not exists public.financial_transactions (
    id uuid primary key default gen_random_uuid(),
    category_id uuid references public.financial_categories(id) on delete set null,
    kind text not null check (kind in ('income', 'expense')),
    amount numeric(12, 2) not null check (amount > 0),
    currency char(3) not null default 'BRL' check (currency = upper(currency)),
    description text not null check (char_length(trim(description)) > 0),
    notes text,
    occurred_on date not null,
    source text not null default 'manual' check (source in ('manual', 'natural_language')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_financial_transactions_occurred_on
    on public.financial_transactions (occurred_on desc);

create index if not exists idx_financial_transactions_kind_occurred_on
    on public.financial_transactions (kind, occurred_on desc);

create index if not exists idx_financial_transactions_category_id
    on public.financial_transactions (category_id);

create trigger trg_financial_transactions_updated_at
    before update on public.financial_transactions
    for each row
    execute function public.set_updated_at();
