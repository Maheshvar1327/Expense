"""Google Gemini Vision receipt intelligence and optional Tesseract OCR fallback."""

import io
import json
import os
import re
import shutil
from datetime import date, datetime
from pathlib import Path
from typing import Optional, Tuple

import pytesseract
from google import genai
from google.genai import types
from PIL import Image

from app.config import settings
from app.schemas import (
    EXPENSE_CATEGORIES,
    GeminiReceiptExtractionSchema,
    StructuredReceiptExtraction,
)
from app.services.file_service import (
    extract_pdf_embedded_text,
    render_pdf_pages_as_png_bytes,
)


class GeminiExtractionError(Exception):
    """Raised when Gemini extraction fails and no fallback succeeded."""


def is_tesseract_available() -> bool:
    """Check whether a local Tesseract OCR binary is installed and reachable."""
    if settings.TESSERACT_CMD:
        if os.path.isfile(settings.TESSERACT_CMD):
            pytesseract.pytesseract.tesseract_cmd = settings.TESSERACT_CMD
            return True
    return shutil.which("tesseract") is not None


def _build_extraction_prompt(embedded_pdf_text: str = "") -> str:
    categories_str = ", ".join(EXPENSE_CATEGORIES)
    extra_text = (
        f"\nEmbedded PDF text (for reference alongside visual pages):\n---\n{embedded_pdf_text[:4000]}\n---\n"
        if embedded_pdf_text
        else ""
    )
    return f"""You are an expert multilingual financial receipt and invoice intelligence engine.
Analyze the provided receipt/invoice document carefully and extract structured information into JSON matching the exact schema.

CRITICAL RULES:
1. NEVER invent, fabricate, or guess missing or unreadable information. Use null for any field not clearly visible or legible.
2. Preserve original merchant names and item descriptions in the document's original language (do NOT force-translate them unless naturally bilingual).
3. Detect the primary language of the receipt in `detected_language` (e.g., "English", "Hindi", "Spanish", "French", "German", "Arabic", "Chinese", "Japanese").
4. Normalize `transaction_date` to ISO format `YYYY-MM-DD` when clearly identifiable (handle DD/MM/YYYY, MM/DD/YYYY, YYYY-MM-DD, localized month names using receipt country/language context). Use null if ambiguous or missing.
5. Identify `original_currency` as a 3-letter ISO 4217 code (e.g., INR, USD, EUR, GBP, SGD, AED).
   - Disambiguate symbols like "$" (USD vs SGD vs CAD/AUD) using merchant address, phone code, tax IDs (GST/UEN for Singapore, GSTIN/CGST/SGST for India, VAT/TRN for UAE/UK/EU, Sales Tax/ZIP for US).
   - Set `currency_confidence` to "high", "medium", "low", or "unknown", and explain briefly in `currency_reasoning`.
   - If currency cannot be identified reliably, set `original_currency` to null and `currency_confidence` to "unknown".
6. Assign `overall_category` and each item's `expense_category` from: [{categories_str}].
7. Assess image/document legibility honestly in `readability_status`:
   - "clear": crisp and legible
   - "partially_readable": some fields blurred, cut off, or faded
   - "unreadable": too blurry, dark, cropped, or corrupted to reliably read key financial data
   Provide `extraction_confidence` from 0.0 to 1.0 and explain any legibility issues in `readability_notes`.
{extra_text}"""


