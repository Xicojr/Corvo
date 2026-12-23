-- Fatia 13: Contas Recorrentes & Assinaturas (fixas automáticas e variáveis com lembrete mensal)
-- + suporte a status 'paused' na assinatura e no lançamento (visível riscado e fora das somas).
-- ZERO dados sensíveis de cartão.

create table if not exists public.financial_recurring_entries (
    id uuid primary key default gen_random_uuid(),
    name text not null check (char_length(trim(name)) > 0),
    mode text not null check (mode in ('fixed', 'variable')),
    expected_amount numeric(12, 2) check (expected_amount is null or expected_amount > 0),
    currency char(3) not null default 'BRL' check (currency = upper(currency)),
    category_id uuid references public.financial_categories(id) on delete set null,
    payment_method text not null default 'pix'
        check (payment_method in ('pix', 'credit_card', 'debit', 'cash', 'boleto', 'transfer')),
    card_id uuid references public.financial_cards(id) on delete set null,
    billing_day smallint not null check (billing_day between 1 and 31),
    start_month char(7) not null check (start_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    end_month char(7) check (end_month is null or end_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    status text not null default 'active' check (status in ('active', 'paused', 'cancelled')),
    notes text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint chk_financial_recurring_fixed_amount
        check (mode = 'variable' or expected_amount is not null)
);

create index if not exists idx_financial_recurring_entries_status_mode
    on public.financial_recurring_entries (status, mode);

drop trigger if exists trg_financial_recurring_entries_updated_at
    on public.financial_recurring_entries;

create trigger trg_financial_recurring_entries_updated_at
    before update on public.financial_recurring_entries
    for each row
    execute function public.set_updated_at();

create table if not exists public.financial_recurring_skips (
    id uuid primary key default gen_random_uuid(),
    recurring_entry_id uuid not null
        references public.financial_recurring_entries(id) on delete cascade,
    competence_month char(7) not null
        check (competence_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    created_at timestamptz not null default now(),
    constraint uq_financial_recurring_skips_entry_month
        unique (recurring_entry_id, competence_month)
);

alter table public.financial_transactions
    add column if not exists status text not null default 'posted'
        check (status in ('posted', 'paused'));

alter table public.financial_transactions
    add column if not exists recurring_entry_id uuid
        references public.financial_recurring_entries(id) on delete set null;

alter table public.financial_transactions
    add column if not exists recurring_competence_month char(7)
        check (
            recurring_competence_month is null
            or recurring_competence_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
        );

alter table public.financial_transactions
    drop constraint if exists financial_transactions_source_check;

alter table public.financial_transactions
    add constraint financial_transactions_source_check
        check (source in ('manual', 'natural_language', 'recurring'));

create unique index if not exists uq_financial_transactions_recurring_month
    on public.financial_transactions (recurring_entry_id, recurring_competence_month)
    where recurring_entry_id is not null and recurring_competence_month is not null;

create index if not exists idx_financial_transactions_status_occurred_on
    on public.financial_transactions (status, occurred_on desc);

alter table public.financial_recurring_entries enable row level security;
alter table public.financial_recurring_skips enable row level security;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
        revoke all on public.financial_recurring_entries from anon;
        revoke all on public.financial_recurring_skips from anon;
    end if;

    if exists (select 1 from pg_roles where rolname = 'authenticated') then
        revoke all on public.financial_recurring_entries from authenticated;
        revoke all on public.financial_recurring_skips from authenticated;
    end if;
end
$$;
