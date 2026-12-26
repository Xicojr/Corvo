-- Fatia 14: Investimentos & Patrimônio + cache diário de indicadores do Banco Central (CDI, Selic, IPCA).
-- Aportes e resgates ficam separados de public.financial_transactions para não inflar gastos de consumo.

create table if not exists public.financial_market_indicators (
    series_code text not null check (
        series_code in ('cdi_daily', 'cdi_annual', 'selic_daily', 'selic_annual', 'ipca_monthly')
    ),
    rate_date date not null,
    rate_value numeric(14, 6) not null,
    fetched_at timestamptz not null default now(),
    primary key (series_code, rate_date)
);

create index if not exists idx_financial_market_indicators_series_date_desc
    on public.financial_market_indicators (series_code, rate_date desc);

create table if not exists public.financial_indicator_sync_state (
    series_code text primary key check (
        series_code in ('cdi_daily', 'cdi_annual', 'selic_daily', 'selic_annual', 'ipca_monthly')
    ),
    last_synced_on date not null,
    last_attempt_at timestamptz not null default now(),
    latest_rate_date date,
    latest_rate_value numeric(14, 6)
);

create table if not exists public.financial_investment_assets (
    id uuid primary key default gen_random_uuid(),
    name text not null check (char_length(trim(name)) > 0),
    asset_class text not null check (
        asset_class in (
            'emergency_reserve',
            'fixed_income',
            'fiis',
            'stocks',
            'crypto',
            'international',
            'other'
        )
    ),
    institution text,
    ticker text,
    indexer text not null default 'manual' check (
        indexer in ('cdi', 'selic', 'ipca', 'prefixado', 'manual')
    ),
    indexer_rate numeric(8, 3) check (indexer_rate is null or indexer_rate > 0),
    tax_exempt boolean not null default false,
    liquidity_label text,
    maturity_date date,
    manual_balance numeric(14, 2) check (manual_balance is null or manual_balance >= 0),
    manual_balance_on date,
    color text check (color is null or color ~ '^#[0-9A-Fa-f]{6}$'),
    is_active boolean not null default true,
    notes text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint chk_financial_investment_indexer_rate check (
        (indexer in ('cdi', 'prefixado') and indexer_rate is not null)
        or (indexer in ('selic', 'ipca', 'manual'))
    ),
    constraint chk_financial_investment_manual_balance_pair check (
        (manual_balance is null and manual_balance_on is null)
        or (manual_balance is not null and manual_balance_on is not null)
    )
);

create index if not exists idx_financial_investment_assets_active_class
    on public.financial_investment_assets (is_active, asset_class);

drop trigger if exists trg_financial_investment_assets_updated_at
    on public.financial_investment_assets;

create trigger trg_financial_investment_assets_updated_at
    before update on public.financial_investment_assets
    for each row
    execute function public.set_updated_at();

create table if not exists public.financial_investment_movements (
    id uuid primary key default gen_random_uuid(),
    asset_id uuid not null
        references public.financial_investment_assets(id) on delete cascade,
    movement_type text not null check (
        movement_type in ('contribution', 'redemption', 'dividend')
    ),
    amount numeric(14, 2) not null check (amount > 0),
    occurred_on date not null,
    notes text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_financial_investment_movements_asset_date
    on public.financial_investment_movements (asset_id, occurred_on asc, created_at asc);

create index if not exists idx_financial_investment_movements_occurred_on
    on public.financial_investment_movements (occurred_on desc);

drop trigger if exists trg_financial_investment_movements_updated_at
    on public.financial_investment_movements;

create trigger trg_financial_investment_movements_updated_at
    before update on public.financial_investment_movements
    for each row
    execute function public.set_updated_at();

alter table public.financial_market_indicators enable row level security;
alter table public.financial_indicator_sync_state enable row level security;
alter table public.financial_investment_assets enable row level security;
alter table public.financial_investment_movements enable row level security;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
        revoke all on public.financial_market_indicators from anon;
        revoke all on public.financial_indicator_sync_state from anon;
        revoke all on public.financial_investment_assets from anon;
        revoke all on public.financial_investment_movements from anon;
    end if;

    if exists (select 1 from pg_roles where rolname = 'authenticated') then
        revoke all on public.financial_market_indicators from authenticated;
        revoke all on public.financial_indicator_sync_state from authenticated;
        revoke all on public.financial_investment_assets from authenticated;
        revoke all on public.financial_investment_movements from authenticated;
    end if;
end
$$;
