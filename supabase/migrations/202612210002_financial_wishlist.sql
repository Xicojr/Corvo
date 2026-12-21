-- Fatia 10: Compras Futuras (Wishlist financeira) com níveis de importância, categoria,
-- conversão em despesa e histórico de snapshots preparado para Price Tracker futuro.

create table if not exists public.financial_wishlist_items (
    id uuid primary key default gen_random_uuid(),
    category_id uuid references public.financial_categories(id) on delete set null,
    name text not null check (char_length(trim(name)) > 0),
    current_price numeric(12, 2) not null check (current_price > 0),
    target_price numeric(12, 2) check (target_price is null or target_price > 0),
    lowest_observed_price numeric(12, 2) not null check (lowest_observed_price > 0),
    currency char(3) not null default 'BRL' check (currency = upper(currency)),
    url text,
    store_name text,
    importance text not null default 'buy_when_possible'
        check (importance in ('essential', 'important', 'buy_when_possible', 'interesting', 'superfluous')),
    status text not null default 'planned'
        check (status in ('planned', 'purchased', 'archived')),
    price_track_enabled boolean not null default false,
    last_price_checked_at timestamptz not null default now(),
    purchased_transaction_id uuid references public.financial_transactions(id) on delete set null,
    purchased_at timestamptz,
    notes text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_financial_wishlist_status_importance
    on public.financial_wishlist_items (status, importance, created_at desc);

create index if not exists idx_financial_wishlist_category_id
    on public.financial_wishlist_items (category_id);

create trigger trg_financial_wishlist_items_updated_at
    before update on public.financial_wishlist_items
    for each row
    execute function public.set_updated_at();

create table if not exists public.financial_wishlist_price_history (
    id uuid primary key default gen_random_uuid(),
    wishlist_item_id uuid not null references public.financial_wishlist_items(id) on delete cascade,
    observed_price numeric(12, 2) not null check (observed_price > 0),
    source text not null default 'manual' check (source in ('manual', 'tracker')),
    observed_at timestamptz not null default now()
);

create index if not exists idx_wishlist_price_history_item_observed
    on public.financial_wishlist_price_history (wishlist_item_id, observed_at desc);

alter table public.financial_wishlist_items enable row level security;
alter table public.financial_wishlist_price_history enable row level security;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
        revoke all on public.financial_wishlist_items from anon;
        revoke all on public.financial_wishlist_price_history from anon;
    end if;

    if exists (select 1 from pg_roles where rolname = 'authenticated') then
        revoke all on public.financial_wishlist_items from authenticated;
        revoke all on public.financial_wishlist_price_history from authenticated;
    end if;
end
$$;
