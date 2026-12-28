"""Official Banco Central do Brasil (SGS) market indicators sync & yield engine.

Fetches CDI daily (series 12), CDI annualized (4389), Selic daily (11),
Selic Meta (432), and IPCA monthly (433) from api.bcb.gov.br with automatic
once-per-day caching in PostgreSQL and graceful offline fallback.
"""

from __future__ import annotations

import json
import logging
import time
import urllib.error
import urllib.request
from calendar import monthrange
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any

import psycopg

from app.services.activity_log import record_external_api_call

logger = logging.getLogger(__name__)

_BCB_SERIES_CODES: dict[str, int] = {
    "cdi_daily": 12,
    "cdi_annual": 4389,
    "selic_daily": 11,
    "selic_annual": 432,
    "ipca_monthly": 433,
    "poupanca_monthly": 195,
}

_BCB_TIMEOUT_SECONDS = 6.0
_FAILED_RETRY_COOLDOWN = timedelta(hours=2)
_DEFAULT_LOOKBACK_DAYS = 180
_MAX_LOOKBACK_DAYS = 365 * 5
_TWO_PLACES = Decimal("0.01")
_ZERO = Decimal("0.00")


@dataclass(slots=True)
class MarketIndicatorsSnapshot:
    """Cached macroeconomic rates loaded from PostgreSQL for valuation."""

    cdi_daily: dict[date, Decimal] = field(default_factory=dict)
    selic_daily: dict[date, Decimal] = field(default_factory=dict)
    ipca_monthly: dict[tuple[int, int], Decimal] = field(default_factory=dict)
    poupanca_monthly: dict[date, Decimal] = field(default_factory=dict)
    cdi_annual: Decimal | None = None
    cdi_annual_date: date | None = None
    selic_annual: Decimal | None = None
    selic_annual_date: date | None = None
    ipca_latest_monthly: Decimal | None = None
    ipca_latest_date: date | None = None
    poupanca_latest_monthly: Decimal | None = None
    poupanca_latest_date: date | None = None
    last_synced_on: date | None = None


@dataclass(slots=True)
class AssetValuation:
    """Computed balance, yield, and estimated net value for an investment asset."""

    total_contributions: Decimal
    total_redemptions: Decimal
    total_dividends: Decimal
    net_invested: Decimal
    gross_balance: Decimal
    gross_yield: Decimal
    return_pct: float
    ir_rate_pct: float
    estimated_ir: Decimal
    estimated_net_balance: Decimal
    movement_count: int


def _parse_bcb_date(raw: str) -> date | None:
    parts = raw.strip().split("/")
    if len(parts) != 3:
        return None
    try:
        day_i, month_i, year_i = int(parts[0]), int(parts[1]), int(parts[2])
        return date(year_i, month_i, day_i)
    except ValueError:
        return None


def _format_bcb_date(target: date) -> str:
    return target.strftime("%d/%m/%Y")


def fetch_bcb_series(
    series_key: str,
    *,
    start_date: date | None = None,
    end_date: date | None = None,
    last_n: int | None = None,
) -> list[tuple[date, Decimal]]:
    """Fetch official points from Banco Central SGS REST API."""
    sgs_id = _BCB_SERIES_CODES[series_key]
    if last_n is not None:
        url = (
            f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{sgs_id}"
            f"/dados/ultimos/{last_n}?formato=json"
        )
    else:
        assert start_date is not None and end_date is not None
        url = (
            f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{sgs_id}/dados"
            f"?formato=json&dataInicial={_format_bcb_date(start_date)}"
            f"&dataFinal={_format_bcb_date(end_date)}"
        )

    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "CorvoFinance/1.0",
            "Accept": "application/json",
        },
    )
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=_BCB_TIMEOUT_SECONDS) as resp:
            status_code = getattr(resp, "status", 200)
            payload = json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        duration_ms = int((time.perf_counter() - started) * 1000)
        http_code = exc.code if isinstance(exc, urllib.error.HTTPError) else None
        record_external_api_call(
            provider="bcb_sgs",
            module="investments",
            action=f"bcb_sgs.series_{sgs_id}",
            path=f"api.bcb.gov.br/sgs.{sgs_id}",
            status="error",
            status_code=http_code,
            duration_ms=duration_ms,
            summary=f"Falha ao consultar BCB SGS série {sgs_id} ({series_key})",
            metadata={"series_key": series_key, "sgs_id": sgs_id, "error_type": type(exc).__name__},
        )
        raise

    duration_ms = int((time.perf_counter() - started) * 1000)
    record_external_api_call(
        provider="bcb_sgs",
        module="investments",
        action=f"bcb_sgs.series_{sgs_id}",
        path=f"api.bcb.gov.br/sgs.{sgs_id}",
        status="success",
        status_code=status_code,
        duration_ms=duration_ms,
        summary=f"Consulta BCB SGS série {sgs_id} ({series_key}) · {len(payload) if isinstance(payload, list) else 0} pontos",
        metadata={"series_key": series_key, "sgs_id": sgs_id},
    )

    if not isinstance(payload, list):
        return []

    points: list[tuple[date, Decimal]] = []
    for item in payload:
        if not isinstance(item, dict):
            continue
        parsed_date = _parse_bcb_date(str(item.get("data", "")))
        raw_val = str(item.get("valor", "")).strip().replace(",", ".")
        if parsed_date is None or not raw_val:
            continue
        try:
            parsed_val = Decimal(raw_val)
        except InvalidOperation:
            logger.debug("Valor inválido ignorado na série BCB %s: %s", series_key, raw_val)
            continue
        points.append((parsed_date, parsed_val))

    points.sort(key=lambda pair: pair[0])
    return points


