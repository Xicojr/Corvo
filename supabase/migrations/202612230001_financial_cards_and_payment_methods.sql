-- Fatia 11: Meios de pagamento e cadastro de cartões/contas (ZERO dados sensíveis).
-- Nunca armazena número do cartão, CVV ou validade — apenas apelido, cor,
-- dia de fechamento, dia de vencimento e limite informativo opcional.

create table if not exists public.financial_cards (
    id uuid primary key default gen_random_uuid(),
    name text not null check (char_length(trim(name)) > 0),
    color text check (color is null or color ~ '^#[0-9A-Fa-f]{6}$'),
    closing_day smallint not null check (closing_day between 1 and 31),
    due_day smallint not null check (due_day between 1 and 31),
    credit_limit numeric(12, 2) check (credit_limit is null or credit_limit > 0),
    is_active boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create unique index if not exists uq_financial_cards_name
    on public.financial_cards (lower(trim(name)));

create trigger trg_financial_cards_updated_at
    before update on public.financial_cards
    for each row
    execute function public.set_updated_at();

alter table public.financial_transactions
    add column if not exists payment_method text not null default 'pix'
        check (payment_method in ('pix', 'credit_card', 'debit', 'cash', 'boleto', 'transfer'));

alter table public.financial_transactions
    add column if not exists card_id uuid references public.financial_cards(id) on delete set null;

create index if not exists idx_financial_transactions_payment_method_occurred_on
    on public.financial_transactions (payment_method, occurred_on desc);

create index if not exists idx_financial_transactions_card_id
    on public.financial_transactions (card_id);

alter table public.financial_cards enable row level security;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
        revoke all on public.financial_cards from anon;
    end if;

    if exists (select 1 from pg_roles where rolname = 'authenticated') then
        revoke all on public.financial_cards from authenticated;
    end if;
end
$$;
