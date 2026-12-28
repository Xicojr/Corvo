-- Integração bidirecional 1:1 Investimentos ↔ Contas ↔ Extrato + Saldo por Conta + Pago por Terceiros.

alter table public.financial_cards
    add column if not exists initial_balance numeric(14, 2) not null default 0;

alter table public.financial_investment_assets
    add column if not exists card_id uuid
        references public.financial_cards(id) on delete set null;

alter table public.financial_transactions
    drop constraint if exists financial_transactions_source_check;

alter table public.financial_transactions
    add constraint financial_transactions_source_check
        check (source in ('manual', 'natural_language', 'recurring', 'investment'));

alter table public.financial_transactions
    add column if not exists investment_movement_id uuid
        references public.financial_investment_movements(id) on delete cascade;

alter table public.financial_transactions
    add column if not exists paid_by_third_party boolean not null default false;

alter table public.financial_transactions
    add column if not exists paid_by_name text;

create unique index if not exists uq_financial_transactions_investment_movement_id
    on public.financial_transactions (investment_movement_id)
    where investment_movement_id is not null;

alter table public.financial_card_invoices
    add column if not exists paid_from_card_id uuid
        references public.financial_cards(id) on delete set null;

alter table public.financial_card_invoices
    add column if not exists paid_by_third_party boolean not null default false;

alter table public.financial_card_invoices
    add column if not exists paid_by_name text;
