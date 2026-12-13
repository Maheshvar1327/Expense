"""SQLAlchemy ORM models for ExpenseMate AI."""

from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import relationship

from app.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    """Single-workspace default user profile and preferences."""

    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False, default="Alex Rivera")
    email = Column(String(255), nullable=False, default="alex@expensemate.ai")
    reporting_currency = Column(String(10), nullable=False, default="INR")
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    receipts = relationship("Receipt", back_populates="user", cascade="all, delete-orphan")
    expenses = relationship("Expense", back_populates="user", cascade="all, delete-orphan")


class Receipt(Base):
    """Uploaded receipt document metadata and preserved raw AI extraction."""

    __tablename__ = "receipts"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    filename = Column(String(255), nullable=False)
    stored_filename = Column(String(255), nullable=False, unique=True)
    file_hash = Column(String(64), nullable=False, index=True)
    file_path = Column(String(500), nullable=False)
    file_type = Column(String(50), nullable=False)
    file_size_bytes = Column(Integer, nullable=False)
    detected_language = Column(String(64), nullable=True)
    processing_status = Column(String(32), nullable=False, default="uploaded")
    readability_status = Column(String(32), nullable=True)
    extraction_confidence = Column(Float, nullable=True)
    blur_score = Column(Float, nullable=True)
    raw_extraction_json = Column(Text, nullable=True)
    ocr_fallback_text = Column(Text, nullable=True)
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    user = relationship("User", back_populates="receipts")
    expenses = relationship("Expense", back_populates="receipt")
    alerts = relationship("ReviewAlert", back_populates="receipt", cascade="all, delete-orphan")


class Expense(Base):
    """Structured financial expense record with historical currency conversion."""

    __tablename__ = "expenses"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    receipt_id = Column(Integer, ForeignKey("receipts.id", ondelete="SET NULL"), nullable=True, index=True)

    merchant = Column(String(255), nullable=True, index=True)
    merchant_address = Column(Text, nullable=True)
    transaction_date = Column(Date, nullable=True, index=True)
    transaction_time = Column(String(32), nullable=True)
    receipt_number = Column(String(120), nullable=True, index=True)

    subtotal = Column(Float, nullable=True)
    tax = Column(Float, nullable=True)
    discount = Column(Float, nullable=True)
    total = Column(Float, nullable=True)

    original_currency = Column(String(10), nullable=True, index=True)
    currency_needs_confirmation = Column(Boolean, nullable=False, default=False)
    converted_amount = Column(Float, nullable=True)
    reporting_currency = Column(String(10), nullable=False, default="INR")
    exchange_rate = Column(Float, nullable=True)
    conversion_date = Column(DateTime(timezone=True), nullable=True)
    conversion_status = Column(String(32), nullable=False, default="pending")

    category = Column(String(100), nullable=False, default="Uncategorized", index=True)
    payment_method = Column(String(64), nullable=True)
    notes = Column(Text, nullable=True)
    validation_status = Column(String(32), nullable=False, default="Needs Review", index=True)

    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    user = relationship("User", back_populates="expenses")
    receipt = relationship("Receipt", back_populates="expenses")
    items = relationship("ExpenseItem", back_populates="expense", cascade="all, delete-orphan")
    alerts = relationship(
        "ReviewAlert",
        foreign_keys="ReviewAlert.expense_id",
        back_populates="expense",
        cascade="all, delete-orphan",
    )


class ExpenseItem(Base):
    """Line item belonging to an expense transaction."""

    __tablename__ = "expense_items"

    id = Column(Integer, primary_key=True, index=True)
    expense_id = Column(Integer, ForeignKey("expenses.id", ondelete="CASCADE"), nullable=False, index=True)
    description = Column(String(255), nullable=False)
    quantity = Column(Float, nullable=True)
    unit_price = Column(Float, nullable=True)
    total = Column(Float, nullable=True)
    category = Column(String(100), nullable=True)

    expense = relationship("Expense", back_populates="items")


class ReviewAlert(Base):
    """Validation and review alert explaining why a transaction needs human attention."""

    __tablename__ = "review_alerts"

    id = Column(Integer, primary_key=True, index=True)
    expense_id = Column(Integer, ForeignKey("expenses.id", ondelete="CASCADE"), nullable=True, index=True)
    receipt_id = Column(Integer, ForeignKey("receipts.id", ondelete="CASCADE"), nullable=True, index=True)
    related_expense_id = Column(Integer, ForeignKey("expenses.id", ondelete="SET NULL"), nullable=True)
    alert_type = Column(String(64), nullable=False, index=True)
    severity = Column(String(20), nullable=False, default="medium")
    explanation = Column(Text, nullable=False)
    status = Column(String(20), nullable=False, default="open", index=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    resolved_at = Column(DateTime(timezone=True), nullable=True)

    expense = relationship("Expense", foreign_keys=[expense_id], back_populates="alerts")
    receipt = relationship("Receipt", back_populates="alerts")


class ExchangeRateCache(Base):
    """Short-lived cache for exchange rates fetched from external API (never hardcoded)."""

    __tablename__ = "exchange_rate_cache"

    id = Column(Integer, primary_key=True, index=True)
    base_currency = Column(String(10), nullable=False, index=True)
    target_currency = Column(String(10), nullable=False, index=True)
    rate = Column(Float, nullable=False)
    source = Column(String(120), nullable=False)
    fetched_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
