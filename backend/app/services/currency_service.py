"""Multi-currency conversion service using live exchange-rate APIs (never hardcoded)."""

from datetime import datetime, timedelta, timezone
from typing import Optional, Tuple

import httpx
from sqlalchemy.orm import Session

from app.config import settings
from app.models import ExchangeRateCache

CACHE_TTL_MINUTES = 60


def normalize_currency_code(code: Optional[str]) -> Optional[str]:
    """Normalize currency string to uppercase 3-letter ISO code if plausible."""
    if not code:
        return None
    cleaned = code.strip().upper()
    if len(cleaned) == 3 and cleaned.isalpha():
        return cleaned
    return None


def _get_cached_rate(
    db: Session, base_currency: str, target_currency: str
) -> Optional[ExchangeRateCache]:
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=CACHE_TTL_MINUTES)
    entry = (
        db.query(ExchangeRateCache)
        .filter(
            ExchangeRateCache.base_currency == base_currency,
            ExchangeRateCache.target_currency == target_currency,
        )
        .order_by(ExchangeRateCache.fetched_at.desc())
        .first()
    )
    if not entry:
        return None
    fetched_at = entry.fetched_at
    if fetched_at.tzinfo is None:
        fetched_at = fetched_at.replace(tzinfo=timezone.utc)
    if fetched_at >= cutoff:
        return entry
    return None


def _save_cached_rate(
    db: Session, base_currency: str, target_currency: str, rate: float, source: str
) -> None:
    record = ExchangeRateCache(
        base_currency=base_currency,
        target_currency=target_currency,
        rate=rate,
        source=source,
        fetched_at=datetime.now(timezone.utc),
    )
    db.add(record)
    db.commit()


def fetch_live_exchange_rate(
    db: Session, base_currency: str, target_currency: str
) -> Tuple[Optional[float], Optional[datetime], str]:
    """Fetch live exchange rate from external API with short-lived DB cache.

    Never returns hardcoded rates. Returns (None, None, reason) on outage.
    """
    base = normalize_currency_code(base_currency)
    target = normalize_currency_code(target_currency)
    if not base or not target:
        return None, None, "invalid_currency"

    if base == target:
        return 1.0, datetime.now(timezone.utc), "same_currency"

    cached = _get_cached_rate(db, base, target)
    if cached:
        fetched_at = cached.fetched_at
        if fetched_at.tzinfo is None:
            fetched_at = fetched_at.replace(tzinfo=timezone.utc)
        return float(cached.rate), fetched_at, f"cache:{cached.source}"

    # Primary live provider: open.er-api.com (supports INR, USD, EUR, GBP, SGD, AED, etc.)
    primary_url = f"{settings.EXCHANGE_RATE_API_URL.rstrip('/')}/{base}"
    try:
        with httpx.Client(timeout=8.0) as client:
            resp = client.get(primary_url)
            resp.raise_for_status()
            data = resp.json()
            rates = data.get("rates") or {}
            if target in rates and isinstance(rates[target], (int, float)):
                rate = float(rates[target])
                _save_cached_rate(db, base, target, rate, "open.er-api.com")
                return rate, datetime.now(timezone.utc), "open.er-api.com"
    except Exception:
        pass

    # Secondary live provider: Frankfurter (ECB rates)
    try:
        with httpx.Client(timeout=8.0) as client:
            resp = client.get(
                "https://api.frankfurter.app/latest",
                params={"from": base, "to": target},
            )
            resp.raise_for_status()
            data = resp.json()
            rates = data.get("rates") or {}
            if target in rates and isinstance(rates[target], (int, float)):
                rate = float(rates[target])
                _save_cached_rate(db, base, target, rate, "frankfurter.app")
                return rate, datetime.now(timezone.utc), "frankfurter.app"
    except Exception:
        pass

    return None, None, "service_unavailable"


def convert_expense_amount(
    db: Session,
    amount: Optional[float],
    original_currency: Optional[str],
    reporting_currency: str,
    currency_needs_confirmation: bool = False,
) -> dict:
    """Convert an expense amount to reporting_currency preserving conversion metadata."""
    orig = normalize_currency_code(original_currency)
    target = normalize_currency_code(reporting_currency) or settings.DEFAULT_REPORTING_CURRENCY

    if not orig or currency_needs_confirmation:
        return {
            "converted_amount": None,
            "reporting_currency": target,
            "exchange_rate": None,
            "conversion_date": None,
            "conversion_status": "unknown_currency" if not orig else "pending",
        }

    if amount is None:
        return {
            "converted_amount": None,
            "reporting_currency": target,
            "exchange_rate": None,
            "conversion_date": None,
            "conversion_status": "pending",
        }

    if orig == target:
        return {
            "converted_amount": round(float(amount), 2),
            "reporting_currency": target,
            "exchange_rate": 1.0,
            "conversion_date": datetime.now(timezone.utc),
            "conversion_status": "same_currency",
        }

    rate, conv_date, source = fetch_live_exchange_rate(db, orig, target)
    if rate is None:
        return {
            "converted_amount": None,
            "reporting_currency": target,
            "exchange_rate": None,
            "conversion_date": None,
            "conversion_status": "pending",
            "error": source,
        }

    return {
        "converted_amount": round(float(amount) * rate, 2),
        "reporting_currency": target,
        "exchange_rate": round(rate, 6),
        "conversion_date": conv_date,
        "conversion_status": "converted",
        "source": source,
    }
