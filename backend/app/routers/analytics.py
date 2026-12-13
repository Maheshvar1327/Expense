"""Analytics dashboard endpoints backed by real database calculations."""

from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.routers import get_or_create_default_user
from app.services.analytics_service import compute_analytics
from app.services.currency_service import normalize_currency_code

router = APIRouter(prefix="/analytics", tags=["Analytics"])


@router.get("")
def get_analytics(
    reporting_currency: Optional[str] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    db: Session = Depends(get_db),
):
    """Return calculated KPIs and chart series from stored transactions."""
    user = get_or_create_default_user(db)
    target_currency = (
        normalize_currency_code(reporting_currency) or user.reporting_currency
    )
    return compute_analytics(
        db=db,
        reporting_currency=target_currency,
        start_date=start_date,
        end_date=end_date,
    )
