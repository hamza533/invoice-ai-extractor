from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import auth, demo, pipeline, runtime_settings
from app.config import get_settings
from app.db import get_db
from app.models import Document, User
from app.schemas import (
    Integrations,
    RulesModel,
    SettingsIn,
    SettingsOut,
    UsageSummary,
    UserAdminOut,
    UserCreateIn,
)

router = APIRouter(tags=["settings"])


def _settings_out(current: runtime_settings.RuntimeSettings) -> SettingsOut:
    env = get_settings()
    return SettingsOut(
        confidence_threshold=current.confidence_threshold,
        auto_approve=current.auto_approve,
        llm_fallback=current.llm_fallback,
        rules=RulesModel(**current.rules),
        google_sheet_id=current.google_sheet_id,
        webhook_url=current.webhook_url,
        integrations=Integrations(
            azure=bool(env.azure_di_endpoint and env.azure_di_key),
            llm=bool(env.gemini_api_key),
            sheets=bool(env.google_service_account_json and current.google_sheet_id),
            webhook=bool(current.webhook_url),
        ),
        demo_mode=env.demo_mode,
        storage_backend=env.storage_backend,
        worker_mode=env.worker_mode,
        extraction_mode=env.extraction_mode,
        retention_days=max(1, env.retention_hours // 24),
        llm_model=env.llm_model,
    )


@router.get("/settings", response_model=SettingsOut)
def read_settings(
    _: User = Depends(auth.current_user), db: Session = Depends(get_db)
) -> SettingsOut:
    return _settings_out(runtime_settings.load(db))


@router.put("/settings", response_model=SettingsOut)
def update_settings(
    body: SettingsIn, user: User = Depends(auth.require_admin), db: Session = Depends(get_db)
) -> SettingsOut:
    demo.forbid_in_demo("Changing settings")
    changes = body.model_dump(exclude_none=True)
    before = runtime_settings.load(db).confidence_threshold
    saved = runtime_settings.save(db, changes, user.email)
    if saved.confidence_threshold != before:
        pipeline.refresh_flag_counts(db, saved.confidence_threshold)
    return _settings_out(saved)


@router.get("/users", response_model=list[UserAdminOut], tags=["users"])
def list_users(
    _: User = Depends(auth.require_admin), db: Session = Depends(get_db)
) -> list[UserAdminOut]:
    return [UserAdminOut.model_validate(u) for u in db.scalars(select(User).order_by(User.email))]


@router.post(
    "/users", response_model=UserAdminOut, status_code=status.HTTP_201_CREATED, tags=["users"]
)
def create_user(
    body: UserCreateIn, _: User = Depends(auth.require_admin), db: Session = Depends(get_db)
) -> UserAdminOut:
    demo.forbid_in_demo("Creating users")
    try:
        user = auth.create_user(db, body.email, body.password, body.role)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Someone with that email already has an account."
        ) from exc
    return UserAdminOut.model_validate(user)


@router.get("/usage/summary", response_model=UsageSummary, tags=["usage"])
def usage_summary(
    _: User = Depends(auth.current_user), db: Session = Depends(get_db)
) -> UsageSummary:
    env = get_settings()
    docs_today = db.scalar(
        select(func.count(Document.id)).where(Document.created_at >= demo.start_of_day())
    )
    return UsageSummary(
        today_cost_usd=f"{demo.cost_today(db):.4f}",
        daily_cap_usd=f"{env.daily_cost_cap_usd:.2f}",
        docs_today=docs_today or 0,
        demo_mode=env.demo_mode,
        retention_hours=env.retention_hours,
    )
