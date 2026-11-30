"""Document processing: extract → LLM fallback for weak required fields → normalise → validate.

`process_document` is idempotent per document: it can be re-run after a crash (the job is
reclaimed when its lease expires) and replaces whatever a previous half-finished run wrote.
"""

import logging
import time
import uuid
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import azure_di, llm, mock_extractor, runtime_settings
from app.config import get_settings
from app.extraction import ExtractedValue, ExtractionError, ExtractionResult
from app.fields import FIELD_NAMES, REQUIRED_FIELDS
from app.models import Document, DocumentField, LineItem, UsageLog, ValidationIssue
from app.normalize import comparable, normalize_field, normalize_quantity
from app.storage import get_storage
from app.validation import DuplicateMatch, Issue, Rules, validate

log = logging.getLogger(__name__)

TERMINAL_FOR_EXTRACTION = {"needs_review", "approved", "rejected", "exported"}


def run_extraction(
    data: bytes, content_type: str, threshold: float, use_llm: bool
) -> tuple[ExtractionResult, list[UsageLog], str | None]:
    """Run Azure (or the mock) and, if enabled, the LLM fallback. No database writes."""
    settings = get_settings()
    usage: list[UsageLog] = []
    started = time.monotonic()
    if settings.extraction_mode == "mock":
        result = mock_extractor.extract(data)
    else:
        raw = azure_di.analyze(data, content_type, settings)
        result = azure_di.parse_result(raw)
    result.latency_ms = int((time.monotonic() - started) * 1000)
    usage.append(
        UsageLog(
            provider="azure" if settings.extraction_mode == "azure" else "mock",
            operation="prebuilt-invoice",
            pages=result.pages_billed,
            cost_usd=settings.azure_price_per_page * result.pages_billed,
            latency_ms=result.latency_ms,
        )
    )

    llm_model = None
    weak = [
        name
        for name in sorted(REQUIRED_FIELDS)
        if result.fields[name].value is None or (result.fields[name].confidence or 0.0) < threshold
    ]
    if use_llm and weak and settings.gemini_api_key and settings.extraction_mode == "azure":
        try:
            answer = llm.extract_fields(data, content_type, weak, settings)
        except ExtractionError as exc:
            # The fallback only improves weak fields; Azure's result is still valid, so a
            # Gemini outage or a bad LLM_MODEL must not fail the document. The weak fields
            # stay flagged for review.
            log.warning(
                "llm fallback failed",
                extra={"error": type(exc).__name__, "weak_fields": len(weak)},
            )
            return result, usage, None
        llm_model = answer.model
        usage.append(
            UsageLog(
                provider="gemini",
                operation="fallback",
                input_tokens=answer.input_tokens,
                output_tokens=answer.output_tokens,
                cost_usd=(
                    settings.llm_price_per_mtok_in * answer.input_tokens
                    + settings.llm_price_per_mtok_out * answer.output_tokens
                )
                / Decimal(1_000_000),
                latency_ms=answer.latency_ms,
            )
        )
        for name, guess in answer.values.items():
            if guess.value is None:
                continue
            confidence = llm.grounded_confidence(name, guess, result.content)
            current = result.fields[name]
            if current.value is None or confidence > (current.confidence or 0.0):
                result.fields[name] = ExtractedValue(guess.value, confidence, "llm", current.bbox)
    return result, usage, llm_model


def process_document(session: Session, document_id: uuid.UUID) -> None:
    doc = session.get(Document, document_id)
    if doc is None or doc.status in TERMINAL_FOR_EXTRACTION:
        return  # deleted, or a previous run already finished
    doc.status = "processing"
    doc.error = None
    session.commit()

    settings_now = runtime_settings.load(session)
    started = time.monotonic()
    data = get_storage(doc.storage_backend).get(doc.storage_path)
    result, usage, llm_model = run_extraction(
        data, doc.content_type, settings_now.confidence_threshold, settings_now.llm_fallback
    )

    # Replace anything a previous, interrupted run wrote.
    doc.fields.clear()
    doc.line_items.clear()
    session.flush()
    for name in FIELD_NAMES:
        extracted = result.fields.get(name) or ExtractedValue(None, None, "azure")
        doc.fields.append(
            DocumentField(
                name=name,
                value=normalize_field(name, extracted.value),
                confidence=extracted.confidence,
                source=extracted.source,
                bbox=extracted.bbox,
            )
        )
    for position, item in enumerate(result.line_items):
        doc.line_items.append(
            LineItem(
                position=position,
                description=normalize_field("vendor_name", item.description),
                quantity=normalize_quantity(item.quantity),
                unit_price=normalize_field("subtotal", item.unit_price),
                amount=normalize_field("subtotal", item.amount),
                description_confidence=item.confidence.get("description"),
                quantity_confidence=item.confidence.get("quantity"),
                unit_price_confidence=item.confidence.get("unit_price"),
                amount_confidence=item.confidence.get("amount"),
                source="azure",
            )
        )
    for entry in usage:
        entry.document_id = doc.id
        session.add(entry)

    doc.page_count = result.page_count if result.pages_billed else doc.page_count
    doc.llm_model = llm_model
    doc.cost_usd = sum((u.cost_usd for u in usage), Decimal("0"))
    doc.processing_ms = int((time.monotonic() - started) * 1000)
    session.flush()

    apply_validation(session, doc, settings_now.confidence_threshold, settings_now.rule_set)
    if doc.auto_cleared and settings_now.auto_approve:
        doc.status = "approved"
    else:
        doc.status = "needs_review"
    session.commit()
    log.info(
        "document processed",
        extra={"document_id": str(doc.id), "status": doc.status, "ms": doc.processing_ms},
    )


