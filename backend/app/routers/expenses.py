"""Expense CRUD, search, filtering, sorting, and human review/correction endpoints."""

from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import asc, desc, or_
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.models import Expense, ExpenseItem, Receipt
from app.routers import get_or_create_default_user
from app.schemas import ExpenseCreate, ExpenseOut, ExpenseUpdate
from app.services.currency_service import convert_expense_amount, normalize_currency_code
from app.services.validation_service import run_validation_for_expense

router = APIRouter(prefix="/expenses", tags=["Expenses"])


@router.post("", response_model=ExpenseOut, status_code=status.HTTP_201_CREATED)
def create_expense(payload: ExpenseCreate, db: Session = Depends(get_db)):
    """Create an expense manually or from a scanned receipt draft."""
    user = get_or_create_default_user(db)
    target_currency = (
        normalize_currency_code(payload.reporting_currency) or user.reporting_currency
    )
    orig_currency = normalize_currency_code(payload.original_currency)

    receipt: Optional[Receipt] = None
    if payload.receipt_id is not None:
        receipt = db.query(Receipt).filter(Receipt.id == payload.receipt_id).first()
        if not receipt:
            raise HTTPException(status_code=404, detail="Referenced receipt not found.")

    needs_curr_conf = payload.currency_needs_confirmation or (orig_currency is None)
    conv = convert_expense_amount(
        db=db,
        amount=payload.total,
        original_currency=orig_currency,
        reporting_currency=target_currency,
        currency_needs_confirmation=needs_curr_conf,
    )

    is_missing_receipt = payload.has_missing_receipt or (
        payload.receipt_id is None and payload.validation_status == "Missing Receipt"
    )

    expense = Expense(
        user_id=user.id,
        receipt_id=payload.receipt_id,
        merchant=payload.merchant,
        merchant_address=payload.merchant_address,
        transaction_date=payload.transaction_date,
        transaction_time=payload.transaction_time,
        receipt_number=payload.receipt_number,
        subtotal=payload.subtotal,
        tax=payload.tax,
        discount=payload.discount,
        total=payload.total,
        original_currency=orig_currency,
        currency_needs_confirmation=needs_curr_conf,
        converted_amount=conv["converted_amount"],
        reporting_currency=conv["reporting_currency"],
        exchange_rate=conv["exchange_rate"],
        conversion_date=conv["conversion_date"],
        conversion_status=conv["conversion_status"],
        category=payload.category or "Uncategorized",
        payment_method=payload.payment_method,
        notes=payload.notes,
        validation_status=payload.validation_status or ("Missing Receipt" if is_missing_receipt else "Needs Review"),
    )
    db.add(expense)
    db.flush()

    created_items: List[ExpenseItem] = []
    for it in payload.items:
        exp_item = ExpenseItem(
            expense_id=expense.id,
            description=it.description,
            quantity=it.quantity,
            unit_price=it.unit_price,
            total=it.total,
            category=it.category or expense.category,
        )
        db.add(exp_item)
        created_items.append(exp_item)

    db.flush()

    run_validation_for_expense(
        db=db,
        expense=expense,
        receipt=receipt,
        items=created_items,
        has_missing_receipt=is_missing_receipt,
    )

    # Allow explicit user override to Verified if user confirmed manually
    if payload.validation_status == "Verified" and not is_missing_receipt:
        expense.validation_status = "Verified"

    db.commit()

    return (
        db.query(Expense)
        .options(
            joinedload(Expense.items),
            joinedload(Expense.alerts),
            joinedload(Expense.receipt),
        )
        .filter(Expense.id == expense.id)
        .first()
    )


@router.get("", response_model=List[ExpenseOut])
def list_expenses(
    search: Optional[str] = Query(default=None, description="Search by merchant, receipt number, or notes"),
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    category: Optional[str] = None,
    min_amount: Optional[float] = None,
    max_amount: Optional[float] = None,
    currency: Optional[str] = None,
    validation_status: Optional[str] = None,
    sort_by: str = Query(default="transaction_date", pattern="^(transaction_date|total|converted_amount|merchant|created_at)$"),
    sort_order: str = Query(default="desc", pattern="^(asc|desc)$"),
    db: Session = Depends(get_db),
):
    """Retrieve expenses with search, multi-criteria filtering, and sorting."""
    query = db.query(Expense).options(
        joinedload(Expense.items),
        joinedload(Expense.alerts),
        joinedload(Expense.receipt),
    )

    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Expense.merchant.ilike(term),
                Expense.receipt_number.ilike(term),
                Expense.notes.ilike(term),
            )
        )
    if start_date:
        query = query.filter(Expense.transaction_date >= start_date)
    if end_date:
        query = query.filter(Expense.transaction_date <= end_date)
    if category and category.lower() != "all":
        query = query.filter(Expense.category == category)
    if currency and currency.lower() != "all":
        query = query.filter(Expense.original_currency == currency.upper())
    if validation_status and validation_status.lower() != "all":
        query = query.filter(Expense.validation_status == validation_status)
    if min_amount is not None:
        query = query.filter(
            or_(Expense.converted_amount >= min_amount, Expense.total >= min_amount)
        )
    if max_amount is not None:
        query = query.filter(
            or_(Expense.converted_amount <= max_amount, Expense.total <= max_amount)
        )

    sort_col_map = {
        "transaction_date": Expense.transaction_date,
        "total": Expense.total,
        "converted_amount": Expense.converted_amount,
        "merchant": Expense.merchant,
        "created_at": Expense.created_at,
    }
    sort_col = sort_col_map.get(sort_by, Expense.transaction_date)
    order_fn = asc if sort_order == "asc" else desc
    query = query.order_by(order_fn(sort_col).nullslast(), desc(Expense.id))

    return query.all()


