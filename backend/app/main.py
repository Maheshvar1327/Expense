"""FastAPI application entrypoint for ExpenseMate AI."""

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.database import Base, SessionLocal, engine
from app.routers import (
    analytics,
    assistant,
    expenses,
    get_or_create_default_user,
    receipts,
    reports,
    review,
)
from app.routers.settings import router as settings_router
from app.schemas import EXPENSE_CATEGORIES


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize database tables, upload directory, and default workspace user."""
    Base.metadata.create_all(bind=engine)
    settings.upload_path.mkdir(parents=True, exist_ok=True)
    db = SessionLocal()
    try:
        get_or_create_default_user(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    description=settings.APP_TAGLINE,
    version=settings.APP_VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(receipts.router)
app.include_router(expenses.router)
app.include_router(analytics.router)
app.include_router(assistant.router)
app.include_router(reports.router)
app.include_router(review.router)
app.include_router(settings_router)


FRONTEND_DIST = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
FRONTEND_ASSETS = FRONTEND_DIST / "assets"
if FRONTEND_ASSETS.is_dir():
    app.mount("/assets", StaticFiles(directory=str(FRONTEND_ASSETS)), name="frontend-assets")


@app.get("/", tags=["Health"])
def root():
    index_file = FRONTEND_DIST / "index.html"
    if index_file.is_file():
        return FileResponse(str(index_file))
    return {
        "name": settings.APP_NAME,
        "tagline": settings.APP_TAGLINE,
        "version": settings.APP_VERSION,
        "docs_url": "/docs",
    }


@app.get("/health", tags=["Health"])
def health_check():
    return {
        "status": "ok",
        "gemini_configured": bool(
            settings.GEMINI_API_KEY and settings.GEMINI_API_KEY != "your_gemini_api_key_here"
        ),
        "supported_currencies": settings.SUPPORTED_CURRENCIES,
        "categories": EXPENSE_CATEGORIES,
    }


@app.get("/{spa_path:path}", include_in_schema=False)
def serve_spa(spa_path: str):
    """Serve built React SPA routes when frontend/dist is present (never exposes uploads)."""
    index_file = FRONTEND_DIST / "index.html"
    if index_file.is_file() and not spa_path.startswith(("docs", "redoc", "openapi.json")):
        return FileResponse(str(index_file))
    return {
        "name": settings.APP_NAME,
        "docs_url": "/docs",
    }
