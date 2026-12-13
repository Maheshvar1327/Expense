"""Pydantic schemas for request/response validation and AI structured output."""

from datetime import date, datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


VALIDATION_STATUSES = Literal[
    "Verified",
    "Needs Review",
    "Potential Duplicate",
    "Unreadable",
    "Missing Receipt",
]

EXPENSE_CATEGORIES = [
    "Food & Dining",
    "Transportation",
    "Lodging & Travel",
    "Office Supplies",
    "Software & Subscriptions",
    "Utilities & Telecom",
    "Events & Marketing",
    "Equipment & Hardware",
    "Healthcare",
    "Professional Services",
    "Shopping & Retail",
    "Uncategorized",
]


class ExpenseItemBase(BaseModel):
    description: str = Field(..., min_length=1, max_length=255)
    quantity: Optional[float] = None
    unit_price: Optional[float] = None
    total: Optional[float] = None
    category: Optional[str] = None


class ExpenseItemOut(ExpenseItemBase):
    id: int
    expense_id: int

    model_config = {"from_attributes": True}


class ReviewAlertOut(BaseModel):
    id: int
    expense_id: Optional[int] = None
    receipt_id: Optional[int] = None
    related_expense_id: Optional[int] = None
    alert_type: str
    severity: str
    explanation: str
    status: str
    created_at: datetime
    resolved_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class ReviewAlertUpdate(BaseModel):
    status: Literal["open", "resolved", "dismissed"]


class ReceiptOut(BaseModel):
    id: int
    user_id: int
    filename: str
    file_hash: str
    file_type: str
    file_size_bytes: int
    detected_language: Optional[str] = None
    processing_status: str
    readability_status: Optional[str] = None
    extraction_confidence: Optional[float] = None
    blur_score: Optional[float] = None
    raw_extraction_json: Optional[str] = None
    ocr_fallback_text: Optional[str] = None
    error_message: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class ExpenseCreate(BaseModel):
    receipt_id: Optional[int] = None
    merchant: Optional[str] = None
    merchant_address: Optional[str] = None
    transaction_date: Optional[date] = None
    transaction_time: Optional[str] = None
    receipt_number: Optional[str] = None
    subtotal: Optional[float] = None
    tax: Optional[float] = None
    discount: Optional[float] = None
    total: Optional[float] = None
    original_currency: Optional[str] = None
    currency_needs_confirmation: bool = False
    reporting_currency: Optional[str] = None
    category: str = "Uncategorized"
    payment_method: Optional[str] = None
    notes: Optional[str] = None
    validation_status: Optional[VALIDATION_STATUSES] = None
    has_missing_receipt: bool = False
    items: List[ExpenseItemBase] = Field(default_factory=list)


class ExpenseUpdate(BaseModel):
    merchant: Optional[str] = None
    merchant_address: Optional[str] = None
    transaction_date: Optional[date] = None
    transaction_time: Optional[str] = None
    receipt_number: Optional[str] = None
    subtotal: Optional[float] = None
    tax: Optional[float] = None
    discount: Optional[float] = None
    total: Optional[float] = None
    original_currency: Optional[str] = None
    currency_needs_confirmation: Optional[bool] = None
    reporting_currency: Optional[str] = None
    category: Optional[str] = None
    payment_method: Optional[str] = None
    notes: Optional[str] = None
    validation_status: Optional[VALIDATION_STATUSES] = None
    items: Optional[List[ExpenseItemBase]] = None
    recheck_validation: bool = True


class ExpenseOut(BaseModel):
    id: int
    user_id: int
    receipt_id: Optional[int] = None
    merchant: Optional[str] = None
    merchant_address: Optional[str] = None
    transaction_date: Optional[date] = None
    transaction_time: Optional[str] = None
    receipt_number: Optional[str] = None
    subtotal: Optional[float] = None
    tax: Optional[float] = None
    discount: Optional[float] = None
    total: Optional[float] = None
    original_currency: Optional[str] = None
    currency_needs_confirmation: bool
    converted_amount: Optional[float] = None
    reporting_currency: str
    exchange_rate: Optional[float] = None
    conversion_date: Optional[datetime] = None
    conversion_status: str
    category: str
    payment_method: Optional[str] = None
    notes: Optional[str] = None
    validation_status: str
    created_at: datetime
    updated_at: datetime
    items: List[ExpenseItemOut] = Field(default_factory=list)
    alerts: List[ReviewAlertOut] = Field(default_factory=list)
    receipt: Optional[ReceiptOut] = None

    model_config = {"from_attributes": True}


