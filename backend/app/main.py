"""FastAPI application entrypoint for ExpenseMate AI."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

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


@app.get("/", tags=["Health"])
def root():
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
