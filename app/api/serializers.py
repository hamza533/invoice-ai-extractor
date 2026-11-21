"""ORM → response model conversion, shared by the routers."""

from app.config import get_settings
from app.fields import FIELDS, REQUIRED_FIELDS
from app.models import Document, Export
from app.pipeline import flagged_fields
from app.schemas import (
    BBox,
    CorrectionOut,
    DocumentDetail,
    DocumentSummary,
    ExportOut,
    FieldOut,
    IssueBrief,
    IssueOut,
    LineItemConfidence,
    LineItemOut,
    Models,
)

SEVERITY_ORDER = {"error": 0, "warning": 1}


def _values(doc: Document) -> dict[str, str | None]:
    return {f.name: f.value for f in doc.fields}


def summary(doc: Document) -> DocumentSummary:
    values = _values(doc)
    issues = sorted(doc.issues, key=lambda i: SEVERITY_ORDER.get(i.severity, 9))
    return DocumentSummary(
        id=doc.id,
        filename=doc.filename,
        content_type=doc.content_type,
        size_bytes=doc.size_bytes,
        page_count=doc.page_count,
        status=doc.status,  # type: ignore[arg-type]
        vendor_name=values.get("vendor_name"),
        vendor_tax_id=values.get("vendor_tax_id"),
        invoice_number=values.get("invoice_number"),
        invoice_date=values.get("invoice_date"),
        total_amount=values.get("total_amount"),
        currency=values.get("currency"),
        flagged_fields=doc.flagged_fields,
        issues=[
            IssueBrief(rule=i.rule, severity=i.severity, message=i.message)  # type: ignore[arg-type]
            for i in issues
        ],
        processing_ms=doc.processing_ms,
        cost_usd=doc.cost_usd,
        error=doc.error,
        created_at=doc.created_at,
        updated_at=doc.updated_at,
    )


def export_out(export: Export) -> ExportOut:
    doc = export.document
    invoice_number = next((f.value for f in doc.fields if f.name == "invoice_number"), None)
    return ExportOut(
        id=export.id,
        document_id=export.document_id,
        document_filename=doc.filename,
        invoice_number=invoice_number,
        destination=export.destination,  # type: ignore[arg-type]
        status=export.status,  # type: ignore[arg-type]
        attempts=export.attempts,
        detail=export.detail,
        created_by=export.created_by,
        created_at=export.created_at,
        updated_at=export.updated_at,
    )


def detail(doc: Document, threshold: float, exports: list[Export]) -> DocumentDetail:
    by_name = {f.name: f for f in doc.fields}
    flagged = flagged_fields(doc, threshold)
    fields = []
    for definition in FIELDS:
        row = by_name.get(definition.name)
        fields.append(
            FieldOut(
                name=definition.name,
                label=definition.label,
                kind=definition.kind,
                value=row.value if row else None,
                confidence=row.confidence if row and row.value is not None else None,
                source=row.source if row and row.value is not None else None,  # type: ignore[arg-type]
                required=definition.name in REQUIRED_FIELDS,
                flagged=definition.name in flagged if doc.fields else False,
                bbox=BBox(**row.bbox) if row and row.bbox else None,
            )
        )
    base = summary(doc).model_dump(exclude={"issues"})
    if doc.fields:
        base["flagged_fields"] = len(flagged)  # current threshold, same as the per-field flags
    return DocumentDetail(
        **base,
        issues=[IssueOut.model_validate(i) for i in doc.issues],
        fields=fields,
        line_items=[
            LineItemOut(
                id=item.id,
                position=item.position,
                description=item.description,
                quantity=item.quantity,
                unit_price=item.unit_price,
                amount=item.amount,
                source=item.source,
                confidence=LineItemConfidence(
                    description=item.description_confidence,
                    quantity=item.quantity_confidence,
                    unit_price=item.unit_price_confidence,
                    amount=item.amount_confidence,
                ),
            )
            for item in doc.line_items
        ],
        corrections=[CorrectionOut.model_validate(c) for c in reversed(doc.corrections)],
        exports=[export_out(e) for e in exports],
        threshold=threshold,
        models=Models(
            ocr="Azure Document Intelligence prebuilt-invoice"
            if get_settings().extraction_mode == "azure"
            else "Mock extractor (offline test mode)",
            llm=doc.llm_model,
        ),
        reject_reason=doc.reject_reason,
    )
