"""Request and response models. They define the OpenAPI docs (see docs/api.md)."""

import uuid
from collections.abc import Sequence
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_serializer

from app.fields import FIELD_NAMES

DocumentStatus = Literal[
    "uploaded", "processing", "needs_review", "approved", "rejected", "exported", "failed"
]
Role = Literal["admin", "reviewer"]


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    email: str
    role: Role


class UserAdminOut(UserOut):
    is_active: bool
    created_at: datetime


class LoginIn(BaseModel):
    email: str = Field(max_length=320)
    password: str = Field(max_length=200)


class SessionOut(BaseModel):
    user: UserOut
    csrf_token: str


class DemoCredentials(BaseModel):
    email: str
    password: str


class AuthConfigOut(BaseModel):
    demo_mode: bool
    demo_credentials: DemoCredentials | None


class UserCreateIn(BaseModel):
    email: str = Field(max_length=320, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str = Field(min_length=12, max_length=200)
    role: Role


class IssueBrief(BaseModel):
    rule: str
    severity: Literal["error", "warning"]
    message: str


class IssueOut(IssueBrief):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    field: str | None


class DocumentSummary(BaseModel):
    id: uuid.UUID
    filename: str
    content_type: str
    size_bytes: int
    page_count: int
    status: DocumentStatus
    vendor_name: str | None
    vendor_tax_id: str | None
    invoice_number: str | None
    invoice_date: str | None
    total_amount: str | None
    currency: str | None
    flagged_fields: int
    issues: Sequence[IssueBrief]
    processing_ms: int | None
    cost_usd: Decimal
    error: str | None
    created_at: datetime
    updated_at: datetime

    @field_serializer("cost_usd")
    def _cost(self, value: Decimal) -> str:
        return f"{value:.4f}"


class BBox(BaseModel):
    page: int
    x: float
    y: float
    w: float
    h: float


class FieldOut(BaseModel):
    name: str
    label: str
    kind: Literal["text", "date", "amount", "currency"]
    value: str | None
    confidence: float | None
    source: Literal["azure", "llm", "manual"] | None
    required: bool
    flagged: bool
    bbox: BBox | None


class LineItemConfidence(BaseModel):
    description: float | None
    quantity: float | None
    unit_price: float | None
    amount: float | None


class LineItemOut(BaseModel):
    id: uuid.UUID
    position: int
    description: str | None
    quantity: str | None
    unit_price: str | None
    amount: str | None
    source: str
    confidence: LineItemConfidence


class CorrectionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    field: str
    old_value: str | None
    new_value: str | None
    user_email: str
    created_at: datetime


class ExportOut(BaseModel):
    id: uuid.UUID
    document_id: uuid.UUID
    document_filename: str
    invoice_number: str | None
    destination: Literal["sheets", "webhook", "csv"]
    status: Literal["queued", "sent", "failed", "skipped"]
    attempts: int
    detail: str | None
    created_by: str | None
    created_at: datetime
    updated_at: datetime


class Models(BaseModel):
    ocr: str
    llm: str | None


class DocumentDetail(DocumentSummary):
    fields: list[FieldOut]
    line_items: list[LineItemOut]
    issues: Sequence[IssueOut]
    corrections: list[CorrectionOut]
    exports: list[ExportOut]
    threshold: float
    models: Models
    reject_reason: str | None = None


class DocumentList(BaseModel):
    items: list[DocumentSummary]
    total: int
    page: int
    page_size: int
    counts: dict[str, int]


class DocumentStats(BaseModel):
    total: int
    today: int
    needs_review: int
    approved: int
    exported: int
    failed: int
    auto_cleared_pct: float
    avg_processing_ms: int | None
    avg_cost_usd: str


class UploadOut(BaseModel):
    documents: list[DocumentSummary]


class LineItemIn(BaseModel):
    description: str | None = Field(default=None, max_length=1000)
    quantity: str | None = Field(default=None, max_length=50)
    unit_price: str | None = Field(default=None, max_length=50)
    amount: str | None = Field(default=None, max_length=50)


class DocumentPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    fields: dict[str, str | None] | None = None
    line_items: list[LineItemIn] | None = Field(default=None, max_length=500)

    def unknown_fields(self) -> list[str]:
        return [k for k in (self.fields or {}) if k not in FIELD_NAMES]


class RejectIn(BaseModel):
    reason: str | None = Field(default=None, max_length=1000)


class BulkIds(BaseModel):
    ids: list[uuid.UUID] = Field(max_length=500)


class BulkResult(BaseModel):
    updated: int
    skipped: int = 0  # selected but not approved: still needs review, or not in review


class ExportIn(BaseModel):
    document_ids: list[uuid.UUID] = Field(min_length=1, max_length=500)
    destination: Literal["sheets", "webhook"]


class ExportsQueued(BaseModel):
    exports: list[ExportOut]


class ExportStats(BaseModel):
    total: int
    sent: int
    failed: int
    success_rate: float


class ExportList(BaseModel):
    items: list[ExportOut]
    total: int
    page: int
    page_size: int
    stats: ExportStats


class TestWebhookOut(BaseModel):
    ok: bool
    status_code: int | None
    detail: str


class RulesModel(BaseModel):
    line_items_sum: bool = True
    totals: bool = True
    dates: bool = True
    duplicate: bool = True
    currency: bool = True


class Integrations(BaseModel):
    azure: bool
    llm: bool
    sheets: bool
    webhook: bool


class SettingsOut(BaseModel):
    confidence_threshold: float
    auto_approve: bool
    llm_fallback: bool
    rules: RulesModel
    google_sheet_id: str
    webhook_url: str
    integrations: Integrations
    demo_mode: bool
    storage_backend: str
    worker_mode: str
    extraction_mode: str
    retention_days: int
    llm_model: str


class SettingsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confidence_threshold: float | None = Field(default=None, ge=0.5, le=0.99)
    auto_approve: bool | None = None
    llm_fallback: bool | None = None
    rules: RulesModel | None = None
    google_sheet_id: str | None = Field(default=None, max_length=200)
    webhook_url: str | None = Field(default=None, max_length=500, pattern=r"^(https?://.*)?$")


class UsageSummary(BaseModel):
    today_cost_usd: str
    daily_cap_usd: str
    docs_today: int
    demo_mode: bool
    retention_hours: int
