"""Receipt upload, private file serving, deletion, and AI analysis endpoints."""

import json
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.database import get_db
from app.models import Expense, ExpenseItem, Receipt
from app.routers import get_or_create_default_user
from app.schemas import EXPENSE_CATEGORIES, ReceiptAnalyzeResponse, ReceiptOut
from app.services.currency_service import convert_expense_amount, normalize_currency_code
from app.services.file_service import (
    FileValidationError,
    compute_sha256,
    delete_private_upload,
    save_private_upload,
    validate_and_inspect_file,
)
from app.services.gemini_service import (
    GeminiExtractionError,
    analyze_receipt_with_gemini,
    parse_extracted_date,
    try_ocr_fallback_extraction,
)
from app.services.validation_service import run_validation_for_expense

router = APIRouter(prefix="/receipts", tags=["Receipts"])


@router.post("/upload", response_model=List[ReceiptOut], status_code=status.HTTP_201_CREATED)
async def upload_receipts(
    files: List[UploadFile] = File(..., description="One or more receipt files (JPG, JPEG, PNG, PDF)"),
    db: Session = Depends(get_db),
):
    """Upload one or multiple receipt images/PDFs with security, signature, and integrity checks."""
    if not files:
        raise HTTPException(status_code=400, detail="No files provided.")

    user = get_or_create_default_user(db)
    uploaded_records: List[Receipt] = []

    for upload in files:
        content = await upload.read()
        try:
            safe_name, detected_mime, blur_score = validate_and_inspect_file(
                content=content,
                original_filename=upload.filename or "receipt",
                declared_content_type=upload.content_type,
            )
        except FileValidationError as exc:
            raise HTTPException(status_code=400, detail=f"{upload.filename}: {exc}") from exc

        file_hash = compute_sha256(content)
        stored_name, saved_path = save_private_upload(content, safe_name)

        receipt = Receipt(
            user_id=user.id,
            filename=safe_name,
            stored_filename=stored_name,
            file_hash=file_hash,
            file_path=str(saved_path),
            file_type=detected_mime,
            file_size_bytes=len(content),
            processing_status="uploaded",
            blur_score=blur_score,
        )
        db.add(receipt)
        db.flush()
        uploaded_records.append(receipt)

    db.commit()
    for rec in uploaded_records:
        db.refresh(rec)
    return uploaded_records


@router.get("", response_model=List[ReceiptOut])
def list_receipts(db: Session = Depends(get_db)):
    """List all uploaded receipts ordered newest first."""
    return db.query(Receipt).order_by(Receipt.created_at.desc()).all()


@router.get("/{receipt_id}", response_model=ReceiptOut)
def get_receipt(receipt_id: int, db: Session = Depends(get_db)):
    """Fetch metadata for a single receipt."""
    receipt = db.query(Receipt).filter(Receipt.id == receipt_id).first()
    if not receipt:
        raise HTTPException(status_code=404, detail="Receipt not found.")
    return receipt


@router.get("/{receipt_id}/file")
def get_receipt_file(receipt_id: int, db: Session = Depends(get_db)):
    """Serve private receipt file securely after verifying path confinement."""
    receipt = db.query(Receipt).filter(Receipt.id == receipt_id).first()
    if not receipt:
        raise HTTPException(status_code=404, detail="Receipt not found.")

    target_path = Path(receipt.file_path).resolve()
    upload_root = settings.upload_path.resolve()
    if upload_root not in target_path.parents or not target_path.exists():
        raise HTTPException(status_code=404, detail="Stored receipt file is missing.")

    return FileResponse(
        path=str(target_path),
        media_type=receipt.file_type,
        filename=receipt.filename,
        headers={"Content-Disposition": f'inline; filename="{receipt.filename}"'},
    )


@router.delete("/{receipt_id}", status_code=status.HTTP_200_OK)
def delete_receipt(receipt_id: int, db: Session = Depends(get_db)):
    """Delete a receipt record and its private file on disk."""
    receipt = db.query(Receipt).filter(Receipt.id == receipt_id).first()
    if not receipt:
        raise HTTPException(status_code=404, detail="Receipt not found.")

    file_path = receipt.file_path
    db.delete(receipt)
    db.commit()
    delete_private_upload(file_path)
    return {"deleted": True, "receipt_id": receipt_id}


