"""Workspace settings, currency preferences, and system health status."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.routers import get_or_create_default_user
from app.schemas import SettingsOut, SettingsUpdate
from app.services.currency_service import normalize_currency_code
from app.services.gemini_service import is_tesseract_available

router = APIRouter(prefix="/settings", tags=["Settings"])

MVP_LIMITATIONS = [
    "Single-workspace MVP: No multi-tenant login or per-user RBAC isolation is enabled yet.",
    "Uploaded receipts are stored on the local backend filesystem and accessed via validated API routes only.",
    "Historical conversion rates are fetched live and stored per expense; if the exchange-rate API is offline, conversions are marked pending.",
    "Validation alerts are AI-assisted review indicators for human verification, never automated fraud determinations.",
]


@router.get("", response_model=SettingsOut)
def get_settings(db: Session = Depends(get_db)):
    """Return workspace profile, currency configuration, and AI/OCR capability status."""
    user = get_or_create_default_user(db)
    gemini_ready = bool(
        settings.GEMINI_API_KEY and settings.GEMINI_API_KEY != "your_gemini_api_key_here"
    )
    return SettingsOut(
        user_id=user.id,
        name=user.name,
        email=user.email,
        reporting_currency=user.reporting_currency,
        supported_currencies=settings.SUPPORTED_CURRENCIES,
        gemini_configured=gemini_ready,
        gemini_model=settings.GEMINI_MODEL,
        tesseract_available=is_tesseract_available(),
        mvp_limitations=MVP_LIMITATIONS,
    )


@router.put("", response_model=SettingsOut)
def update_settings(payload: SettingsUpdate, db: Session = Depends(get_db)):
    """Update workspace user profile and default reporting currency."""
    user = get_or_create_default_user(db)
    if payload.name is not None:
        user.name = payload.name
    if payload.email is not None:
        user.email = payload.email
    if payload.reporting_currency is not None:
        norm = normalize_currency_code(payload.reporting_currency)
        if not norm or norm not in settings.SUPPORTED_CURRENCIES:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported reporting currency. Choose from: {', '.join(settings.SUPPORTED_CURRENCIES)}",
            )
        user.reporting_currency = norm

    db.commit()
    db.refresh(user)
    return get_settings(db)
