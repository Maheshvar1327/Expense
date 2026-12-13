"""Automated PDF (ReportLab) and CSV expense report generation."""

from collections import defaultdict
import csv
from datetime import date, datetime, timedelta, timezone
import io
from typing import Any, Dict, List, Optional, Tuple

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session, joinedload

from app.models import Expense
from app.services.analytics_service import _effective_amount_in_currency


def resolve_report_filters(
    db: Session,
    report_type: str,
    reporting_currency: str,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    category: Optional[str] = None,
    currency: Optional[str] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Fetch matching database records and compute exact report summaries."""
    today = date.today()
    eff_start = start_date
    eff_end = end_date

    if report_type == "daily" and not eff_start:
        eff_start = today
        eff_end = today
    elif report_type == "weekly" and not eff_start:
        eff_start = today - timedelta(days=6)
        eff_end = today
    elif report_type == "monthly" and not eff_start:
        eff_start = date(today.year, today.month, 1)
        eff_end = today

    query = db.query(Expense).options(
        joinedload(Expense.alerts),
        joinedload(Expense.receipt),
        joinedload(Expense.items),
    )
    if eff_start:
        query = query.filter(Expense.transaction_date >= eff_start)
    if eff_end:
        query = query.filter(Expense.transaction_date <= eff_end)
    if category and category.lower() != "all":
        query = query.filter(Expense.category == category)
    if currency and currency.lower() != "all":
        query = query.filter(Expense.original_currency == currency.upper())

    expenses = query.order_by(Expense.transaction_date.desc().nullslast(), Expense.id.desc()).all()

    rows: List[Dict[str, Any]] = []
    total_converted = 0.0
    total_tax_converted = 0.0
    category_totals: Dict[str, float] = defaultdict(float)
    currency_totals: Dict[str, float] = defaultdict(float)
    missing_receipt_count = 0
    warning_count = 0
    pending_conversion_count = 0

    for exp in expenses:
        conv_amt = _effective_amount_in_currency(db, exp, reporting_currency)
        if conv_amt is not None:
            total_converted += conv_amt
            category_totals[exp.category or "Uncategorized"] += conv_amt
        else:
            pending_conversion_count += 1

        if exp.original_currency and exp.total is not None:
            currency_totals[exp.original_currency] += float(exp.total)

        if exp.tax is not None:
            if exp.exchange_rate and exp.reporting_currency == reporting_currency:
                total_tax_converted += float(exp.tax) * float(exp.exchange_rate)
            elif exp.original_currency == reporting_currency:
                total_tax_converted += float(exp.tax)

        open_alerts = [a for a in (exp.alerts or []) if a.status == "open"]
        if open_alerts:
            warning_count += len(open_alerts)
        if exp.validation_status == "Missing Receipt" or exp.receipt_id is None:
            missing_receipt_count += 1

        warnings_text = "; ".join(a.explanation for a in open_alerts) if open_alerts else "None"

        rows.append(
            {
                "id": exp.id,
                "date": exp.transaction_date.isoformat() if exp.transaction_date else "N/A",
                "merchant": exp.merchant or "Unknown Merchant",
                "merchant_address": exp.merchant_address or "",
                "receipt_number": exp.receipt_number or "",
                "category": exp.category or "Uncategorized",
                "original_amount": f"{exp.total:.2f}" if exp.total is not None else "N/A",
                "original_currency": exp.original_currency or "N/A",
                "tax": f"{exp.tax:.2f}" if exp.tax is not None else "N/A",
                "converted_amount": f"{conv_amt:.2f}" if conv_amt is not None else "Pending",
                "reporting_currency": reporting_currency,
                "exchange_rate": f"{exp.exchange_rate:.4f}" if exp.exchange_rate is not None else "N/A",
                "payment_method": exp.payment_method or "N/A",
                "validation_status": exp.validation_status,
                "has_receipt": "Yes" if exp.receipt_id else "Missing",
                "warnings": warnings_text,
            }
        )

    summary = {
        "report_type": report_type,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "start_date": eff_start.isoformat() if eff_start else "All",
        "end_date": eff_end.isoformat() if eff_end else "All",
        "reporting_currency": reporting_currency,
        "total_expenditure": round(total_converted, 2),
        "total_tax_converted": round(total_tax_converted, 2),
        "transaction_count": len(rows),
        "pending_conversion_count": pending_conversion_count,
        "missing_receipt_count": missing_receipt_count,
        "open_warnings_count": warning_count,
        "category_breakdown": [
            {"category": k, "amount": round(v, 2)}
            for k, v in sorted(category_totals.items(), key=lambda x: x[1], reverse=True)
        ],
        "currency_breakdown": [
            {"currency": k, "original_total": round(v, 2)}
            for k, v in sorted(currency_totals.items())
        ],
    }
    return rows, summary


def generate_csv_report(
    db: Session,
    report_type: str,
    reporting_currency: str,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    category: Optional[str] = None,
    currency: Optional[str] = None,
) -> bytes:
    """Generate a UTF-8 CSV report matching stored database records."""
    rows, summary = resolve_report_filters(
        db, report_type, reporting_currency, start_date, end_date, category, currency
    )
    output = io.StringIO()
    writer = csv.writer(output)

    # Metadata header rows
    writer.writerow(["ExpenseMate AI - Expense Report"])
    writer.writerow(["Report Type", summary["report_type"].title()])
    writer.writerow(["Date Range", f"{summary['start_date']} to {summary['end_date']}"])
    writer.writerow(["Reporting Currency", summary["reporting_currency"]])
    writer.writerow(["Total Expenditure", f"{summary['reporting_currency']} {summary['total_expenditure']:.2f}"])
    writer.writerow(["Transactions", summary["transaction_count"]])
    writer.writerow(["Missing Receipt Records", summary["missing_receipt_count"]])
    writer.writerow(["Open Validation Warnings", summary["open_warnings_count"]])
    writer.writerow([])

    headers = [
        "Expense ID",
        "Transaction Date",
        "Merchant",
        "Merchant Address",
        "Receipt Number",
        "Category",
        "Original Amount",
        "Original Currency",
        "Tax Amount",
        "Converted Amount",
        "Reporting Currency",
        "Exchange Rate",
        "Payment Method",
        "Validation Status",
        "Receipt Attached",
        "Validation Warnings",
    ]
    writer.writerow(headers)

    for r in rows:
        writer.writerow(
            [
                r["id"],
                r["date"],
                r["merchant"],
                r["merchant_address"],
                r["receipt_number"],
                r["category"],
                r["original_amount"],
                r["original_currency"],
                r["tax"],
                r["converted_amount"],
                r["reporting_currency"],
                r["exchange_rate"],
                r["payment_method"],
                r["validation_status"],
                r["has_receipt"],
                r["warnings"],
            ]
        )

    return output.getvalue().encode("utf-8-sig")


def generate_pdf_report(
    db: Session,
    report_type: str,
    reporting_currency: str,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    category: Optional[str] = None,
    currency: Optional[str] = None,
) -> bytes:
    """Generate a polished navy/violet financial SaaS PDF report using ReportLab."""
    rows, summary = resolve_report_filters(
        db, report_type, reporting_currency, start_date, end_date, category, currency
    )

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=landscape(A4),
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
    )

    styles = getSampleStyleSheet()
    navy = colors.HexColor("#0F172A")
    violet = colors.HexColor("#6D28D9")
    soft_bg = colors.HexColor("#F1F5F9")
    border_col = colors.HexColor("#CBD5E1")

    title_style = ParagraphStyle(
        "ReportTitle",
        parent=styles["Heading1"],
        fontSize=18,
        textColor=navy,
        spaceAfter=4,
    )
    sub_style = ParagraphStyle(
        "ReportSub",
        parent=styles["Normal"],
        fontSize=9.5,
        textColor=colors.HexColor("#475569"),
        spaceAfter=10,
    )
    section_style = ParagraphStyle(
        "SectionHdr",
        parent=styles["Heading2"],
        fontSize=12,
        textColor=navy,
        spaceBefore=8,
        spaceAfter=6,
    )
    cell_style = ParagraphStyle(
        "CellText",
        parent=styles["Normal"],
        fontSize=8,
        leading=10,
        textColor=navy,
    )

    elements: List[Any] = []
    elements.append(Paragraph("ExpenseMate AI — Financial Expense Report", title_style))
    elements.append(
        Paragraph(
            f"Type: <b>{summary['report_type'].title()}</b> | Date Range: <b>{summary['start_date']} to {summary['end_date']}</b> | "
            f"Reporting Currency: <b>{summary['reporting_currency']}</b> | Generated: {summary['generated_at']}",
            sub_style,
        )
    )

    # KPI Summary Table
    kpi_data = [
        [
            "Total Expenditure",
            "Total Transactions",
            "Missing Receipts",
            "Open Warnings",
            "Pending Conversions",
        ],
        [
            f"{summary['reporting_currency']} {summary['total_expenditure']:,.2f}",
            str(summary["transaction_count"]),
            str(summary["missing_receipt_count"]),
            str(summary["open_warnings_count"]),
            str(summary["pending_conversion_count"]),
        ],
    ]
    kpi_table = Table(kpi_data, colWidths=[55 * mm, 45 * mm, 45 * mm, 45 * mm, 50 * mm])
    kpi_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), navy),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, 0), 9),
                ("BACKGROUND", (0, 1), (-1, 1), soft_bg),
                ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 1), (-1, 1), 11),
                ("TEXTCOLOR", (0, 1), (0, 1), violet),
                ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ("GRID", (0, 0), (-1, -1), 0.5, border_col),
            ]
        )
    )
    elements.append(kpi_table)
    elements.append(Spacer(1, 8))

    # Category Breakdown
    if summary["category_breakdown"]:
        elements.append(Paragraph("Category Breakdown", section_style))
        cat_rows = [["Category", f"Amount ({summary['reporting_currency']})"]]
        for item in summary["category_breakdown"]:
            cat_rows.append([item["category"], f"{item['amount']:,.2f}"])
        cat_table = Table(cat_rows, colWidths=[90 * mm, 50 * mm])
        cat_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), violet),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                    ("ALIGN", (1, 1), (1, -1), "RIGHT"),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, soft_bg]),
                    ("GRID", (0, 0), (-1, -1), 0.4, border_col),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        elements.append(cat_table)
        elements.append(Spacer(1, 10))

    # Detailed Transactions Table
    elements.append(Paragraph("Transaction Details & Validation Status", section_style))
    if not rows:
        elements.append(Paragraph("No transactions match the selected report criteria.", cell_style))
    else:
        tx_data = [
            [
                "ID",
                "Date",
                "Merchant",
                "Category",
                "Original",
                "Tax",
                f"Converted ({summary['reporting_currency']})",
                "Status",
                "Warnings / Notes",
            ]
        ]
        for r in rows:
            tx_data.append(
                [
                    str(r["id"]),
                    r["date"],
                    Paragraph(r["merchant"][:45], cell_style),
                    Paragraph(r["category"], cell_style),
                    f"{r['original_currency']} {r['original_amount']}",
                    r["tax"],
                    r["converted_amount"],
                    r["validation_status"],
                    Paragraph(r["warnings"][:130], cell_style),
                ]
            )

        tx_table = Table(
            tx_data,
            colWidths=[12 * mm, 22 * mm, 38 * mm, 30 * mm, 26 * mm, 16 * mm, 28 * mm, 28 * mm, 66 * mm],
            repeatRows=1,
        )
        tx_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), navy),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 8),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, soft_bg]),
                    ("GRID", (0, 0), (-1, -1), 0.4, border_col),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ]
            )
        )
        elements.append(tx_table)

    doc.build(elements)
    return buffer.getvalue()
