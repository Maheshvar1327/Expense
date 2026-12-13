"""Automated PDF and CSV expense report generation endpoints."""

from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.routers import get_or_create_default_user
from app.services.currency_service import normalize_currency_code
from app.services.report_service import (
    generate_csv_report,
    generate_pdf_report,
    resolve_report_filters,
)

router = APIRouter(prefix="/reports", tags=["Reports"])


@router.get("/preview")
def preview_report(
    report_type: str = Query(default="monthly", pattern="^(daily|weekly|monthly|custom|category|currency)$"),
    reporting_currency: Optional[str] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    category: Optional[str] = None,
    currency: Optional[str] = None,
    db: Session = Depends(get_db),
):
    """Preview exact report summary and rows prior to PDF/CSV download."""
    user = get_or_create_default_user(db)
    target_currency = normalize_currency_code(reporting_currency) or user.reporting_currency
    rows, summary = resolve_report_filters(
        db=db,
        report_type=report_type,
        reporting_currency=target_currency,
        start_date=start_date,
        end_date=end_date,
        category=category,
        currency=currency,
    )
    return {"summary": summary, "rows": rows}


@router.get("/pdf")
def download_pdf_report(
    report_type: str = Query(default="monthly", pattern="^(daily|weekly|monthly|custom|category|currency)$"),
    reporting_currency: Optional[str] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    category: Optional[str] = None,
    currency: Optional[str] = None,
    db: Session = Depends(get_db),
):
    """Generate and download a PDF expense report matching database records."""
    user = get_or_create_default_user(db)
    target_currency = normalize_currency_code(reporting_currency) or user.reporting_currency
    pdf_bytes = generate_pdf_report(
        db=db,
        report_type=report_type,
        reporting_currency=target_currency,
        start_date=start_date,
        end_date=end_date,
        category=category,
        currency=currency,
    )
    filename = f"ExpenseMate_{report_type}_report_{target_currency}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/csv")
def download_csv_report(
    report_type: str = Query(default="monthly", pattern="^(daily|weekly|monthly|custom|category|currency)$"),
    reporting_currency: Optional[str] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    category: Optional[str] = None,
    currency: Optional[str] = None,
    db: Session = Depends(get_db),
):
    """Generate and download a CSV expense report matching database records."""
    user = get_or_create_default_user(db)
    target_currency = normalize_currency_code(reporting_currency) or user.reporting_currency
    csv_bytes = generate_csv_report(
        db=db,
        report_type=report_type,
        reporting_currency=target_currency,
        start_date=start_date,
        end_date=end_date,
        category=category,
        currency=currency,
    )
    filename = f"ExpenseMate_{report_type}_report_{target_currency}.csv"
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
