-- Contas Recorrentes: suporte a débito automático e dias personalizados de lembrete (apenas contas manuais).

alter table public.financial_recurring_entries
    add column if not exists auto_debit boolean not null default false;

alter table public.financial_recurring_entries
    add column if not exists reminder_days smallint[] not null default '{}'::smallint[];

-- Assinaturas fixas já existentes no cartão de crédito são marcadas como auto_debit = true por padrão
update public.financial_recurring_entries
set auto_debit = true
where mode = 'fixed' and payment_method = 'credit_card';
