"""Real SQL/Python financial analytics calculations over database records."""

from collections import defaultdict
from datetime import date
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session, joinedload

from app.models import Expense, ReviewAlert
from app.services.currency_service import convert_expense_amount


def _effective_amount_in_currency(
    db: Session, expense: Expense, target_currency: str
) -> Optional[float]:
    """Return expense amount in `target_currency`, using stored historical conversion when matching."""
    if expense.reporting_currency == target_currency and expense.converted_amount is not None:
        return float(expense.converted_amount)
    if expense.original_currency == target_currency and expense.total is not None:
        return float(expense.total)
    if expense.total is None or not expense.original_currency or expense.currency_needs_confirmation:
        return None
    res = convert_expense_amount(
        db,
        expense.total,
        expense.original_currency,
        target_currency,
        currency_needs_confirmation=expense.currency_needs_confirmation,
    )
    return res.get("converted_amount")


def compute_analytics(
    db: Session,
    reporting_currency: str,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> Dict[str, Any]:
    """Compute real summary KPIs and chart datasets from stored expenses & alerts."""
    query = db.query(Expense).options(joinedload(Expense.receipt))
    if start_date:
        query = query.filter(Expense.transaction_date >= start_date)
    if end_date:
        query = query.filter(Expense.transaction_date <= end_date)

    expenses: List[Expense] = query.order_by(Expense.transaction_date.asc().nullslast()).all()

    total_expenditure = 0.0
    converted_count = 0
    pending_conversion_count = 0

    monthly_totals: Dict[str, float] = defaultdict(float)
    category_totals: Dict[str, float] = defaultdict(float)
    category_counts: Dict[str, int] = defaultdict(int)
    daily_totals: Dict[str, float] = defaultdict(float)
    currency_counts: Dict[str, int] = defaultdict(int)
    currency_totals: Dict[str, float] = defaultdict(float)
    status_counts: Dict[str, int] = defaultdict(int)

    for exp in expenses:
        status_counts[exp.validation_status] += 1
        orig_curr = exp.original_currency or "UNKNOWN"
        currency_counts[orig_curr] += 1
        if exp.total is not None:
            currency_totals[orig_curr] += float(exp.total)

        amt = _effective_amount_in_currency(db, exp, reporting_currency)
        if amt is None:
            pending_conversion_count += 1
            continue

        converted_count += 1
        total_expenditure += amt
        category_totals[exp.category or "Uncategorized"] += amt
        category_counts[exp.category or "Uncategorized"] += 1

        tx_date = exp.transaction_date or exp.created_at.date()
        month_key = tx_date.strftime("%Y-%m")
        day_key = tx_date.strftime("%Y-%m-%d")
        monthly_totals[month_key] += amt
        daily_totals[day_key] += amt

    num_receipts = len(expenses)
    avg_tx = round(total_expenditure / converted_count, 2) if converted_count > 0 else 0.0

    awaiting_review_count = sum(
        1 for e in expenses if e.validation_status in {"Needs Review", "Unreadable"}
    )
    potential_duplicates_count = sum(
        1 for e in expenses if e.validation_status == "Potential Duplicate"
    )
    missing_receipts_count = sum(
        1 for e in expenses if e.validation_status == "Missing Receipt"
    )
    verified_count = status_counts.get("Verified", 0)
    pending_review_total = num_receipts - verified_count

    open_alerts_count = db.query(ReviewAlert).filter(ReviewAlert.status == "open").count()

    monthly_trend = [
        {"month": m, "amount": round(monthly_totals[m], 2)}
        for m in sorted(monthly_totals.keys())
    ]

    category_breakdown = [
        {
            "category": cat,
            "amount": round(val, 2),
            "count": category_counts[cat],
        }
        for cat, val in sorted(category_totals.items(), key=lambda x: x[1], reverse=True)
    ]

    daily_distribution = [
        {"date": d, "amount": round(daily_totals[d], 2)}
        for d in sorted(daily_totals.keys())[-30:]
    ]

    currency_distribution = [
        {
            "currency": curr,
            "count": cnt,
            "original_total": round(currency_totals[curr], 2),
        }
        for curr, cnt in sorted(currency_counts.items(), key=lambda x: x[1], reverse=True)
    ]

    reviewed_vs_pending = [
        {"name": "Verified", "value": verified_count},
        {"name": "Pending / Flagged", "value": pending_review_total},
    ]

    status_breakdown = [
        {"status": st, "count": cnt}
        for st, cnt in status_counts.items()
    ]

    return {
        "reporting_currency": reporting_currency,
        "date_range": {
            "start_date": start_date.isoformat() if start_date else None,
            "end_date": end_date.isoformat() if end_date else None,
        },
        "summary": {
            "total_expenditure": round(total_expenditure, 2),
            "number_of_receipts": num_receipts,
            "converted_count": converted_count,
            "pending_conversion_count": pending_conversion_count,
            "average_transaction": avg_tx,
            "receipts_awaiting_review": awaiting_review_count,
            "possible_duplicates": potential_duplicates_count,
            "missing_receipts": missing_receipts_count,
            "verified_count": verified_count,
            "open_alerts_count": open_alerts_count,
        },
        "charts": {
            "monthly_trend": monthly_trend,
            "category_breakdown": category_breakdown,
            "daily_distribution": daily_distribution,
            "currency_distribution": currency_distribution,
            "reviewed_vs_pending": reviewed_vs_pending,
            "status_breakdown": status_breakdown,
        },
    }
