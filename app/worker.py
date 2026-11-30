"""Job worker. `python -m app.worker` runs it as its own process (WORKER_MODE=separate);
`start_embedded()` runs it in a thread inside the API (WORKER_MODE=embedded, free demo host).

Shutdown is graceful: on SIGTERM the worker stops claiming, lets the current job finish, and any
job it could not finish is released back to the queue (or reclaimed when its lease expires).
"""

import logging
import os
import signal
import socket
import threading
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app import demo, exports, jobs, pipeline
from app.config import get_settings
from app.db import get_sessionmaker
from app.extraction import ExtractionError, PermanentExtractionError
from app.logging_setup import configure_logging, request_id_var
from app.models import Document, Export

log = logging.getLogger(__name__)

PURGE_EVERY = timedelta(minutes=10)


def _extract(session: Session, payload: dict[str, str]) -> None:
    pipeline.process_document(session, uuid.UUID(payload["document_id"]))


def _export(session: Session, payload: dict[str, str]) -> None:
    exports.deliver(session, uuid.UUID(payload["export_id"]))


HANDLERS: dict[str, Callable[[Session, dict[str, str]], None]] = {
    "extract": _extract,
    "export": _export,
}


def _reason(exc: Exception) -> str:
    """Extraction failures get a plain message for people; export failures keep the technical
    reason, which only admins see (as a tooltip) on the Exports page."""
    if isinstance(exc, ExtractionError):
        return exc.user_message
    return str(exc) or type(exc).__name__


def _on_dead(session: Session, kind: str, payload: dict[str, str], error: str) -> None:
    """Make the final failure visible to people, not only in the jobs table."""
    session.rollback()
    if kind == "extract":
        doc = session.get(Document, uuid.UUID(payload["document_id"]))
        if doc is not None and doc.status in ("uploaded", "processing"):
            doc.status = "failed"
            doc.error = error[:500]
    elif kind == "export":
        export = session.get(Export, uuid.UUID(payload["export_id"]))
        if export is not None:
            export.status = "failed"
            export.detail = error[:500]
    session.commit()


class Worker:
    def __init__(self, worker_id: str | None = None) -> None:
        self.worker_id = worker_id or f"{socket.gethostname()}-{os.getpid()}-{uuid.uuid4().hex[:6]}"
        self.stop = threading.Event()
        self._last_purge = datetime.min.replace(tzinfo=UTC)

    def run_once(self) -> bool:
        """Claim and run one job. Returns False when the queue was empty."""
        maker = get_sessionmaker()
        with maker() as session:
            job = jobs.claim(session, self.worker_id)
            if job is None:
                return False
            job_id, kind, payload = job.id, job.kind, dict(job.payload)
        token = request_id_var.set(f"job-{job_id}")
        try:
            with maker() as session:
                try:
                    HANDLERS[kind](session, payload)
                except Exception as exc:
                    permanent = isinstance(exc, PermanentExtractionError | KeyError)
                    log.warning(
                        "job failed",
                        extra={"job_id": job_id, "kind": kind, "error": type(exc).__name__},
                    )
                    session.rollback()
                    if jobs.fail(session, job_id, f"{type(exc).__name__}: {exc}", permanent):
                        _on_dead(session, kind, payload, _reason(exc))
                    return True
                jobs.complete(session, job_id)
        except BaseException:
            # Interrupted mid-job (KeyboardInterrupt/SystemExit): give the job back.
            with maker() as session:
                jobs.release(session, job_id)
            raise
        finally:
            request_id_var.reset(token)
        return True

    def maybe_purge(self) -> None:
        if datetime.now(UTC) - self._last_purge < PURGE_EVERY:
            return
        self._last_purge = datetime.now(UTC)
        try:
            with get_sessionmaker()() as session:
                demo.purge_expired(session)
        except Exception:
            log.exception("purge failed")

    def run(self) -> None:
        log.info("worker started", extra={"worker_id": self.worker_id})
        poll = get_settings().job_poll_seconds
        while not self.stop.is_set():
            self.maybe_purge()
            try:
                worked = self.run_once()
            except Exception:
                log.exception("worker loop error")
                worked = False
            if not worked:
                self.stop.wait(poll)
        log.info("worker stopped", extra={"worker_id": self.worker_id})


_embedded: tuple[Worker, threading.Thread] | None = None


def start_embedded() -> None:
    global _embedded
    worker = Worker()
    thread = threading.Thread(target=worker.run, name="embedded-worker", daemon=True)
    thread.start()
    _embedded = (worker, thread)


def stop_embedded(timeout: float = 30.0) -> None:
    if _embedded is not None:
        worker, thread = _embedded
        worker.stop.set()
        thread.join(timeout)


def main() -> None:
    configure_logging()
    worker = Worker()

    def _stop(signum: int, _frame: object) -> None:
        log.info("shutdown requested", extra={"signal": signum})
        worker.stop.set()

    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)
    worker.run()


if __name__ == "__main__":
    main()
