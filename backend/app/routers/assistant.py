"""Database-grounded conversational AI Expense Assistant endpoint."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.routers import get_or_create_default_user
from app.schemas import AssistantQueryRequest, AssistantQueryResponse
from app.services.assistant_service import answer_expense_question
from app.services.currency_service import normalize_currency_code

router = APIRouter(prefix="/assistant", tags=["AI Assistant"])


@router.post("/query", response_model=AssistantQueryResponse)
def query_assistant(
    payload: AssistantQueryRequest,
    db: Session = Depends(get_db),
):
    """Answer natural-language financial questions grounded in real SQLite records."""
    user = get_or_create_default_user(db)
    target_currency = (
        normalize_currency_code(payload.reporting_currency) or user.reporting_currency
    )
    result = answer_expense_question(
        db=db,
        question=payload.question,
        reporting_currency=target_currency,
    )
    return AssistantQueryResponse(**result)
