"""Router helpers and package initialization."""

from sqlalchemy.orm import Session
from app.config import settings as app_settings
from app.models import User


def get_or_create_default_user(db: Session) -> User:
    """Return the workspace user profile, creating a default profile on first run."""
    user = db.query(User).order_by(User.id.asc()).first()
    if not user:
        user = User(
            name="Hackathon Workspace",
            email="workspace@expensemate.ai",
            reporting_currency=app_settings.DEFAULT_REPORTING_CURRENCY,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    return user
