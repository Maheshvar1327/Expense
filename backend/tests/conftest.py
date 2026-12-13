"""Pytest fixtures for isolated SQLite and upload directory testing."""

import io
from pathlib import Path

import fitz
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFilter
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.config import settings
from app.database import Base, get_db
from app.main import app


@pytest.fixture()
def client(tmp_path: Path):
    test_db_path = tmp_path / "test_expensemate.db"
    test_upload_dir = tmp_path / "uploads"
    test_upload_dir.mkdir(parents=True, exist_ok=True)

    original_upload_dir = settings.UPLOAD_DIR
    settings.UPLOAD_DIR = str(test_upload_dir)

    engine = create_engine(
        f"sqlite:///{test_db_path.as_posix()}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()
    settings.UPLOAD_DIR = original_upload_dir
    engine.dispose()


def make_test_png(sharp: bool = True) -> bytes:
    img = Image.new("RGB", (400, 300), color="white")
    draw = ImageDraw.Draw(img)
    for y in range(20, 260, 25):
        draw.line([(20, y), (380, y)], fill="black", width=3)
    draw.rectangle([40, 40, 200, 120], outline="navy", width=4)
    if not sharp:
        img = img.filter(ImageFilter.GaussianBlur(radius=12))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def make_test_pdf() -> bytes:
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((50, 72), "Cafe Aroma Receipt\nDate: 2026-12-01\nTotal: INR 450.00")
    data = doc.tobytes()
    doc.close()
    return data