def field_values(doc: Document) -> dict[str, str | None]:
    return {f.name: f.value for f in doc.fields}


def find_duplicate(session: Session, doc: Document) -> DuplicateMatch | None:
    """Same vendor + invoice number + total on an earlier, non-rejected document."""
    values = field_values(doc)
    key = tuple(
        comparable(n, values.get(n)) for n in ("vendor_name", "invoice_number", "total_amount")
    )
    if None in key:
        return None
    candidates = session.scalars(
        select(Document)
        .join(DocumentField, DocumentField.document_id == Document.id)
        .where(
            DocumentField.name == "invoice_number",
            func.lower(DocumentField.value) == str(key[1]),
            Document.id != doc.id,
            Document.created_at < doc.created_at,
            Document.status.not_in(["rejected", "failed"]),
        )
        .order_by(Document.created_at)
    ).unique()
    for other in candidates:
        other_values = field_values(other)
        other_key = tuple(
            comparable(n, other_values.get(n))
            for n in ("vendor_name", "invoice_number", "total_amount")
        )
        if other_key == key:
            return DuplicateMatch(
                invoice_number=other_values.get("invoice_number") or "",
                filename=other.filename,
                created_at=f"{other.created_at.day} {other.created_at:%b %Y}",
            )
    return None


def apply_validation(
    session: Session, doc: Document, threshold: float, rules: Rules
) -> list[Issue]:
    """Re-run the rules, store the issues and work out which fields need a human."""
    values = field_values(doc)
    issues = validate(
        values,
        [item.amount for item in doc.line_items],
        rules,
        find_duplicate(session, doc) if rules.duplicate else None,
    )
    doc.issues.clear()
    session.flush()
    for issue in issues:
        doc.issues.append(
            ValidationIssue(
                rule=issue.rule, field=issue.field, message=issue.message, severity=issue.severity
            )
        )
    flagged = flagged_fields(doc, threshold, issues)
    doc.flagged_fields = len(flagged)
    doc.auto_cleared = not flagged and not any(i.severity == "error" for i in issues)
    return issues


def recheck_all(session: Session) -> int:
    """Re-run the checks on every document that has been read, with the current rules.

    Stored check messages are written when a document is checked, so this refreshes them after
    the rules or their wording change (`python -m app.cli recheck`). Statuses are not touched.
    """
    settings_now = runtime_settings.load(session)
    docs = session.scalars(
        select(Document).where(Document.status.not_in(("uploaded", "processing", "failed")))
    ).unique()
    count = 0
    for doc in docs:
        apply_validation(session, doc, settings_now.confidence_threshold, settings_now.rule_set)
        count += 1
    session.commit()
    return count


def is_clean(doc: Document, threshold: float) -> bool:
    """No field needs a human and no rule raised an error: safe to approve without review."""
    return not flagged_fields(doc, threshold) and not any(i.severity == "error" for i in doc.issues)


def refresh_flag_counts(session: Session, threshold: float) -> int:
    """Recount flagged fields of documents still in review after the threshold changed, so the
    list agrees with the review screen (which always uses the current threshold)."""
    docs = session.scalars(select(Document).where(Document.status == "needs_review")).unique()
    count = 0
    for doc in docs:
        doc.flagged_fields = len(flagged_fields(doc, threshold))
        count += 1
    session.commit()
    return count


def flagged_fields(doc: Document, threshold: float, issues: list[Issue] | None = None) -> set[str]:
    error_fields = {
        i.field
        for i in (issues if issues is not None else doc.issues)
        if i.severity == "error" and i.field
    }
    flagged: set[str] = set()
    for f in doc.fields:
        low_confidence = (
            f.value is not None
            and f.source != "manual"
            and (f.confidence is None or f.confidence < threshold)
        )
        missing_required = f.value is None and f.name in REQUIRED_FIELDS
        if low_confidence or missing_required or f.name in error_fields:
            flagged.add(f.name)
    return flagged
