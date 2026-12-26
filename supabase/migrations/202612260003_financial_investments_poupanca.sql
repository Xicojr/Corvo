-- Fatia 16: Suporte nativo à Poupança (Série BCB 195: 0,5% a.m. + TR quando Selic > 8,5% a.a.)
-- nos indicadores de mercado e no cadastro de ativos de investimento.

alter table public.financial_market_indicators
    drop constraint if exists financial_market_indicators_series_code_check;

alter table public.financial_market_indicators
    add constraint financial_market_indicators_series_code_check
        check (
            series_code in (
                'cdi_daily',
                'cdi_annual',
                'selic_daily',
                'selic_annual',
                'ipca_monthly',
                'poupanca_monthly'
            )
        );

alter table public.financial_indicator_sync_state
    drop constraint if exists financial_indicator_sync_state_series_code_check;

alter table public.financial_indicator_sync_state
    add constraint financial_indicator_sync_state_series_code_check
        check (
            series_code in (
                'cdi_daily',
                'cdi_annual',
                'selic_daily',
                'selic_annual',
                'ipca_monthly',
                'poupanca_monthly'
            )
        );

alter table public.financial_investment_assets
    drop constraint if exists financial_investment_assets_indexer_check;

alter table public.financial_investment_assets
    add constraint financial_investment_assets_indexer_check
        check (indexer in ('cdi', 'selic', 'ipca', 'prefixado', 'poupanca', 'manual'));

alter table public.financial_investment_assets
    drop constraint if exists chk_financial_investment_indexer_rate;

alter table public.financial_investment_assets
    add constraint chk_financial_investment_indexer_rate
        check (
            (indexer in ('cdi', 'prefixado') and indexer_rate is not null)
            or (indexer in ('selic', 'ipca', 'poupanca', 'manual'))
        );
