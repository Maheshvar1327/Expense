"""Secure file validation, hashing, PDF rendering, and image quality analysis."""

import hashlib
import io
import os
import re
import uuid
from pathlib import Path
from typing import Optional, Tuple

import fitz  # PyMuPDF
from PIL import Image, ImageFilter, ImageStat, UnidentifiedImageError

from app.config import settings

ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".pdf"}
ALLOWED_MIME_TYPES = {
    "image/jpeg",
    "image/jpg",
    "image/png",
    "application/pdf",
}


class FileValidationError(Exception):
    """Raised when an uploaded file fails security, type, size, or integrity checks."""


def sanitize_filename(filename: str) -> str:
    """Strip path segments and unsafe characters from user-supplied filenames."""
    base = os.path.basename(filename or "receipt")
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "_", base)
    return cleaned[:180] or "receipt"


def compute_sha256(content: bytes) -> str:
    """Compute SHA-256 hex digest for duplicate detection."""
    return hashlib.sha256(content).hexdigest()


def detect_magic_type(content: bytes) -> Optional[str]:
    """Identify true file type from magic bytes."""
    if len(content) < 8:
        return None
    if content.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if content.startswith(b"%PDF-"):
        return "application/pdf"
    return None


def validate_and_inspect_file(
    content: bytes,
    original_filename: str,
    declared_content_type: Optional[str] = None,
) -> Tuple[str, str, Optional[float]]:
    """Validate size, extension, magic bytes, corruption, and compute image blur score.

    Returns:
        (safe_filename, detected_mime_type, blur_score)
    """
    if not content:
        raise FileValidationError("Uploaded file is empty.")

    if len(content) > settings.max_upload_bytes:
        raise FileValidationError(
            f"File exceeds maximum allowed size of {settings.MAX_UPLOAD_SIZE_MB} MB."
        )

    safe_name = sanitize_filename(original_filename)
    ext = Path(safe_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise FileValidationError(
            f"Unsupported file extension '{ext}'. Supported types: JPG, JPEG, PNG, PDF."
        )

    magic_mime = detect_magic_type(content)
    if not magic_mime:
        raise FileValidationError(
            "File signature is invalid or corrupted. Only valid JPG, PNG, and PDF files are accepted."
        )

    if ext in {".jpg", ".jpeg"} and magic_mime != "image/jpeg":
        raise FileValidationError("File extension does not match actual JPEG content.")
    if ext == ".png" and magic_mime != "image/png":
        raise FileValidationError("File extension does not match actual PNG content.")
    if ext == ".pdf" and magic_mime != "application/pdf":
        raise FileValidationError("File extension does not match actual PDF content.")

    blur_score: Optional[float] = None

    if magic_mime in {"image/jpeg", "image/png"}:
        try:
            with Image.open(io.BytesIO(content)) as img:
                img.verify()
            with Image.open(io.BytesIO(content)) as img:
                img.load()
                blur_score = compute_image_sharpness(img)
        except (UnidentifiedImageError, OSError, ValueError) as exc:
            raise FileValidationError(f"Corrupted or unreadable image file: {exc}") from exc

    elif magic_mime == "application/pdf":
        try:
            doc = fitz.open(stream=content, filetype="pdf")
            if doc.page_count == 0:
                raise FileValidationError("PDF contains zero pages.")
            # Render first page to compute sharpness heuristic if scanned PDF
            page = doc[0]
            pix = page.get_pixmap(dpi=150)
            img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
            blur_score = compute_image_sharpness(img)
            doc.close()
        except FileValidationError:
            raise
        except Exception as exc:
            raise FileValidationError(f"Corrupted or unreadable PDF file: {exc}") from exc

    return safe_name, magic_mime, blur_score


def compute_image_sharpness(image: Image.Image) -> float:
    """Compute an edge-variance sharpness score using Pillow (higher = sharper)."""
    gray = image.convert("L")
    # Normalize huge images for consistent edge variance scoring
    max_dim = 1200
    if max(gray.size) > max_dim:
        gray.thumbnail((max_dim, max_dim))
    edges = gray.filter(ImageFilter.FIND_EDGES)
    # Crop 2px border to ignore FIND_EDGES boundary artifact
    if edges.width > 10 and edges.height > 10:
        edges = edges.crop((2, 2, edges.width - 2, edges.height - 2))
    stat = ImageStat.Stat(edges)
    # Variance of edge intensities correlates well with blurriness
    return round(float(stat.var[0]), 2)


def save_private_upload(content: bytes, safe_filename: str) -> Tuple[str, Path]:
    """Store uploaded file under a UUID-prefixed safe name inside private upload directory."""
    ext = Path(safe_filename).suffix.lower()
    stored_name = f"{uuid.uuid4().hex}{ext}"
    dest = (settings.upload_path / stored_name).resolve()
    upload_root = settings.upload_path.resolve()
    if upload_root not in dest.parents:
        raise FileValidationError("Invalid storage path.")
    dest.write_bytes(content)
    return stored_name, dest


def delete_private_upload(file_path: str) -> None:
    """Safely delete a stored receipt file if it resides inside the upload directory."""
    try:
        target = Path(file_path).resolve()
        upload_root = settings.upload_path.resolve()
        if upload_root in target.parents and target.exists():
            target.unlink()
    except Exception:
        pass


def render_pdf_pages_as_png_bytes(file_path: Path, max_pages: int = 3) -> list[bytes]:
    """Render up to `max_pages` of a PDF into PNG byte buffers for multimodal analysis."""
    pages_png: list[bytes] = []
    doc = fitz.open(str(file_path))
    try:
        for idx in range(min(doc.page_count, max_pages)):
            page = doc[idx]
            pix = page.get_pixmap(dpi=200)
            pages_png.append(pix.tobytes("png"))
    finally:
        doc.close()
    return pages_png


def extract_pdf_embedded_text(file_path: Path, max_pages: int = 5) -> str:
    """Extract embedded text from a digital PDF if present."""
    chunks: list[str] = []
    doc = fitz.open(str(file_path))
    try:
        for idx in range(min(doc.page_count, max_pages)):
            text = doc[idx].get_text("text")
            if text:
                chunks.append(text.strip())
    finally:
        doc.close()
    return "\n\n".join(chunks).strip()