class ReceiptAnalyzeResponse(BaseModel):
    receipt: ReceiptOut
    extracted_expense: Optional[ExpenseOut] = None
    alerts: List[ReviewAlertOut] = Field(default_factory=list)
    needs_currency_confirmation: bool = False
    ai_provider: str = "gemini"
    message: str


class GeminiReceiptItemSchema(BaseModel):
    """No-default schema required by google-genai response_schema validator."""

    description: str
    quantity: Optional[float]
    unit_price: Optional[float]
    item_total: Optional[float]
    expense_category: Optional[str]


class GeminiReceiptExtractionSchema(BaseModel):
    """No-default structured schema enforced on Gemini API JSON output."""

    merchant_name: Optional[str]
    transaction_date: Optional[str]
    transaction_time: Optional[str]
    receipt_number: Optional[str]
    merchant_address: Optional[str]
    subtotal: Optional[float]
    tax_amount: Optional[float]
    discount: Optional[float]
    final_amount: Optional[float]
    original_currency: Optional[str]
    currency_confidence: Optional[str]
    currency_reasoning: Optional[str]
    payment_method: Optional[str]
    overall_category: Optional[str]
    items: List[GeminiReceiptItemSchema]
    detected_language: Optional[str]
    extraction_confidence: Optional[float]
    readability_status: Literal["clear", "partially_readable", "unreadable"]
    readability_notes: Optional[str]


class StructuredReceiptItem(BaseModel):
    description: str
    quantity: Optional[float] = None
    unit_price: Optional[float] = None
    item_total: Optional[float] = None
    expense_category: Optional[str] = None


class StructuredReceiptExtraction(BaseModel):
    """Schema enforced on Gemini structured JSON extraction."""

    merchant_name: Optional[str] = None
    transaction_date: Optional[str] = Field(
        default=None, description="ISO YYYY-MM-DD format if identifiable, else null"
    )
    transaction_time: Optional[str] = None
    receipt_number: Optional[str] = None
    merchant_address: Optional[str] = None

    subtotal: Optional[float] = None
    tax_amount: Optional[float] = None
    discount: Optional[float] = None
    final_amount: Optional[float] = None
    original_currency: Optional[str] = Field(
        default=None, description="3-letter ISO 4217 code e.g. INR, USD, EUR, GBP, SGD, AED, or null if uncertain"
    )
    currency_confidence: Optional[str] = Field(
        default=None, description="high, medium, low, or unknown"
    )
    currency_reasoning: Optional[str] = None
    payment_method: Optional[str] = None
    overall_category: Optional[str] = None

    items: List[StructuredReceiptItem] = Field(default_factory=list)

    detected_language: Optional[str] = None
    extraction_confidence: Optional[float] = None
    readability_status: Literal["clear", "partially_readable", "unreadable"] = "clear"
    readability_notes: Optional[str] = None


class AssistantQueryRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=1000)
    reporting_currency: Optional[str] = None


class AssistantQueryResponse(BaseModel):
    answer: str
    date_range: Optional[str] = None
    reporting_currency: str
    total_matched_amount: Optional[float] = None
    matched_count: int = 0
    includes_incomplete_or_pending: bool = False
    supporting_expenses: List[ExpenseOut] = Field(default_factory=list)
    query_summary: Dict[str, Any] = Field(default_factory=dict)
    ai_grounded: bool = True


class SettingsOut(BaseModel):
    user_id: int
    name: str
    email: str
    reporting_currency: str
    supported_currencies: List[str]
    gemini_configured: bool
    gemini_model: str
    tesseract_available: bool
    mvp_limitations: List[str]


class SettingsUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    email: Optional[str] = Field(default=None, min_length=3, max_length=255)
    reporting_currency: Optional[str] = None
