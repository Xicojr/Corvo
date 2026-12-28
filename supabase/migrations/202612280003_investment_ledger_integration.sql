-- Integração bidirecional 1:1 entre Movimentações de Investimentos e Extrato (financial_transactions).
-- Aportes/Resgates espelhados usam source = 'investment' e investment_movement_id (ON DELETE CASCADE),
-- ajustando o Saldo em Conta sem inflar Despesas de consumo ou Receitas nos gráficos.

alter table public.financial_transactions
    drop constraint if exists financial_transactions_source_check;

alter table public.financial_transactions
    add constraint financial_transactions_source_check
        check (source in ('manual', 'natural_language', 'recurring', 'investment'));

alter table public.financial_transactions
    add column if not exists investment_movement_id uuid
        references public.financial_investment_movements(id) on delete cascade;

create unique index if not exists uq_financial_transactions_investment_movement_id
    on public.financial_transactions (investment_movement_id)
    where investment_movement_id is not null;