def ensure_indicators_fresh(
    conn: psycopg.Connection,
    *,
    reference_date: date,
    earliest_needed_date: date | None = None,
) -> None:
    """Automatically refresh BCB indicators at most once per day (or when backfilling older movements)."""
    min_floor = reference_date - timedelta(days=_MAX_LOOKBACK_DAYS)
    desired_start = reference_date - timedelta(days=_DEFAULT_LOOKBACK_DAYS)
    if earliest_needed_date is not None:
        desired_start = min(desired_start, earliest_needed_date - timedelta(days=5))
    desired_start = max(desired_start, min_floor)

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT series_code, last_synced_on, last_attempt_at, latest_rate_date
            FROM public.financial_indicator_sync_state
            """
        )
        sync_rows = {row["series_code"]: row for row in cur.fetchall()}

        cur.execute(
            """
            SELECT series_code, MIN(rate_date) AS min_date, MAX(rate_date) AS max_date
            FROM public.financial_market_indicators
            GROUP BY series_code
            """
        )
        bounds_rows = {row["series_code"]: row for row in cur.fetchall()}

    now_utc = datetime.now(UTC)

    for series_key in _BCB_SERIES_CODES:
        state = sync_rows.get(series_key)
        bounds = bounds_rows.get(series_key)

        needs_daily_refresh = state is None or state["last_synced_on"] < reference_date
        needs_backfill = (
            series_key in ("cdi_daily", "selic_daily", "ipca_monthly", "poupanca_monthly")
            and (
                bounds is None
                or bounds["min_date"] is None
                or (
                    earliest_needed_date is not None
                    and bounds["min_date"] > earliest_needed_date + timedelta(days=35)
                )
            )
        )

        if not needs_daily_refresh and not needs_backfill:
            continue

        if (
            state is not None
            and not needs_backfill
            and state["last_attempt_at"] is not None
            and now_utc - state["last_attempt_at"] < _FAILED_RETRY_COOLDOWN
            and state["last_synced_on"] < reference_date
        ):
            continue

        try:
            if series_key in ("cdi_annual", "selic_annual"):
                points = fetch_bcb_series(series_key, last_n=5)
            else:
                fetch_start = desired_start
                if (
                    not needs_backfill
                    and bounds is not None
                    and bounds["max_date"] is not None
                ):
                    fetch_start = max(
                        desired_start,
                        bounds["max_date"] - timedelta(days=10),
                    )
                points = fetch_bcb_series(
                    series_key,
                    start_date=fetch_start,
                    end_date=reference_date,
                )
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            logger.warning("Falha ao sincronizar série BCB %s: %s", series_key, exc)
            with conn.transaction(), conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO public.financial_indicator_sync_state (
                        series_code, last_synced_on, last_attempt_at
                    )
                    VALUES (%(series_code)s, %(fallback_date)s, now())
                    ON CONFLICT (series_code) DO UPDATE
                    SET last_attempt_at = now()
                    """,
                    {
                        "series_code": series_key,
                        "fallback_date": date(2000, 1, 1),
                    },
                )
            continue

        latest_date = points[-1][0] if points else (
            bounds["max_date"] if bounds else None
        )
        latest_val = points[-1][1] if points else None

        with conn.transaction(), conn.cursor() as cur:
            if points:
                cur.executemany(
                    """
                    INSERT INTO public.financial_market_indicators (
                        series_code, rate_date, rate_value, fetched_at
                    )
                    VALUES (%(series_code)s, %(rate_date)s, %(rate_value)s, now())
                    ON CONFLICT (series_code, rate_date) DO UPDATE
                    SET rate_value = EXCLUDED.rate_value,
                        fetched_at = now()
                    """,
                    [
                        {
                            "series_code": series_key,
                            "rate_date": dt,
                            "rate_value": val,
                        }
                        for dt, val in points
                    ],
                )

            cur.execute(
                """
                INSERT INTO public.financial_indicator_sync_state (
                    series_code, last_synced_on, last_attempt_at,
                    latest_rate_date, latest_rate_value
                )
                VALUES (
                    %(series_code)s, %(synced_on)s, now(),
                    %(latest_date)s, %(latest_val)s
                )
                ON CONFLICT (series_code) DO UPDATE
                SET last_synced_on = EXCLUDED.last_synced_on,
                    last_attempt_at = now(),
                    latest_rate_date = COALESCE(EXCLUDED.latest_rate_date, financial_indicator_sync_state.latest_rate_date),
                    latest_rate_value = COALESCE(EXCLUDED.latest_rate_value, financial_indicator_sync_state.latest_rate_value)
                """,
                {
                    "series_code": series_key,
                    "synced_on": reference_date,
                    "latest_date": latest_date,
                    "latest_val": latest_val,
                },
            )


