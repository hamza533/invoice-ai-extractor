"""Demo-mode guards (CONVENTIONS section 4.7) and the retention purge job.

Both use the database, not process memory, so they hold across API replicas.
"""

import logging
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import AuthSession, Document, Job, LoginAttempt, UsageLog
from app.storage import get_storage

log = logging.getLogger(__name__)


def start_of_day() -> datetime:
    return datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)


def cost_today(session: Session) -> Decimal:
    total = session.scalar(
        select(func.coalesce(func.sum(UsageLog.cost_usd), 0)).where(
            UsageLog.created_at >= start_of_day()
        )
    )
    return Decimal(str(total or 0))


def check_upload_allowed(session: Session, ip: str, n_files: int) -> None:
    settings = get_settings()
    if not settings.demo_mode:
        return
    since = datetime.now(UTC) - timedelta(hours=1)
    recent = (
        session.scalar(
            select(func.count(Document.id)).where(
                Document.uploader_ip == ip, Document.created_at >= since
            )
        )
        or 0
    )
    if recent + n_files > settings.demo_uploads_per_hour:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            f"The demo allows {settings.demo_uploads_per_hour} invoices per hour. "
            "Please try again a little later.",
        )
    if cost_today(session) >= settings.daily_cost_cap_usd:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "The demo has reached today's limit. It resets at midnight (UTC), "
            "so please come back then.",
        )


def forbid_in_demo(action: str) -> None:
    if get_settings().demo_mode:
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"{action} isn't available in the demo.")


def purge_expired(session: Session) -> int:
    """Delete uploads past their retention period (24 h in demo mode), with their files,
    plus expired sessions, old login attempts and finished jobs."""
    settings = get_settings()
    now = datetime.now(UTC)
    cutoff = now - timedelta(hours=settings.retention_hours)
    expired = session.scalars(
        select(Document).where(Document.created_at < cutoff, Document.is_sample.is_(False))
    ).all()
    for doc in expired:
        try:
            get_storage(doc.storage_backend).delete(doc.storage_path)
        except Exception:
            log.warning("could not delete stored file", extra={"document_id": str(doc.id)})
        session.delete(doc)
    session.execute(delete(AuthSession).where(AuthSession.expires_at < now))
    session.execute(delete(LoginAttempt).where(LoginAttempt.created_at < now - timedelta(days=1)))
    session.execute(
        delete(Job).where(Job.status == "done", Job.updated_at < now - timedelta(days=7))
    )
    session.commit()
    if expired:
        log.info("purged expired documents", extra={"count": len(expired)})
    return len(expired)
