"""Environment-driven configuration. Every variable is documented in .env.example."""

from decimal import Decimal
from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

INSECURE_SECRET = "change-me-in-env"  # noqa: S105  (placeholder; refused when COOKIE_SECURE=true)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Extraction
    azure_di_endpoint: str = ""
    azure_di_key: str = ""
    azure_di_api_version: str = "2024-11-30"
    gemini_api_key: str = ""
    llm_model: str = "gemini-3.6-flash"
    llm_fallback: bool = True
    extraction_mode: Literal["azure", "mock"] = "azure"

    # Database and storage
    database_url: str = "postgresql+psycopg://invoice:invoice@localhost:5432/invoice"
    storage_backend: Literal["local", "postgres", "azure_blob"] = "local"
    local_storage_dir: str = "data/uploads"
    azure_blob_connection_string: str = ""
    azure_blob_account_url: str = ""
    azure_blob_container: str = "invoices"

    # Web
    allowed_origins: str = "http://localhost:3000"
    session_secret: str = INSECURE_SECRET
    cookie_secure: bool = True
    session_hours: int = 12

    # Integrations
    google_service_account_json: str = ""
    google_sheet_id: str = ""
    webhook_url: str = ""
    webhook_secret: str = ""

    # Business rules
    confidence_threshold: float = Field(default=0.8, ge=0.5, le=0.99)
    auto_approve: bool = False

    # Demo mode and retention
    demo_mode: bool = False
    daily_cost_cap_usd: Decimal = Decimal("1.00")
    demo_uploads_per_hour: int = 30
    retention_days: int = 2555  # 7 years, a common bookkeeping retention period

    # Jobs
    worker_mode: Literal["embedded", "separate"] = "embedded"
    job_poll_seconds: float = 1.0
    job_lease_seconds: int = 300
    job_max_attempts: int = 5

    # Observability
    sentry_dsn: str = ""
    log_level: str = "INFO"

    # List prices used for cost reporting (USD)
    azure_price_per_page: Decimal = Decimal("0.01")
    # gemini-3.6-flash list price (Gemini API pricing page, 2026-11)
    llm_price_per_mtok_in: Decimal = Decimal("1.50")
    llm_price_per_mtok_out: Decimal = Decimal("7.50")

    @field_validator("database_url")
    @classmethod
    def _psycopg_driver(cls, v: str) -> str:
        # Neon and Render hand out postgres:// URLs; SQLAlchemy needs the driver name.
        for prefix in ("postgres://", "postgresql://"):
            if v.startswith(prefix):
                return "postgresql+psycopg://" + v[len(prefix) :]
        return v

    @property
    def origins(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]

    @property
    def retention_hours(self) -> int:
        return 24 if self.demo_mode else self.retention_days * 24


@lru_cache
def get_settings() -> Settings:
    return Settings()