def load_market_indicators(
    conn: psycopg.Connection,
    *,
    reference_date: date,
    earliest_needed_date: date | None = None,
    sync_remote: bool = True,
) -> MarketIndicatorsSnapshot:
    """Load cached BCB indicators from PostgreSQL, triggering automatic daily sync if needed."""
    if sync_remote:
        ensure_indicators_fresh(
            conn,
            reference_date=reference_date,
            earliest_needed_date=earliest_needed_date,
        )

    snapshot = MarketIndicatorsSnapshot()
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT series_code, rate_date, rate_value
            FROM public.financial_market_indicators
            WHERE rate_date <= %(ref_date)s
            ORDER BY rate_date ASC
            """,
            {"ref_date": reference_date},
        )
        rows = cur.fetchall()

        cur.execute(
            """
            SELECT MAX(last_synced_on) AS last_synced_on
            FROM public.financial_indicator_sync_state
            WHERE last_synced_on > DATE '2000-01-01'
            """
        )
        sync_row = cur.fetchone()
        if sync_row and sync_row["last_synced_on"] is not None:
            snapshot.last_synced_on = sync_row["last_synced_on"]

    for row in rows:
        code = row["series_code"]
        dt: date = row["rate_date"]
        val: Decimal = row["rate_value"]
        if code == "cdi_daily":
            snapshot.cdi_daily[dt] = val
        elif code == "selic_daily":
            snapshot.selic_daily[dt] = val
        elif code == "ipca_monthly":
            snapshot.ipca_monthly[(dt.year, dt.month)] = val
            snapshot.ipca_latest_monthly = val
            snapshot.ipca_latest_date = dt
        elif code == "poupanca_monthly":
            snapshot.poupanca_monthly[dt] = val
            snapshot.poupanca_latest_monthly = val
            snapshot.poupanca_latest_date = dt
        elif code == "cdi_annual":
            snapshot.cdi_annual = val
            snapshot.cdi_annual_date = dt
        elif code == "selic_annual":
            snapshot.selic_annual = val
            snapshot.selic_annual_date = dt

    return snapshot


def _regressive_ir_rate(days_held: int) -> Decimal:
    """Brazilian regressive Fixed Income IR rate by holding period in days."""
    if days_held <= 180:
        return Decimal("0.225")
    if days_held <= 360:
        return Decimal("0.200")
    if days_held <= 720:
        return Decimal("0.175")
    return Decimal("0.150")


def _quantize_money(value: Decimal) -> Decimal:
    return value.quantize(_TWO_PLACES, rounding=ROUND_HALF_UP)


def _next_anniversary_date(current_cycle_start: date, anchor_day: int) -> date:
    """Advance one calendar month, clamping anchor_day to the target month's last day."""
    year = current_cycle_start.year + (1 if current_cycle_start.month == 12 else 0)
    month = 1 if current_cycle_start.month == 12 else current_cycle_start.month + 1
    day = min(anchor_day, monthrange(year, month)[1])
    return date(year, month, day)