@router.post("/{receipt_id}/analyze", response_model=ReceiptAnalyzeResponse)
def analyze_receipt(
    receipt_id: int,
    reporting_currency: Optional[str] = None,
    db: Session = Depends(get_db),
):
    """Run Gemini multimodal AI extraction, multi-currency conversion, and validation checks."""
    receipt = db.query(Receipt).filter(Receipt.id == receipt_id).first()
    if not receipt:
        raise HTTPException(status_code=404, detail="Receipt not found.")

    target_path = Path(receipt.file_path).resolve()
    if not target_path.exists():
        raise HTTPException(status_code=404, detail="Receipt file not found on disk.")

    user = get_or_create_default_user(db)
    target_currency = normalize_currency_code(reporting_currency) or user.reporting_currency

    receipt.processing_status = "processing"
    receipt.error_message = None
    db.commit()

    ai_provider = "gemini"
    fallback_text: Optional[str] = None

    try:
        extraction, ai_provider, fallback_text = analyze_receipt_with_gemini(
            target_path, receipt.file_type
        )
    except GeminiExtractionError as exc:
        # Attempt honest local OCR/PDF text fallback if available
        fallback_extraction, raw_ocr = try_ocr_fallback_extraction(target_path, receipt.file_type)
        if fallback_extraction is None:
            receipt.processing_status = "failed"
            receipt.error_message = str(exc)
            db.commit()
            db.refresh(receipt)
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        extraction = fallback_extraction
        fallback_text = raw_ocr
        ai_provider = "ocr_fallback"
        receipt.error_message = str(exc)

    # Preserve raw AI extraction on the Receipt record
    receipt.detected_language = extraction.detected_language
    receipt.readability_status = extraction.readability_status
    receipt.extraction_confidence = extraction.extraction_confidence
    receipt.raw_extraction_json = json.dumps(extraction.model_dump(), ensure_ascii=False)
    receipt.ocr_fallback_text = fallback_text
    receipt.processing_status = (
        "unreadable" if extraction.readability_status == "unreadable" else "processed"
    )

    # Determine currency & conversion
    orig_currency = normalize_currency_code(extraction.original_currency)
    curr_conf = (extraction.currency_confidence or "unknown").lower()
    needs_currency_confirmation = (
        orig_currency is None or curr_conf in {"low", "unknown"}
    )

    conv = convert_expense_amount(
        db=db,
        amount=extraction.final_amount,
        original_currency=orig_currency,
        reporting_currency=target_currency,
        currency_needs_confirmation=needs_currency_confirmation,
    )

    chosen_category = (
        extraction.overall_category
        if extraction.overall_category in EXPENSE_CATEGORIES
        else "Uncategorized"
    )

    # Reuse existing draft expense for this receipt if re-analyzed, else create one
    expense = (
        db.query(Expense)
        .filter(Expense.receipt_id == receipt.id)
        .first()
    )
    if expense is None:
        expense = Expense(
            user_id=user.id,
            receipt_id=receipt.id,
        )
        db.add(expense)
        db.flush()
    else:
        expense.items.clear()
        db.flush()

    expense.merchant = extraction.merchant_name
    expense.merchant_address = extraction.merchant_address
    expense.transaction_date = parse_extracted_date(extraction.transaction_date)
    expense.transaction_time = extraction.transaction_time
    expense.receipt_number = extraction.receipt_number
    expense.subtotal = extraction.subtotal
    expense.tax = extraction.tax_amount
    expense.discount = extraction.discount
    expense.total = extraction.final_amount
    expense.original_currency = orig_currency
    expense.currency_needs_confirmation = needs_currency_confirmation
    expense.converted_amount = conv["converted_amount"]
    expense.reporting_currency = conv["reporting_currency"]
    expense.exchange_rate = conv["exchange_rate"]
    expense.conversion_date = conv["conversion_date"]
    expense.conversion_status = conv["conversion_status"]
    expense.category = chosen_category
    expense.payment_method = extraction.payment_method

    created_items: List[ExpenseItem] = []
    for item in extraction.items:
        it_cat = (
            item.expense_category
            if item.expense_category in EXPENSE_CATEGORIES
            else chosen_category
        )
        exp_item = ExpenseItem(
            expense_id=expense.id,
            description=item.description[:255],
            quantity=item.quantity,
            unit_price=item.unit_price,
            total=item.item_total,
            category=it_cat,
        )
        db.add(exp_item)
        created_items.append(exp_item)

    db.flush()

    _, alerts = run_validation_for_expense(
        db=db,
        expense=expense,
        receipt=receipt,
        items=created_items,
        readability_status=extraction.readability_status,
        readability_notes=extraction.readability_notes,
        extraction_confidence=extraction.extraction_confidence,
    )

    db.commit()

    refreshed_expense = (
        db.query(Expense)
        .options(
            joinedload(Expense.items),
            joinedload(Expense.alerts),
            joinedload(Expense.receipt),
        )
        .filter(Expense.id == expense.id)
        .first()
    )
    db.refresh(receipt)

    msg = (
        "Receipt analyzed with Gemini AI. Please review extracted fields before finalizing."
        if ai_provider.startswith("gemini")
        else "Analyzed using OCR fallback because Gemini Vision was unavailable. Please verify fields."
    )

    return ReceiptAnalyzeResponse(
        receipt=receipt,
        extracted_expense=refreshed_expense,
        alerts=alerts,
        needs_currency_confirmation=needs_currency_confirmation,
        ai_provider=ai_provider,
        message=msg,
    )
