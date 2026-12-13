"""Review center endpoints for managing validation alerts."""

from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Expense, ReviewAlert
from app.schemas import ReviewAlertOut, ReviewAlertUpdate

router = APIRouter(prefix="/review", tags=["Review Center"])


@router.get("/alerts", response_model=List[ReviewAlertOut])
def list_review_alerts(
    status: Optional[str] = Query(default=None, pattern="^(open|resolved|dismissed|all)$"),
    alert_type: Optional[str] = None,
    db: Session = Depends(get_db),
):
    """List validation review alerts ordered by severity and newest first."""
    query = db.query(ReviewAlert)
    if status and status != "all":
        query = query.filter(ReviewAlert.status == status)
    if alert_type and alert_type != "all":
        query = query.filter(ReviewAlert.alert_type == alert_type)
    return query.order_by(ReviewAlert.created_at.desc()).all()


@router.put("/alerts/{alert_id}", response_model=ReviewAlertOut)
def update_review_alert(
    alert_id: int,
    payload: ReviewAlertUpdate,
    mark_expense_verified: bool = False,
    db: Session = Depends(get_db),
):
    """Resolve or dismiss a validation alert and optionally verify the linked expense."""
    alert = db.query(ReviewAlert).filter(ReviewAlert.id == alert_id).first()
    if not alert:
        raise HTTPException(status_code=404, detail="Review alert not found.")

    alert.status = payload.status
    alert.resolved_at = (
        datetime.now(timezone.utc) if payload.status in {"resolved", "dismissed"} else None
    )

    if mark_expense_verified and alert.expense_id and payload.status in {"resolved", "dismissed"}:
        expense = db.query(Expense).filter(Expense.id == alert.expense_id).first()
        if expense:
            # Resolve remaining open alerts on this expense only if user explicitly verifies
            other_open = (
                db.query(ReviewAlert)
                .filter(
                    ReviewAlert.expense_id == expense.id,
                    ReviewAlert.id != alert.id,
                    ReviewAlert.status == "open",
                )
                .count()
            )
            if other_open == 0:
                expense.validation_status = "Verified"

    db.commit()
    db.refresh(alert)
    return alert