def _fallback_poupanca_monthly_pct(selic_annual: Decimal | None) -> float:
    """Legal Brazilian Poupança base monthly % (0.5% if Selic > 8.5% a.a., else 70% of Selic)."""
    if selic_annual is None or selic_annual > Decimal("8.5"):
        return 0.5
    return ((1.0 + 0.70 * float(selic_annual) / 100.0) ** (1.0 / 12.0) - 1.0) * 100.0


def _poupanca_rate_for_cycle(
    cycle_start: date,
    indicators: MarketIndicatorsSnapshot,
) -> float:
    """Resolve official BCB 195 monthly % for a Poupança anniversary cycle."""
    for offset in range(5):
        val = indicators.poupanca_monthly.get(cycle_start - timedelta(days=offset))
        if val is not None:
            return float(val)
    if indicators.poupanca_latest_monthly is not None:
        return float(indicators.poupanca_latest_monthly)
    return _fallback_poupanca_monthly_pct(indicators.selic_annual)


def _evaluate_poupanca_balance(
    relevant: list[dict[str, Any]],
    indicators: MarketIndicatorsSnapshot,
    *,
    as_of_date: date,
    manual_balance: Decimal | None,
    manual_balance_on: date | None,
    use_anchor: bool,
) -> Decimal:
    """Simulate Poupança balance crediting full monthly cycles on each deposit's anniversary."""
    # Each lot is [amount, anchor_day, cycle_start]
    lots: list[list[Any]] = []

    def _advance_lots_up_to(target_day: date) -> None:
        for lot in lots:
            if lot[0] <= 0.0:
                continue
            while True:
                next_anniv = _next_anniversary_date(lot[2], lot[1])
                if next_anniv > target_day:
                    break
                rate_pct = _poupanca_rate_for_cycle(lot[2], indicators)
                lot[0] *= 1.0 + rate_pct / 100.0
                lot[2] = next_anniv

    if use_anchor:
        assert manual_balance is not None and manual_balance_on is not None
        if manual_balance > _ZERO:
            lots.append([float(manual_balance), manual_balance_on.day, manual_balance_on])
        future_movs = [m for m in relevant if m["occurred_on"] > manual_balance_on]
    else:
        future_movs = relevant

    for mov in future_movs:
        mov_day: date = mov["occurred_on"]
        _advance_lots_up_to(mov_day)
        amt = float(mov["amount"])
        if mov["movement_type"] in ("contribution", "dividend"):
            lots.append([amt, mov_day.day, mov_day])
        else:
            remaining = amt
            for lot in lots:
                if remaining <= 0.0:
                    break
                take = min(lot[0], remaining)
                lot[0] -= take
                remaining -= take

    _advance_lots_up_to(as_of_date)
    total = sum(lot[0] for lot in lots if lot[0] > 0.0)
    return _quantize_money(Decimal(str(max(0.0, total))))


