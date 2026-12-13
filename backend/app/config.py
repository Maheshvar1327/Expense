"""Application configuration loaded from environment variables."""

from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Backend configuration settings."""

    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "ExpenseMate AI"
    APP_TAGLINE: str = "Every Receipt Has a Story. Let AI Organize It."
    APP_VERSION: str = "1.0.0"

    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.1-flash-lite"

    DATABASE_URL: str = f"sqlite:///{(BASE_DIR / 'expensemate.db').as_posix()}"

    DEFAULT_REPORTING_CURRENCY: str = "INR"
    SUPPORTED_CURRENCIES: List[str] = ["INR", "USD", "EUR", "GBP", "SGD", "AED"]

    MAX_UPLOAD_SIZE_MB: int = 10
    UPLOAD_DIR: str = str(BASE_DIR / "uploads")

    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    TESSERACT_CMD: str = ""
    EXCHANGE_RATE_API_URL: str = "https://open.er-api.com/v6/latest"

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def max_upload_bytes(self) -> int:
        return self.MAX_UPLOAD_SIZE_MB * 1024 * 1024

    @property
    def upload_path(self) -> Path:
        path = Path(self.UPLOAD_DIR)
        if not path.is_absolute():
            path = (BASE_DIR / path).resolve()
        path.mkdir(parents=True, exist_ok=True)
        return path


settings = Settings()