@router.get("/{expense_id}", response_model=ExpenseOut)
def get_expense(expense_id: int, db: Session = Depends(get_db)):
    """Fetch a single expense with items, alerts, and receipt metadata."""
    expense = (
        db.query(Expense)
        .options(
            joinedload(Expense.items),
            joinedload(Expense.alerts),
            joinedload(Expense.receipt),
        )
        .filter(Expense.id == expense_id)
        .first()
    )
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found.")
    return expense


@router.put("/{expense_id}", response_model=ExpenseOut)
def update_expense(
    expense_id: int,
    payload: ExpenseUpdate,
    db: Session = Depends(get_db),
):
    """Update extracted or manual expense fields, recompute currency conversion & validation."""
    expense = (
        db.query(Expense)
        .options(joinedload(Expense.items), joinedload(Expense.receipt))
        .filter(Expense.id == expense_id)
        .first()
    )
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found.")

    user = get_or_create_default_user(db)
    update_data = payload.model_dump(exclude_unset=True, exclude={"items", "recheck_validation"})

    reconvert = False
    for field, val in update_data.items():
        if field == "original_currency":
            val = normalize_currency_code(val)
            reconvert = True
        if field == "reporting_currency":
            val = normalize_currency_code(val) or user.reporting_currency
            reconvert = True
        if field in {"total", "currency_needs_confirmation"}:
            reconvert = True
        setattr(expense, field, val)

    # If user explicitly supplied original_currency and didn't force confirmation, mark confirmed
    if "original_currency" in update_data and "currency_needs_confirmation" not in update_data:
        expense.currency_needs_confirmation = expense.original_currency is None

    if reconvert or expense.conversion_status == "pending":
        conv = convert_expense_amount(
            db=db,
            amount=expense.total,
            original_currency=expense.original_currency,
            reporting_currency=expense.reporting_currency or user.reporting_currency,
            currency_needs_confirmation=expense.currency_needs_confirmation,
        )
        expense.converted_amount = conv["converted_amount"]
        expense.reporting_currency = conv["reporting_currency"]
        expense.exchange_rate = conv["exchange_rate"]
        expense.conversion_date = conv["conversion_date"]
        expense.conversion_status = conv["conversion_status"]

    current_items = list(expense.items)
    if payload.items is not None:
        expense.items.clear()
        db.flush()
        current_items = []
        for it in payload.items:
            new_it = ExpenseItem(
                expense_id=expense.id,
                description=it.description,
                quantity=it.quantity,
                unit_price=it.unit_price,
                total=it.total,
                category=it.category or expense.category,
            )
            db.add(new_it)
            current_items.append(new_it)
        db.flush()

    if payload.recheck_validation:
        run_validation_for_expense(
            db=db,
            expense=expense,
            receipt=expense.receipt,
            items=current_items,
            has_missing_receipt=(expense.receipt_id is None and payload.validation_status == "Missing Receipt"),
        )

    # Respect explicit human review status override (e.g., user verified after reviewing warning)
    if payload.validation_status is not None:
        expense.validation_status = payload.validation_status

    db.commit()

    return (
        db.query(Expense)
        .options(
            joinedload(Expense.items),
            joinedload(Expense.alerts),
            joinedload(Expense.receipt),
        )
        .filter(Expense.id == expense.id)
        .first()
    )


@router.delete("/{expense_id}", status_code=status.HTTP_200_OK)
def delete_expense(expense_id: int, db: Session = Depends(get_db)):
    """Delete an expense transaction."""
    expense = db.query(Expense).filter(Expense.id == expense_id).first()
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found.")

    db.delete(expense)
    db.commit()
    return {"deleted": True, "expense_id": expense_id}
