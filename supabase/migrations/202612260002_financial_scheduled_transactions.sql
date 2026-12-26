-- Fatia 15: Suporte a lançamentos futuros/previstos (status = 'scheduled') em financial_transactions.
-- Lançamentos 'scheduled' (A receber / A pagar) não entram no saldo realizado até confirmação.

alter table public.financial_transactions
    drop constraint if exists financial_transactions_status_check;

alter table public.financial_transactions
    add constraint financial_transactions_status_check
        check (status in ('posted', 'scheduled', 'paused'));