def analyze_receipt_with_gemini(
    file_path: Path, mime_type: str
) -> Tuple[StructuredReceiptExtraction, str, Optional[str]]:
    """Run Gemini multimodal structured extraction on an uploaded receipt image or PDF.

    Returns:
        (StructuredReceiptExtraction, ai_provider_label, optional_ocr_text)
    """
    if not settings.GEMINI_API_KEY or settings.GEMINI_API_KEY == "your_gemini_api_key_here":
        fallback_text = _try_ocr_or_pdf_text(file_path, mime_type)
        raise GeminiExtractionError(
            "GEMINI_API_KEY is not configured on the backend. "
            + (
                "Raw OCR/PDF text was captured for manual entry."
                if fallback_text
                else "Configure GEMINI_API_KEY in backend/.env to enable AI extraction."
            )
        )

    client = genai.Client(
        api_key=settings.GEMINI_API_KEY,
        http_options=types.HttpOptions(timeout=90000),
    )
    parts: list[types.Part] = []
    embedded_text = ""

    if mime_type == "application/pdf":
        embedded_text = extract_pdf_embedded_text(file_path)
        rendered_pages = render_pdf_pages_as_png_bytes(file_path, max_pages=3)
        if not rendered_pages:
            raise GeminiExtractionError("Could not render pages from PDF.")
        for png_bytes in rendered_pages:
            parts.append(types.Part.from_bytes(data=png_bytes, mime_type="image/png"))
    else:
        raw_bytes = file_path.read_bytes()
        send_mime = mime_type
        try:
            with Image.open(io.BytesIO(raw_bytes)) as img:
                if max(img.size) > 1800 or len(raw_bytes) > 1_500_000:
                    resized = img.convert("RGB")
                    resized.thumbnail((1800, 1800))
                    buf = io.BytesIO()
                    resized.save(buf, format="JPEG", quality=88)
                    raw_bytes = buf.getvalue()
                    send_mime = "image/jpeg"
        except Exception:
            pass
        parts.append(types.Part.from_bytes(data=raw_bytes, mime_type=send_mime))

    prompt = _build_extraction_prompt(embedded_text)
    parts.append(types.Part.from_text(text=prompt))

    candidate_models = []
    for mdl in (settings.GEMINI_MODEL, "gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-2.5-flash-lite"):
        if mdl and mdl not in candidate_models:
            candidate_models.append(mdl)

    last_exc: Optional[Exception] = None
    for mdl in candidate_models:
        try:
            response = client.models.generate_content(
                model=mdl,
                contents=parts,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=GeminiReceiptExtractionSchema,
                    temperature=0.1,
                ),
            )
            raw_text = response.text or ""
            if not raw_text.strip():
                raise GeminiExtractionError("Gemini returned an empty response.")
            parsed_dict = json.loads(raw_text)
            extraction = StructuredReceiptExtraction.model_validate(parsed_dict)
            return extraction, f"gemini:{mdl}", embedded_text or None
        except GeminiExtractionError:
            raise
        except Exception as exc:
            last_exc = exc
            err_str = str(exc)
            # Retry next model on model deprecation (404), transient overload (503/429/500/504), or timeout
            if any(
                code in err_str
                for code in ("404", "503", "429", "500", "504", "UNAVAILABLE", "NOT_FOUND", "timed out", "Timeout")
            ):
                continue
            break

    # Optional Tesseract / embedded PDF fallback so user isn't completely blocked
    fallback_text = _try_ocr_or_pdf_text(file_path, mime_type)
    raise GeminiExtractionError(
        f"Gemini API request failed: {last_exc}"
        + (" (Fallback OCR text captured.)" if fallback_text else "")
    ) from last_exc


def _try_ocr_or_pdf_text(file_path: Path, mime_type: str) -> Optional[str]:
    """Attempt local Tesseract OCR or PDF embedded text extraction as an honest fallback."""
    if mime_type == "application/pdf":
        text = extract_pdf_embedded_text(file_path)
        if text:
            return text
        if is_tesseract_available():
            try:
                pages = render_pdf_pages_as_png_bytes(file_path, max_pages=2)
                ocr_chunks = []
                for png_bytes in pages:
                    img = Image.open(io.BytesIO(png_bytes))
                    ocr_chunks.append(pytesseract.image_to_string(img))
                combined = "\n".join(c.strip() for c in ocr_chunks if c.strip())
                return combined or None
            except Exception:
                return None
        return None

    if is_tesseract_available():
        try:
            with Image.open(file_path) as img:
                text = pytesseract.image_to_string(img).strip()
                return text or None
        except Exception:
            return None
    return None


def try_ocr_fallback_extraction(
    file_path: Path, mime_type: str
) -> Tuple[Optional[StructuredReceiptExtraction], Optional[str]]:
    """Best-effort honest extraction from OCR/PDF text when Gemini fails.

    Never invents values: only extracts clearly matched numbers/dates if OCR succeeds.
    """
    raw_text = _try_ocr_or_pdf_text(file_path, mime_type)
    if not raw_text:
        return None, None

    lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
    merchant = lines[0][:120] if lines else None

    # Best-effort ISO or slash date match
    parsed_date: Optional[str] = None
    iso_match = re.search(r"\b(20\d{2}[-/]\d{1,2}[-/]\d{1,2})\b", raw_text)
    if iso_match:
        candidate = iso_match.group(1).replace("/", "-")
        try:
            parsed_date = datetime.strptime(candidate, "%Y-%m-%d").date().isoformat()
        except ValueError:
            parsed_date = None

    # Best-effort total line match
    total_val: Optional[float] = None
    total_match = re.search(
        r"(?:grand\s*total|total\s*amount|total|amount\s*due)\s*[:\-]?\s*(?:₹|rs\.?|inr|usd|\$|eur|€|gbp|£|sgd|aed)?\s*([\d,]+\.\d{1,2}|\d+)",
        raw_text,
        flags=re.IGNORECASE,
    )
    if total_match:
        try:
            total_val = float(total_match.group(1).replace(",", ""))
        except ValueError:
            total_val = None

    extraction = StructuredReceiptExtraction(
        merchant_name=merchant,
        transaction_date=parsed_date,
        final_amount=total_val,
        original_currency=None,
        currency_confidence="unknown",
        currency_reasoning="Extracted via local OCR fallback; please confirm currency and details.",
        overall_category="Uncategorized",
        items=[],
        detected_language=None,
        extraction_confidence=0.35,
        readability_status="partially_readable",
        readability_notes="Extracted using local OCR/PDF text fallback because Gemini Vision was unavailable. Please review all fields.",
    )
    return extraction, raw_text


def parse_extracted_date(date_str: Optional[str]) -> Optional[date]:
    """Safely parse normalized YYYY-MM-DD or common date strings into a Python date."""
    if not date_str:
        return None
    cleaned = date_str.strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%d-%m-%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(cleaned, fmt).date()
        except ValueError:
            continue
    return None
