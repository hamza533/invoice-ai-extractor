import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import exports, runtime_settings
from app.api.serializers import export_out
from app.auth import current_user, require_admin
from app.db import get_db
from app.models import Document, Export, User
from app.schemas import ExportIn, ExportList, ExportOut, ExportsQueued, ExportStats, TestWebhookOut

router = APIRouter(prefix="/exports", tags=["exports"])


@router.post("", response_model=ExportsQueued, status_code=status.HTTP_202_ACCEPTED)
def queue(
    body: ExportIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> ExportsQueued:
    docs = db.scalars(select(Document).where(Document.id.in_(body.document_ids))).unique().all()
    if len(docs) != len(set(body.document_ids)):
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            "Some of those invoices no longer exist. Refresh the page and try again.",
        )
    try:
        queued = [exports.queue_export(db, doc, body.destination, user.email) for doc in docs]
    except exports.ExportError as exc:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    db.commit()
    return ExportsQueued(exports=[export_out(e) for e in queued])


@router.get("/csv")
def download_csv(
    ids: str | None = Query(default=None, max_length=20000),
    kind: str = Query(default="invoices", pattern="^(invoices|line_items)$"),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> Response:
    query = select(Document).where(Document.status.in_(exports.EXPORTABLE))
    if ids:
        try:
            wanted = [uuid.UUID(i) for i in ids.split(",") if i.strip()]
        except ValueError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Bad document id.") from exc
        query = query.where(Document.id.in_(wanted))
    docs = list(db.scalars(query.order_by(Document.created_at)).unique())
    body = exports.to_csv(docs, kind)
    exports.record_csv_export(db, docs, user.email)
    return Response(
        body,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{kind}.csv"'},
    )


@router.get("", response_model=ExportList)
def list_exports(
    destination: str | None = Query(default=None, pattern="^(sheets|webhook|csv)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> ExportList:
    query = select(Export)
    if destination:
        query = query.where(Export.destination == destination)
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.scalars(
        query.order_by(Export.updated_at.desc()).offset((page - 1) * page_size).limit(page_size)
    ).unique()
    by_status = dict(
        db.execute(select(Export.status, func.count()).group_by(Export.status)).tuples().all()
    )
    sent, failed = by_status.get("sent", 0), by_status.get("failed", 0)
    finished = sent + failed
    return ExportList(
        items=[export_out(e) for e in rows],
        total=total,
        page=page,
        page_size=page_size,
        stats=ExportStats(
            total=sum(by_status.values()),
            sent=sent,
            failed=failed,
            success_rate=round(100 * sent / finished, 1) if finished else 100.0,
        ),
    )


@router.post("/{export_id}/retry", response_model=ExportOut)
def retry(
    export_id: uuid.UUID, _: User = Depends(current_user), db: Session = Depends(get_db)
) -> ExportOut:
    export = db.get(Export, export_id)
    if export is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "We couldn't find that export.")
    try:
        exports.retry_export(db, export)
    except exports.ExportError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    db.commit()
    return export_out(export)


@router.post("/test-webhook", response_model=TestWebhookOut)
def test_webhook(_: User = Depends(require_admin), db: Session = Depends(get_db)) -> TestWebhookOut:
    url = runtime_settings.load(db).webhook_url
    try:
        result = exports.send_webhook(
            url, f"test-{uuid.uuid4()}", {"test": True}, event="invoice.test"
        )
    except Exception as exc:
        return TestWebhookOut(ok=False, status_code=None, detail=str(exc))
    return TestWebhookOut(ok=True, status_code=int(result.split()[-1]), detail=result)
