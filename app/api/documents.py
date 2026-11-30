import hashlib
import json
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, UploadFile, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app import demo, jobs, runtime_settings
from app.api.serializers import detail, summary
from app.auth import client_ip, current_user, require_admin
from app.db import get_db
from app.fields import FIELD_NAMES
from app.files import MAX_FILE_BYTES, MAX_FILES_PER_BATCH, UploadRejected, inspect, render_page
from app.models import Correction, Document, DocumentField, Export, LineItem, User
from app.normalize import normalize_field, normalize_quantity
from app.pipeline import apply_validation, is_clean
from app.schemas import (
    BulkIds,
    BulkResult,
    DocumentDetail,
    DocumentList,
    DocumentPatch,
    DocumentStats,
    RejectIn,
    UploadOut,
)
from app.storage import get_storage

router = APIRouter(prefix="/documents", tags=["documents"])

SAMPLE_DIR = Path(__file__).resolve().parents[2] / "sample_data"
STATUSES = ("uploaded", "processing", "needs_review", "approved", "rejected", "exported", "failed")
EDITABLE_STATUSES = {"needs_review", "approved", "failed"}


def create_document(
    db: Session,
    data: bytes,
    filename: str,
    user: User | None,
    ip: str | None,
    is_sample: bool = False,
) -> Document:
    """Validate, store and queue one file. Shared by the upload endpoint and the seed script."""
    content_type, extension, pages = inspect(data)
    doc_id = uuid.uuid4()
    storage = get_storage()
    key = f"{doc_id}.{extension}"
    storage.put(key, data, content_type)
    doc = Document(
        id=doc_id,
        filename=Path(filename or f"upload.{extension}").name[:255],
        content_type=content_type,
        size_bytes=len(data),
        sha256=hashlib.sha256(data).hexdigest(),
        storage_backend=storage.name,
        storage_path=key,
        page_count=pages,
        status="uploaded",
        uploader_ip=ip,
        uploaded_by=user.id if user else None,
        is_sample=is_sample,
    )
    db.add(doc)
    db.flush()
    jobs.enqueue(db, "extract", {"document_id": str(doc.id)}, idempotency_key=f"extract:{doc.id}")
    return doc


_STATE = {
    "uploaded": "This invoice is still waiting to be read",
    "processing": "This invoice is still being read",
    "needs_review": "This invoice is waiting for review",
    "approved": "This invoice is already approved",
    "rejected": "This invoice was rejected",
    "exported": "This invoice has already been exported",
    "failed": "This invoice couldn't be read",
}


def _state(doc_status: str) -> str:
    """The start of a sentence describing a document's status in plain words."""
    return _STATE.get(doc_status, "This invoice can't be changed right now")


def _get(db: Session, document_id: uuid.UUID) -> Document:
    doc = db.get(Document, document_id)
    if doc is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, "We couldn't find that invoice. It may have been deleted."
        )
    return doc


def _detail(db: Session, doc: Document) -> DocumentDetail:
    threshold = runtime_settings.load(db).confidence_threshold
    exports = list(db.scalars(select(Export).where(Export.document_id == doc.id)))
    return detail(doc, threshold, exports)


@router.post("", response_model=UploadOut, status_code=status.HTTP_201_CREATED)
def upload(
    request: Request,
    files: list[UploadFile],
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> UploadOut:
    if not files:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Choose at least one file to upload.")
    if len(files) > MAX_FILES_PER_BATCH:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, f"Upload at most {MAX_FILES_PER_BATCH} files at a time."
        )
    ip = client_ip(request)
    demo.check_upload_allowed(db, ip, len(files))
    payloads: list[tuple[str, bytes]] = []
    for upload_file in files:
        data = upload_file.file.read(MAX_FILE_BYTES + 1)
        name = upload_file.filename or "upload"
        try:
            inspect(data)
        except UploadRejected as exc:
            code = (
                status.HTTP_413_REQUEST_ENTITY_TOO_LARGE
                if len(data) > MAX_FILE_BYTES
                else status.HTTP_415_UNSUPPORTED_MEDIA_TYPE
            )
            raise HTTPException(code, f"{name}: {exc}") from exc
        payloads.append((name, data))
    docs = [create_document(db, data, name, user, ip) for name, data in payloads]
    db.commit()
    return UploadOut(documents=[summary(d) for d in docs])


@router.post("/samples", response_model=UploadOut, status_code=status.HTTP_201_CREATED)
def upload_samples(
    request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> UploadOut:
    paths = sorted(p for p in SAMPLE_DIR.iterdir() if p.suffix.lower() in {".pdf", ".png", ".jpg"})
    if not paths:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, "The sample invoices aren't available right now."
        )
    ip = client_ip(request)
    demo.check_upload_allowed(db, ip, len(paths))
    docs = [create_document(db, p.read_bytes(), p.name, user, ip) for p in paths]
    db.commit()
    return UploadOut(documents=[summary(d) for d in docs])


