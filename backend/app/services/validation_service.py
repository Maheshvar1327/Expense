"""Intelligent expense validation and review alert engine."""

from datetime import timedelta
from typing import List, Optional, Tuple
import re

from sqlalchemy.orm import Session

from app.models import Expense, ExpenseItem, Receipt, ReviewAlert

# Sharpness variance threshold below which an image is flagged as likely blurry
BLUR_SCORE_THRESHOLD = 35.0


def _normalize_merchant(name: Optional[str]) -> str:
    if not name:
        return ""
    return re.sub(r"[^a-z0-9]", "", name.lower())


def run_validation_for_expense(
    db: Session,
    expense: Expense,
    receipt: Optional[Receipt] = None,
    items: Optional[List[ExpenseItem]] = None,
    readability_status: Optional[str] = None,
    readability_notes: Optional[str] = None,
    extraction_confidence: Optional[float] = None,
    has_missing_receipt: bool = False,
) -> Tuple[str, List[ReviewAlert]]:
    """Evaluate an expense against all validation rules and persist open ReviewAlerts.

    Important: Alerts are review indicators, never automatic fraud rejections.
    """
    # Clear existing open alerts on this expense before re-evaluating
    db.query(ReviewAlert).filter(
        ReviewAlert.expense_id == expense.id,
        ReviewAlert.status == "open",
    ).delete(synchronize_session=False)

    created_alerts: List[ReviewAlert] = []
    if items is None:
        items = list(expense.items or [])
    if receipt is None and expense.receipt_id:
        receipt = db.query(Receipt).filter(Receipt.id == expense.receipt_id).first()

    def add_alert(
        alert_type: str,
        severity: str,
        explanation: str,
        related_expense_id: Optional[int] = None,
    ) -> None:
        alert = ReviewAlert(
            expense_id=expense.id,
            receipt_id=receipt.id if receipt else None,
            related_expense_id=related_expense_id,
            alert_type=alert_type,
            severity=severity,
            explanation=explanation,
            status="open",
        )
        db.add(alert)
        created_alerts.append(alert)

    is_unreadable = False
    is_duplicate = False
    is_missing_receipt = False
    needs_review = False

    # ------------------------------------------------------------------
    # A. BLURRY / UNREADABLE RECEIPTS
    # ------------------------------------------------------------------
    if receipt:
        effective_readability = readability_status or receipt.readability_status
        effective_conf = (
            extraction_confidence
            if extraction_confidence is not None
            else receipt.extraction_confidence
        )
        if effective_readability == "unreadable":
            is_unreadable = True
            detail = readability_notes or "The uploaded receipt image/document could not be read reliably."
            add_alert(
                "blurry_receipt",
                "high",
                f"Receipt flagged as unreadable: {detail} Please upload a clearer, well-lit photo or verify the fields manually.",
            )
        elif receipt.blur_score is not None and receipt.blur_score < BLUR_SCORE_THRESHOLD:
            needs_review = True
            add_alert(
                "blurry_receipt",
                "medium",
                f"Image sharpness score is low ({receipt.blur_score:.1f} < {BLUR_SCORE_THRESHOLD}). Text may be blurry; please verify extracted values or upload a clearer photo.",
            )
        elif effective_readability == "partially_readable" or (
            effective_conf is not None and effective_conf < 0.65
        ):
            needs_review = True
            add_alert(
                "blurry_receipt",
                "low",
                f"Receipt was only partially readable (confidence: {int((effective_conf or 0) * 100)}%). {readability_notes or 'Please double-check extracted values.'}",
            )

    # ------------------------------------------------------------------
    # MISSING RECEIPT CHECK
    # ------------------------------------------------------------------
    if has_missing_receipt or (expense.receipt_id is None and expense.validation_status == "Missing Receipt"):
        is_missing_receipt = True
        add_alert(
            "missing_receipt",
            "medium",
            "No supporting receipt document is attached to this transaction. Attach a receipt image or PDF to complete audit documentation.",
        )

    # ------------------------------------------------------------------
    # B. MISSING INFORMATION
    # ------------------------------------------------------------------
    missing_critical: list[str] = []
    if not expense.merchant or not expense.merchant.strip():
        missing_critical.append("merchant name")
    if expense.transaction_date is None:
        missing_critical.append("transaction date")
    if expense.total is None:
        missing_critical.append("final amount")
    if not expense.original_currency:
        missing_critical.append("currency")

    if missing_critical:
        needs_review = True
        add_alert(
            "missing_info",
            "high",
            f"Missing critical transaction fields: {', '.join(missing_critical)}. Please review the receipt and fill in unavailable details.",
        )

    if expense.tax is None and expense.total is not None:
        # Tax is often absent on small receipts; flag as low-severity review note unless everything else is clear
        add_alert(
            "missing_info",
            "low",
            "Tax amount was not itemized or detected on this receipt. Confirm whether tax is included or zero.",
        )

    if expense.currency_needs_confirmation:
        needs_review = True
        add_alert(
            "currency_confirmation",
            "medium",
            f"Currency symbol or code ({expense.original_currency or 'unknown'}) requires user confirmation before conversion can be finalized.",
        )

    if expense.conversion_status == "pending" and expense.original_currency and not expense.currency_needs_confirmation:
        needs_review = True
        add_alert(
            "conversion_pending",
            "low",
            f"Currency conversion from {expense.original_currency} to {expense.reporting_currency} is pending because the live exchange-rate service was unavailable.",
        )

    # ------------------------------------------------------------------
    # C. DUPLICATE RECEIPTS (File Hash + Metadata Matching)
    # ------------------------------------------------------------------
    if receipt:
        same_hash_receipts = (
            db.query(Receipt)
            .filter(
                Receipt.file_hash == receipt.file_hash,
                Receipt.id != receipt.id,
                Receipt.processing_status != "failed",
            )
            .all()
        )
        if same_hash_receipts:
            is_duplicate = True
            dup_ids = [r.id for r in same_hash_receipts]
            linked_exp = (
                db.query(Expense)
                .filter(Expense.receipt_id.in_(dup_ids), Expense.id != expense.id)
                .first()
            )
            add_alert(
                "potential_duplicate",
                "high",
                f"Exact file duplicate detected: SHA-256 hash matches previously uploaded receipt #{same_hash_receipts[0].id} ('{same_hash_receipts[0].filename}'). Review before approving.",
                related_expense_id=linked_exp.id if linked_exp else None,
            )

    # Content-based duplicate check across existing expenses
    if not is_duplicate:
        norm_merchant = _normalize_merchant(expense.merchant)
        candidates = (
            db.query(Expense)
            .filter(Expense.id != expense.id)
            .all()
        )
        for other in candidates:
            other_merchant = _normalize_merchant(other.merchant)
            same_merchant = bool(norm_merchant and other_merchant and norm_merchant == other_merchant)

            # Match by receipt number + merchant
            if (
                same_merchant
                and expense.receipt_number
                and other.receipt_number
                and expense.receipt_number.strip().lower() == other.receipt_number.strip().lower()
            ):
                is_duplicate = True
                add_alert(
                    "potential_duplicate",
                    "high",
                    f"Possible duplicate: Receipt number '{expense.receipt_number}' for '{expense.merchant}' matches existing expense #{other.id}.",
                    related_expense_id=other.id,
                )
                break

            # Match by merchant + date + total + currency
            if (
                same_merchant
                and expense.transaction_date is not None
                and other.transaction_date == expense.transaction_date
                and expense.total is not None
                and other.total is not None
                and abs(expense.total - other.total) <= 0.01
                and (expense.original_currency or "") == (other.original_currency or "")
            ):
                is_duplicate = True
                add_alert(
                    "potential_duplicate",
                    "high",
                    f"Possible duplicate transaction: Same merchant ('{expense.merchant}'), date ({expense.transaction_date}), and amount ({expense.original_currency or ''} {expense.total:.2f}) as expense #{other.id}.",
                    related_expense_id=other.id,
                )
                break

    # ------------------------------------------------------------------
    # D. FINANCIAL INCONSISTENCIES
    # ------------------------------------------------------------------
    if expense.total is not None and expense.total < 0:
        needs_review = True
        add_alert(
            "financial_inconsistency",
            "high",
            f"Negative total amount ({expense.total:.2f}) detected. Verify whether this is a refund/credit note or an extraction error.",
        )

    if expense.subtotal is not None and expense.total is not None:
        tax_val = expense.tax or 0.0
        disc_val = expense.discount or 0.0
        expected_total = expense.subtotal + tax_val - disc_val
        diff = abs(expected_total - expense.total)
        tolerance = max(0.05, expense.total * 0.01)
        if diff > tolerance:
            needs_review = True
            add_alert(
                "financial_inconsistency",
                "high",
                f"Arithmetic mismatch: Subtotal ({expense.subtotal:.2f}) + Tax ({tax_val:.2f}) - Discount ({disc_val:.2f}) = {expected_total:.2f}, which differs from Total ({expense.total:.2f}) by {diff:.2f}.",
            )

    if items:
        item_totals = [it.total for it in items if it.total is not None]
        if item_totals:
            items_sum = sum(item_totals)
            compare_target = expense.subtotal if expense.subtotal is not None else expense.total
            target_label = "subtotal" if expense.subtotal is not None else "total"
            if compare_target is not None:
                diff = abs(items_sum - compare_target)
                tolerance = max(0.05, compare_target * 0.02)
                if diff > tolerance:
                    needs_review = True
                    add_alert(
                        "financial_inconsistency",
                        "medium",
                        f"Line items sum ({items_sum:.2f}) does not match receipt {target_label} ({compare_target:.2f}). Difference: {diff:.2f}.",
                    )

    # ------------------------------------------------------------------
    # E. UNUSUAL EXPENSES
    # ------------------------------------------------------------------
    compare_amount = expense.converted_amount if expense.converted_amount is not None else expense.total
    if compare_amount is not None:
        historical = (
            db.query(Expense)
            .filter(
                Expense.id != expense.id,
                Expense.converted_amount.isnot(None),
            )
            .all()
        )
        same_cat_amounts = [
            e.converted_amount
            for e in historical
            if e.category == expense.category and e.converted_amount is not None
        ]
        baseline = same_cat_amounts if len(same_cat_amounts) >= 3 else [
            e.converted_amount for e in historical if e.converted_amount is not None
        ]
        if len(baseline) >= 3:
            avg = sum(baseline) / len(baseline)
            if avg > 0 and compare_amount > max(avg * 3.0, avg + 500):
                needs_review = True
                add_alert(
                    "unusual_expense",
                    "medium",
                    f"Unusually high amount ({expense.reporting_currency} {compare_amount:,.2f}) compared to your historical average ({expense.reporting_currency} {avg:,.2f}). Flagged for review only.",
                )

    # Repeated identical transactions within 48 hours (same merchant + amount, different date within 2 days)
    if not is_duplicate and expense.merchant and expense.total is not None and expense.transaction_date is not None:
        norm_m = _normalize_merchant(expense.merchant)
        window_start = expense.transaction_date - timedelta(days=2)
        window_end = expense.transaction_date + timedelta(days=2)
        nearby = (
            db.query(Expense)
            .filter(
                Expense.id != expense.id,
                Expense.transaction_date >= window_start,
                Expense.transaction_date <= window_end,
            )
            .all()
        )
        for other in nearby:
            if (
                _normalize_merchant(other.merchant) == norm_m
                and other.total is not None
                and abs(other.total - expense.total) <= 0.01
                and other.transaction_date != expense.transaction_date
            ):
                needs_review = True
                add_alert(
                    "unusual_expense",
                    "low",
                    f"Repeated identical amount ({expense.original_currency or ''} {expense.total:.2f}) at '{expense.merchant}' within 48 hours of expense #{other.id} ({other.transaction_date}).",
                    related_expense_id=other.id,
                )
                break

    # Determine overall validation_status precedence
    if is_unreadable:
        final_status = "Unreadable"
    elif is_duplicate:
        final_status = "Potential Duplicate"
    elif is_missing_receipt:
        final_status = "Missing Receipt"
    elif needs_review:
        final_status = "Needs Review"
    else:
        final_status = "Verified"

    expense.validation_status = final_status
    db.flush()
    return final_status, created_alerts
