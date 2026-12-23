-- Fatia 12: Controle de faturas dos cartões e suporte opcional a parcelamento no crédito.
-- ZERO dados sensíveis: armazena apenas competência (YYYY-MM), vínculo de parcelas e
-- registro de baixa/pagamento da fatura (sem duplicar despesas em financial_transactions).

alter table public.financial_transactions
    add column if not exists invoice_month char(7)
        check (invoice_month is null or invoice_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');

alter table public.financial_transactions
    add column if not exists installment_group_id uuid;

alter table public.financial_transactions
    add column if not exists installment_number smallint;

alter table public.financial_transactions
    add column if not exists installment_total smallint;

do $$
begin
    if not exists (
        select 1
        from pg_constraint
        where conname = 'chk_financial_transactions_installments'
          and conrelid = 'public.financial_transactions'::regclass
    ) then
        alter table public.financial_transactions
            add constraint chk_financial_transactions_installments check (
                (
                    installment_group_id is null
                    and installment_number is null
                    and installment_total is null
                )
                or (
                    installment_group_id is not null
                    and installment_number is not null
                    and installment_total is not null
                    and installment_number >= 1
                    and installment_total between 2 and 36
                    and installment_number <= installment_total
                )
            );
    end if;
end
$$;

-- Backfill da competência para lançamentos de crédito existentes vinculados a um cartão.
update public.financial_transactions t
set invoice_month = case
    when extract(day from t.occurred_on)::int >= least(
        fc.closing_day,
        extract(
            day from (date_trunc('month', t.occurred_on) + interval '1 month - 1 day')
        )::int
    )
        then to_char(date_trunc('month', t.occurred_on) + interval '1 month', 'YYYY-MM')
    else to_char(date_trunc('month', t.occurred_on), 'YYYY-MM')
end
from public.financial_cards fc
where t.card_id = fc.id
  and t.payment_method = 'credit_card'
  and t.invoice_month is null;

create index if not exists idx_financial_transactions_card_invoice_month
    on public.financial_transactions (card_id, invoice_month)
    where card_id is not null and invoice_month is not null;

create index if not exists idx_financial_transactions_installment_group_id
    on public.financial_transactions (installment_group_id)
    where installment_group_id is not null;

create table if not exists public.financial_card_invoices (
    id uuid primary key default gen_random_uuid(),
    card_id uuid not null references public.financial_cards(id) on delete cascade,
    invoice_month char(7) not null check (invoice_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    paid_at timestamptz not null default now(),
    paid_amount numeric(12, 2) not null check (paid_amount >= 0),
    notes text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint uq_financial_card_invoices_card_month unique (card_id, invoice_month)
);

create index if not exists idx_financial_card_invoices_invoice_month
    on public.financial_card_invoices (invoice_month);

drop trigger if exists trg_financial_card_invoices_updated_at
    on public.financial_card_invoices;

create trigger trg_financial_card_invoices_updated_at
    before update on public.financial_card_invoices
    for each row
    execute function public.set_updated_at();

alter table public.financial_card_invoices enable row level security;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
        revoke all on public.financial_card_invoices from anon;
    end if;

    if exists (select 1 from pg_roles where rolname = 'authenticated') then
        revoke all on public.financial_card_invoices from authenticated;
    end if;
end
$$;
