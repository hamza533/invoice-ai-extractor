"""Settings an admin can change at runtime. Stored in `app_settings`; .env supplies the defaults."""

from dataclasses import asdict, dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import AppSetting
from app.validation import Rules

EDITABLE = (
    "confidence_threshold",
    "auto_approve",
    "llm_fallback",
    "rules",
    "google_sheet_id",
    "webhook_url",
)


@dataclass
class RuntimeSettings:
    confidence_threshold: float
    auto_approve: bool
    llm_fallback: bool
    google_sheet_id: str
    webhook_url: str
    rules: dict[str, bool] = field(default_factory=lambda: asdict(Rules()))

    @property
    def rule_set(self) -> Rules:
        defaults = asdict(Rules())
        return Rules(**{k: bool(self.rules.get(k, v)) for k, v in defaults.items()})


def load(session: Session) -> RuntimeSettings:
    env = get_settings()
    current: dict[str, Any] = {
        "confidence_threshold": env.confidence_threshold,
        "auto_approve": env.auto_approve,
        "llm_fallback": env.llm_fallback,
        "google_sheet_id": env.google_sheet_id,
        "webhook_url": env.webhook_url,
        "rules": asdict(Rules()),
    }
    for row in session.scalars(select(AppSetting)):
        if row.key in EDITABLE:
            current[row.key] = row.value
    return RuntimeSettings(**current)


def save(session: Session, changes: dict[str, Any], user_email: str) -> RuntimeSettings:
    for key, value in changes.items():
        if key not in EDITABLE:
            continue
        row = session.get(AppSetting, key)
        if row is None:
            session.add(AppSetting(key=key, value=value, updated_by=user_email))
        else:
            row.value = value
            row.updated_by = user_email
    session.commit()
    return load(session)
