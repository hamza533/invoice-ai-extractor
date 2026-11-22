"""Durable job queue: survives a killed worker, retries with backoff, dead-letters, is idempotent."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app import jobs, pipeline
from app.models import Document, Job
from app.worker import Worker
from tests.conftest import run_jobs, upload

SAMPLE = "northwind-office-supplies.pdf"


def test_enqueue_is_idempotent(db: Session) -> None:
    for _ in range(3):
        jobs.enqueue(db, "extract", {"document_id": str(uuid.uuid4())}, "same-key")
    db.commit()
    assert db.scalar(select(func.count(Job.id))) == 1


def test_job_from_killed_worker_is_reclaimed_and_finishes(
    client: TestClient, reviewer: dict[str, str], db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    doc_id = uuid.UUID(upload(client, reviewer, SAMPLE)[0]["id"])

    # Worker A claims the job and dies mid-extraction (after setting status=processing).
    claimed = jobs.claim(db, "worker-a")
    assert claimed is not None
    db.execute(update(Document).where(Document.id == doc_id).values(status="processing"))
    db.commit()

    # While the lease is valid nobody else can take it.
    assert Worker("worker-b").run_once() is False

    # Lease expires → worker B reclaims it and completes the extraction.
    db.execute(
        update(Job)
        .where(Job.id == claimed.id)
        .values(locked_at=datetime.now(UTC) - timedelta(hours=1))
    )
    db.commit()
    assert Worker("worker-b").run_once() is True
    db.expire_all()
    job = db.get(Job, claimed.id)
    assert job is not None and job.status == "done" and job.attempts == 2
    assert db.get(Document, doc_id).status == "needs_review"  # type: ignore[union-attr]


def test_failures_retry_with_backoff_then_dead_letter(
    client: TestClient, reviewer: dict[str, str], db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    doc_id = uuid.UUID(upload(client, reviewer, SAMPLE)[0]["id"])

    def boom(*_: object, **__: object) -> None:
        raise ConnectionError("Azure unreachable")

    monkeypatch.setattr(pipeline, "run_extraction", boom)
    worker = Worker("w")
    for attempt in range(1, 6):
        assert worker.run_once() is True
        job = db.scalars(select(Job)).one()
        db.refresh(job)
        assert job.attempts == attempt
        if attempt < 5:
            assert job.status == "queued" and job.run_after > datetime.now(UTC)
            db.execute(update(Job).values(run_after=datetime.now(UTC)))  # skip the wait
            db.commit()
    assert job.status == "dead" and "Azure unreachable" in (job.last_error or "")
    doc = db.get(Document, doc_id)
    db.refresh(doc)
    assert doc is not None and doc.status == "failed"


def test_reprocess_runs_extraction_again(client: TestClient, reviewer: dict[str, str]) -> None:
    doc_id = upload(client, reviewer, SAMPLE)[0]["id"]
    run_jobs()
    assert (
        client.post(f"/documents/{doc_id}/reprocess", headers=reviewer).json()["status"]
        == "uploaded"
    )
    assert run_jobs() == 1
    detail = client.get(f"/documents/{doc_id}").json()
    assert detail["status"] == "needs_review" and len(detail["fields"]) == 14


def test_release_returns_job_to_queue(db: Session) -> None:
    jobs.enqueue(db, "extract", {"document_id": str(uuid.uuid4())}, "k")
    db.commit()
    job = jobs.claim(db, "w")
    assert job is not None
    jobs.release(db, job.id)
    db.refresh(job)
    assert job.status == "queued" and job.attempts == 0
