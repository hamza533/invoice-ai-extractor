"""Demo mode: per-IP rate limit, daily cost cap, 24-hour deletion, destructive actions disabled."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlalchemy.orm import Session

from app import demo
from app.models import Document, UsageLog
from tests.conftest import run_jobs, upload

SAMPLE = "northwind-office-supplies.pdf"


def test_upload_rate_limit_per_ip(
    client: TestClient, reviewer: dict[str, str], set_env: Any
) -> None:
    set_env("DEMO_MODE", "true")
    set_env("DEMO_UPLOADS_PER_HOUR", "2")
    upload(client, reviewer, SAMPLE, SAMPLE)
    files = [("files", (SAMPLE, b"%PDF-1.4", "application/pdf"))]
    response = client.post("/documents", files=files, headers=reviewer)
    assert response.status_code == 429 and "per hour" in response.json()["detail"]


def test_daily_cost_cap(
    client: TestClient, reviewer: dict[str, str], db: Session, set_env: Any
) -> None:
    set_env("DEMO_MODE", "true")
    set_env("DAILY_COST_CAP_USD", "0.05")
    db.add(UsageLog(provider="azure", operation="prebuilt-invoice", cost_usd=Decimal("0.05")))
    db.commit()
    files = [("files", (SAMPLE, b"%PDF-1.4", "application/pdf"))]
    response = client.post("/documents", files=files, headers=reviewer)
    assert response.status_code == 429 and "today's limit" in response.json()["detail"]


def test_uploads_are_deleted_after_24_hours_in_demo(
    client: TestClient, reviewer: dict[str, str], db: Session, set_env: Any
) -> None:
    set_env("DEMO_MODE", "true")
    old, fresh = (d["id"] for d in upload(client, reviewer, SAMPLE, "helios-cloud-hosting.png"))
    run_jobs()
    db.execute(
        update(Document)
        .where(Document.id == old)
        .values(created_at=datetime.now(UTC) - timedelta(hours=25))
    )
    db.commit()
    assert demo.purge_expired(db) == 1
    assert client.get(f"/documents/{old}").status_code == 404
    assert client.get(f"/documents/{fresh}").status_code == 200


def test_sample_documents_survive_purge(db: Session, set_env: Any) -> None:
    set_env("DEMO_MODE", "true")
    from app import seed

    seed.main()
    db.execute(update(Document).values(created_at=datetime.now(UTC) - timedelta(days=3)))
    db.commit()
    assert demo.purge_expired(db) == 0


def test_destructive_actions_disabled(
    client: TestClient, admin: dict[str, str], set_env: Any
) -> None:
    doc_id = upload(client, admin, SAMPLE)[0]["id"]
    set_env("DEMO_MODE", "true")
    assert client.delete(f"/documents/{doc_id}", headers=admin).status_code == 403
    assert client.put("/settings", json={"auto_approve": True}, headers=admin).status_code == 403
    config = client.get("/auth/config").json()
    assert config["demo_mode"] is True and config["demo_credentials"]["email"]


def test_admin_can_delete_outside_demo(client: TestClient, admin: dict[str, str]) -> None:
    doc_id = upload(client, admin, SAMPLE)[0]["id"]
    assert client.delete(f"/documents/{doc_id}", headers=admin).status_code == 204