@router.get("", response_model=DocumentList)
def list_documents(
    status_filter: str | None = Query(default=None, alias="status"),
    q: str | None = Query(default=None, max_length=100),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> DocumentList:
    query = select(Document)
    if status_filter:
        if status_filter not in STATUSES:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Unknown status.")
        query = query.where(Document.status == status_filter)
    if q:
        pattern = f"%{q.strip().lower()}%"
        matching = select(DocumentField.document_id).where(
            DocumentField.name.in_(["vendor_name", "invoice_number"]),
            func.lower(DocumentField.value).like(pattern),
        )
        query = query.where(
            or_(Document.id.in_(matching), func.lower(Document.filename).like(pattern))
        )
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    docs = db.scalars(
        query.order_by(Document.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
    ).unique()
    counts = dict(
        db.execute(select(Document.status, func.count()).group_by(Document.status)).tuples().all()
    )
    return DocumentList(
        items=[summary(d) for d in docs],
        total=total,
        page=page,
        page_size=page_size,
        counts={"all": sum(counts.values()), **{s: counts.get(s, 0) for s in STATUSES}},
    )


@router.get("/stats", response_model=DocumentStats)
def stats(_: User = Depends(current_user), db: Session = Depends(get_db)) -> DocumentStats:
    counts = dict(
        db.execute(select(Document.status, func.count()).group_by(Document.status)).tuples().all()
    )
    processed = select(Document).where(Document.processing_ms.is_not(None)).subquery()
    n_processed, n_cleared, avg_ms, avg_cost = db.execute(
        select(
            func.count(),
            func.count().filter(processed.c.auto_cleared.is_(True)),
            func.avg(processed.c.processing_ms),
            func.avg(processed.c.cost_usd),
        ).select_from(processed)
    ).one()
    today = db.scalar(
        select(func.count(Document.id)).where(Document.created_at >= demo.start_of_day())
    )
    return DocumentStats(
        total=sum(counts.values()),
        today=today or 0,
        needs_review=counts.get("needs_review", 0),
        approved=counts.get("approved", 0),
        exported=counts.get("exported", 0),
        failed=counts.get("failed", 0),
        auto_cleared_pct=round(100 * n_cleared / n_processed, 1) if n_processed else 0.0,
        avg_processing_ms=int(avg_ms) if avg_ms is not None else None,
        avg_cost_usd=f"{avg_cost or 0:.4f}",
    )


@router.post("/bulk-approve", response_model=BulkResult)
def bulk_approve(
    body: BulkIds, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> BulkResult:
    """Approve only clean documents (no flagged fields, no rule errors). Anything a person still
    has to look at is skipped and counted, so bulk approve never bypasses review."""
    threshold = runtime_settings.load(db).confidence_threshold
    docs = (
        db.scalars(
            select(Document).where(Document.id.in_(body.ids), Document.status == "needs_review")
        )
        .unique()
        .all()
    )
    approved = 0
    for doc in docs:
        if not is_clean(doc, threshold):
            continue
        doc.status = "approved"
        doc.reviewed_by = user.id
        approved += 1
    db.commit()
    return BulkResult(updated=approved, skipped=len(set(body.ids)) - approved)


@router.get("/{document_id}", response_model=DocumentDetail)
def get_document(
    document_id: uuid.UUID, _: User = Depends(current_user), db: Session = Depends(get_db)
) -> DocumentDetail:
    return _detail(db, _get(db, document_id))


@router.get("/{document_id}/file")
def get_file(
    document_id: uuid.UUID, _: User = Depends(current_user), db: Session = Depends(get_db)
) -> Response:
    doc = _get(db, document_id)
    data = get_storage(doc.storage_backend).get(doc.storage_path)
    safe_name = doc.filename.replace('"', "")
    return Response(
        data,
        media_type=doc.content_type,
        headers={
            "Content-Disposition": f'inline; filename="{safe_name}"',
            "Cache-Control": "private",
        },
    )


@router.get("/{document_id}/pages/{page}", responses={200: {"content": {"image/png": {}}}})
def get_page(
    document_id: uuid.UUID,
    page: int,
    _: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> Response:
    doc = _get(db, document_id)
    data = get_storage(doc.storage_backend).get(doc.storage_path)
    try:
        png = render_page(data, doc.content_type, page)
    except IndexError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That page doesn't exist.") from exc
    return Response(png, media_type="image/png", headers={"Cache-Control": "private, max-age=3600"})


def _item_text(item: LineItem) -> str:
    return " | ".join(
        x or "" for x in (item.description, item.quantity, item.unit_price, item.amount)
    )


@router.patch("/{document_id}", response_model=DocumentDetail)
def correct(
    document_id: uuid.UUID,
    body: DocumentPatch,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> DocumentDetail:
    doc = _get(db, document_id)
    if doc.status not in EDITABLE_STATUSES:
        raise HTTPException(
            status.HTTP_409_CONFLICT, f"{_state(doc.status)}, so it can't be edited."
        )
    if unknown := body.unknown_fields():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Unknown fields: {unknown}")

    by_name = {f.name: f for f in doc.fields}
    changed = False
    for name, raw in (body.fields or {}).items():
        row = by_name.get(name)
        if row is None:
            row = DocumentField(name=name, source="manual")
            doc.fields.append(row)
        new_value = normalize_field(name, raw)
        if new_value == row.value:
            continue
        db.add(
            Correction(
                document_id=doc.id,
                field=name,
                old_value=row.value,
                new_value=new_value,
                user_id=user.id,
                user_email=user.email,
            )
        )
        row.value, row.confidence, row.source = new_value, None, "manual"
        changed = True

    if body.line_items is not None:
        new_items = [
            LineItem(
                position=i,
                description=normalize_field("vendor_name", item.description),
                quantity=normalize_quantity(item.quantity),
                unit_price=normalize_field("subtotal", item.unit_price),
                amount=normalize_field("subtotal", item.amount),
                source="manual",
            )
            for i, item in enumerate(body.line_items)
        ]
        old_text = [_item_text(i) for i in doc.line_items]
        new_text = [_item_text(i) for i in new_items]
        if old_text != new_text:
            # Keep confidences of rows the reviewer left untouched.
            kept = {(_item_text(i)): i for i in doc.line_items}
            for item in new_items:
                if (original := kept.get(_item_text(item))) is not None:
                    item.source = original.source
                    item.description_confidence = original.description_confidence
                    item.quantity_confidence = original.quantity_confidence
                    item.unit_price_confidence = original.unit_price_confidence
                    item.amount_confidence = original.amount_confidence
            db.add(
                Correction(
                    document_id=doc.id,
                    field="line_items",
                    old_value=json.dumps(old_text),
                    new_value=json.dumps(new_text),
                    user_id=user.id,
                    user_email=user.email,
                )
            )
            doc.line_items.clear()
            db.flush()
            doc.line_items.extend(new_items)
            changed = True

    if changed:
        settings_now = runtime_settings.load(db)
        db.flush()
        apply_validation(db, doc, settings_now.confidence_threshold, settings_now.rule_set)
        if doc.status in ("approved", "failed"):
            doc.status = "needs_review"
        db.commit()
        db.refresh(doc)
    return _detail(db, doc)


@router.post("/{document_id}/approve", response_model=DocumentDetail)
def approve(
    document_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> DocumentDetail:
    doc = _get(db, document_id)
    if doc.status not in ("needs_review", "approved"):
        raise HTTPException(
            status.HTTP_409_CONFLICT, f"{_state(doc.status)}, so it can't be approved."
        )
    doc.status = "approved"
    doc.reviewed_by = user.id
    db.commit()
    return _detail(db, doc)


@router.post("/{document_id}/reject", response_model=DocumentDetail)
def reject(
    document_id: uuid.UUID,
    body: RejectIn,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> DocumentDetail:
    doc = _get(db, document_id)
    if doc.status == "exported":
        raise HTTPException(
            status.HTTP_409_CONFLICT, f"{_state(doc.status)}, so it can't be rejected."
        )
    doc.status = "rejected"
    doc.reject_reason = body.reason
    doc.reviewed_by = user.id
    db.commit()
    return _detail(db, doc)


@router.post("/{document_id}/reprocess", response_model=DocumentDetail)
def reprocess(
    document_id: uuid.UUID, _: User = Depends(current_user), db: Session = Depends(get_db)
) -> DocumentDetail:
    doc = _get(db, document_id)
    if doc.status in ("processing", "exported"):
        raise HTTPException(
            status.HTTP_409_CONFLICT, f"{_state(doc.status)}, so it can't be read again."
        )
    doc.status = "uploaded"
    doc.error = None
    jobs.enqueue(
        db,
        "extract",
        {"document_id": str(doc.id)},
        idempotency_key=f"extract:{doc.id}:{uuid.uuid4().hex}",
    )
    db.commit()
    return _detail(db, doc)


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(
    document_id: uuid.UUID, _: User = Depends(require_admin), db: Session = Depends(get_db)
) -> Response:
    demo.forbid_in_demo("Deleting documents")
    doc = _get(db, document_id)
    get_storage(doc.storage_backend).delete(doc.storage_path)
    db.delete(doc)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


__all__ = ["FIELD_NAMES", "create_document", "router"]