def evaluate_asset_position(
    asset: dict[str, Any],
    movements: list[dict[str, Any]],
    indicators: MarketIndicatorsSnapshot,
    *,
    as_of_date: date,
) -> AssetValuation:
    """Compute gross/net balance and yield for an asset as of as_of_date."""
    relevant = [m for m in movements if m["occurred_on"] <= as_of_date]
    total_contributions = sum(
        (m["amount"] for m in relevant if m["movement_type"] == "contribution"),
        _ZERO,
    )
    total_redemptions = sum(
        (m["amount"] for m in relevant if m["movement_type"] == "redemption"),
        _ZERO,
    )
    total_dividends = sum(
        (m["amount"] for m in relevant if m["movement_type"] == "dividend"),
        _ZERO,
    )
    net_invested = max(_ZERO, total_contributions - total_redemptions)

    indexer: str = asset["indexer"]
    indexer_rate: Decimal | None = asset.get("indexer_rate")
    tax_exempt: bool = bool(asset.get("tax_exempt", False))
    manual_balance: Decimal | None = asset.get("manual_balance")
    manual_balance_on: date | None = asset.get("manual_balance_on")

    use_anchor = (
        manual_balance is not None
        and manual_balance_on is not None
        and manual_balance_on <= as_of_date
    )

    if indexer == "manual":
        if use_anchor:
            assert manual_balance is not None and manual_balance_on is not None
            bal = float(manual_balance)
            for mov in relevant:
                if mov["occurred_on"] <= manual_balance_on:
                    continue
                if mov["movement_type"] in ("contribution", "dividend"):
                    bal += float(mov["amount"])
                else:
                    bal = max(0.0, bal - float(mov["amount"]))
            gross_balance = _quantize_money(Decimal(str(max(0.0, bal))))
        else:
            gross_balance = _quantize_money(
                max(_ZERO, total_contributions + total_dividends - total_redemptions)
            )
    elif indexer == "poupanca":
        gross_balance = _evaluate_poupanca_balance(
            relevant,
            indicators,
            as_of_date=as_of_date,
            manual_balance=manual_balance,
            manual_balance_on=manual_balance_on,
            use_anchor=use_anchor,
        )
    else:
        by_day: dict[date, list[dict[str, Any]]] = {}
        start_day: date | None = None
        if use_anchor:
            assert manual_balance is not None and manual_balance_on is not None
            bal = float(manual_balance)
            start_day = manual_balance_on
            for mov in relevant:
                if mov["occurred_on"] > manual_balance_on:
                    by_day.setdefault(mov["occurred_on"], []).append(mov)
        else:
            bal = 0.0
            if relevant:
                start_day = relevant[0]["occurred_on"]
                for mov in relevant:
                    by_day.setdefault(mov["occurred_on"], []).append(mov)

        if start_day is not None and start_day <= as_of_date:
            pct_multiplier = float(indexer_rate or Decimal(100)) / 100.0
            fixed_daily_factor = (
                (1.0 + float(indexer_rate) / 100.0) ** (1.0 / 252.0)
                if indexer == "prefixado" and indexer_rate is not None
                else 1.0
            )
            ipca_spread_daily = (
                (1.0 + float(indexer_rate) / 100.0) ** (1.0 / 252.0) - 1.0
                if indexer == "ipca" and indexer_rate is not None
                else 0.0
            )

            cursor_day = start_day
            while cursor_day <= as_of_date:
                # Apply yield for business days strictly after the starting/deposit day
                if bal > 0.0 and cursor_day > start_day:
                    if indexer == "cdi":
                        daily_pct = indicators.cdi_daily.get(cursor_day)
                        if daily_pct is not None:
                            bal *= 1.0 + (float(daily_pct) / 100.0) * pct_multiplier
                    elif indexer == "selic":
                        daily_pct = indicators.selic_daily.get(cursor_day)
                        if daily_pct is not None:
                            bal *= 1.0 + (float(daily_pct) / 100.0) * pct_multiplier
                    elif indexer == "prefixado":
                        if cursor_day.weekday() < 5:
                            bal *= fixed_daily_factor
                    elif indexer == "ipca" and cursor_day.weekday() < 5:
                        monthly_ipca = indicators.ipca_monthly.get(
                            (cursor_day.year, cursor_day.month),
                            indicators.ipca_latest_monthly,
                        )
                        ipca_daily = (
                            (1.0 + float(monthly_ipca) / 100.0) ** (1.0 / 21.0) - 1.0
                            if monthly_ipca is not None
                            else 0.0
                        )
                        bal *= (1.0 + ipca_daily) * (1.0 + ipca_spread_daily)

                for mov in by_day.get(cursor_day, ()):
                    if mov["movement_type"] in ("contribution", "dividend"):
                        bal += float(mov["amount"])
                    else:
                        bal = max(0.0, bal - float(mov["amount"]))

                cursor_day += timedelta(days=1)

        gross_balance = _quantize_money(Decimal(str(max(0.0, bal))))

    gross_yield = _quantize_money(gross_balance - net_invested)
    return_pct = (
        round(float((gross_yield / net_invested) * 100), 2)
        if net_invested > _ZERO
        else 0.0
    )

    if indexer in ("manual", "poupanca") or tax_exempt or gross_yield <= _ZERO:
        ir_rate_pct = 0.0
        estimated_ir = _ZERO
        estimated_net_balance = gross_balance
    else:
        first_contrib_date = next(
            (m["occurred_on"] for m in relevant if m["movement_type"] == "contribution"),
            manual_balance_on or as_of_date,
        )
        days_held = max(0, (as_of_date - first_contrib_date).days)
        ir_rate = _regressive_ir_rate(days_held)
        ir_rate_pct = float(ir_rate * 100)
        estimated_ir = _quantize_money(gross_yield * ir_rate)
        estimated_net_balance = _quantize_money(gross_balance - estimated_ir)

    return AssetValuation(
        total_contributions=_quantize_money(total_contributions),
        total_redemptions=_quantize_money(total_redemptions),
        total_dividends=_quantize_money(total_dividends),
        net_invested=_quantize_money(net_invested),
        gross_balance=gross_balance,
        gross_yield=gross_yield,
        return_pct=return_pct,
        ir_rate_pct=ir_rate_pct,
        estimated_ir=estimated_ir,
        estimated_net_balance=estimated_net_balance,
        movement_count=len(relevant),
    )
