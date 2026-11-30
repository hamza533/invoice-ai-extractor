"""Exports of approved documents: CSV (synchronous download), Google Sheets and webhook (queued).

Idempotency:
- One `exports` row per (document, destination). Queuing a document that was already sent returns
  the existing row and sends nothing.
- Sheets: before appending, the worker reads column A (document id) of each tab and skips rows that
  are already there, so a retry after a crash never duplicates rows.
- Webhook: every delivery carries `Idempotency-Key: <export id>`; receivers dedupe on it.
"""

import csv
import hashlib
import hmac
import io
import json
import time
import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import jobs, runtime_settings
from app.config import get_settings
from app.fields import FIELD_NAMES
from app.models import Document, Export

INVOICE_HEADER = ["document_id", *FIELD_NAMES, "filename", "approved_at"]
LINE_ITEM_HEADER = [
    "document_id",
    "invoice_number",
    "vendor_name",
    "position",
    "description",
    "quantity",
    "unit_price",
    "amount",
]
EXPORTABLE = {"approved", "exported"}


class ExportError(Exception):
    pass


def invoice_row(doc: Document) -> list[str]:
    values = {f.name: f.value or "" for f in doc.fields}
    return [
        str(doc.id),
        *(values.get(n, "") for n in FIELD_NAMES),
        doc.filename,
        doc.updated_at.astimezone(UTC).isoformat(timespec="seconds"),
    ]


def line_item_rows(doc: Document) -> list[list[str]]:
    values = {f.name: f.value or "" for f in doc.fields}
    return [
        [
            str(doc.id),
            values.get("invoice_number", ""),
            values.get("vendor_name", ""),
            str(item.position + 1),
            item.description or "",
            item.quantity or "",
            item.unit_price or "",
            item.amount or "",
        ]
        for item in doc.line_items
    ]


def document_payload(doc: Document) -> dict[str, Any]:
    return {
        "document_id": str(doc.id),
        "filename": doc.filename,
        "status": doc.status,
        "fields": {f.name: f.value for f in doc.fields},
        "line_items": [
            {
                "position": i.position + 1,
                "description": i.description,
                "quantity": i.quantity,
                "unit_price": i.unit_price,
                "amount": i.amount,
            }
            for i in doc.line_items
        ],
    }


def to_csv(docs: list[Document], kind: str) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    if kind == "line_items":
        writer.writerow(LINE_ITEM_HEADER)
        for doc in docs:
            writer.writerows(line_item_rows(doc))
    else:
        writer.writerow(INVOICE_HEADER)
        for doc in docs:
            writer.writerow(invoice_row(doc))
    return buffer.getvalue()


def record_csv_export(session: Session, docs: list[Document], user_email: str) -> None:
    for doc in docs:
        export = _get_or_create(session, doc, "csv", user_email)
        export.status = "sent"
        export.attempts += 1
        export.detail = "CSV downloaded"
        doc.status = "exported"
    session.commit()


def _get_or_create(session: Session, doc: Document, destination: str, user_email: str) -> Export:
    export = session.scalar(
        select(Export).where(Export.document_id == doc.id, Export.destination == destination)
    )
    if export is None:
        export = Export(document_id=doc.id, destination=destination, created_by=user_email)
        session.add(export)
        session.flush()
    return export


def queue_export(session: Session, doc: Document, destination: str, user_email: str) -> Export:
    if doc.status not in EXPORTABLE:
        raise ExportError(f"{doc.filename} needs to be approved before it can be exported.")
    export = _get_or_create(session, doc, destination, user_email)
    if export.status in ("sent", "skipped"):
        return export  # already delivered: idempotent no-op
    export.status = "queued"
    jobs.enqueue(
        session,
        "export",
        {"export_id": str(export.id)},
        idempotency_key=f"export:{export.id}:{export.attempts}",
    )
    return export


def retry_export(session: Session, export: Export) -> Export:
    if export.status != "failed":
        raise ExportError("Only exports that didn't go through can be tried again.")
    export.status = "queued"
    jobs.enqueue(
        session,
        "export",
        {"export_id": str(export.id)},
        idempotency_key=f"export:{export.id}:retry:{uuid.uuid4().hex}",
    )
    return export


def deliver(session: Session, export_id: uuid.UUID) -> None:
    """Job handler. Raises on failure so the job queue retries with backoff."""
    export = session.get(Export, export_id)
    if export is None or export.status in ("sent", "skipped"):
        return
    doc = export.document
    export.attempts += 1
    session.commit()
    settings_now = runtime_settings.load(session)
    if export.destination == "webhook":
        detail = send_webhook(settings_now.webhook_url, export.id, document_payload(doc))
    elif export.destination == "sheets":
        detail = SheetsClient.from_settings(settings_now.google_sheet_id).append_document(doc)
    else:
        raise ExportError(f"unknown destination {export.destination}")
    export.status = "sent"
    export.detail = detail
    doc.status = "exported"
    session.commit()


# --- Webhook -------------------------------------------------------------------------------


def sign(body: bytes, secret: str) -> str:
    return hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


def send_webhook(
    url: str,
    idempotency_key: uuid.UUID | str,
    payload: dict[str, Any],
    event: str = "invoice.approved",
    client: httpx.Client | None = None,
) -> str:
    if not url:
        raise ExportError("No app is connected yet. An administrator can add one in Settings.")
    body = json.dumps(
        {
            "event": event,
            "idempotency_key": str(idempotency_key),
            "sent_at": datetime.now(UTC).isoformat(timespec="seconds"),
            "data": payload,
        }
    ).encode()
    headers = {
        "Content-Type": "application/json",
        "Idempotency-Key": str(idempotency_key),
        "User-Agent": "invoice-ai-extractor/0.1",
    }
    secret = get_settings().webhook_secret
    if secret:
        headers["X-Signature-SHA256"] = sign(body, secret)
    owns = client is None
    http = client or httpx.Client(timeout=httpx.Timeout(10.0, connect=5.0))
    try:
        response = http.post(url, content=body, headers=headers)
    finally:
        if owns:
            http.close()
    if response.status_code >= 300:
        raise ExportError(f"Webhook answered HTTP {response.status_code}")
    return f"HTTP {response.status_code}"


# --- Google Sheets -------------------------------------------------------------------------

SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets"
INVOICES_TAB = "Invoices"
LINE_ITEMS_TAB = "LineItems"


def _service_account_token(raw: str, client: httpx.Client) -> str:
    """OAuth token for a service account (JWT bearer grant), without the `requests` dependency
    that google-auth's own transport needs."""
    from pathlib import Path

    from google.auth import crypt, jwt

    text = raw if raw.lstrip().startswith("{") else Path(raw).read_text(encoding="utf-8")
    info = json.loads(text)
    signer = crypt.RSASigner.from_service_account_info(info)  # type: ignore[no-untyped-call]
    issued = int(time.time())
    assertion = jwt.encode(  # type: ignore[no-untyped-call]
        signer,
        {
            "iss": info["client_email"],
            "scope": "https://www.googleapis.com/auth/spreadsheets",
            "aud": info.get("token_uri", "https://oauth2.googleapis.com/token"),
            "iat": issued,
            "exp": issued + 3600,
        },
    )
    response = client.post(
        info.get("token_uri", "https://oauth2.googleapis.com/token"),
        data={
            "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
            "assertion": assertion.decode() if isinstance(assertion, bytes) else assertion,
        },
    )
    if response.status_code != 200:
        raise ExportError(f"Google token request failed: HTTP {response.status_code}")
    return str(response.json()["access_token"])


class SheetsClient:
    def __init__(self, sheet_id: str, token: str, client: httpx.Client) -> None:
        self.sheet_id = sheet_id
        self.http = client
        self.headers = {"Authorization": f"Bearer {token}"}

    @classmethod
    def from_settings(cls, sheet_id: str) -> "SheetsClient":
        raw = get_settings().google_service_account_json
        if not raw or not sheet_id:
            raise ExportError("Google Sheets is not configured (service account and sheet ID).")
        client = httpx.Client(timeout=httpx.Timeout(20.0, connect=5.0))
        return cls(sheet_id, _service_account_token(raw, client), client)

    def _check(self, response: httpx.Response) -> dict[str, Any]:
        if response.status_code >= 300:
            raise ExportError(f"Google Sheets answered HTTP {response.status_code}")
        body: dict[str, Any] = response.json() if response.content else {}
        return body

    def ensure_tabs(self) -> None:
        meta = self._check(
            self.http.get(
                f"{SHEETS_API}/{self.sheet_id}",
                params={"fields": "sheets.properties.title"},
                headers=self.headers,
            )
        )
        titles = {s["properties"]["title"] for s in meta.get("sheets", [])}
        missing = [t for t in (INVOICES_TAB, LINE_ITEMS_TAB) if t not in titles]
        if missing:
            self._check(
                self.http.post(
                    f"{SHEETS_API}/{self.sheet_id}:batchUpdate",
                    json={
                        "requests": [{"addSheet": {"properties": {"title": t}}} for t in missing]
                    },
                    headers=self.headers,
                )
            )

    def _column_a(self, tab: str) -> list[str]:
        body = self._check(
            self.http.get(f"{SHEETS_API}/{self.sheet_id}/values/{tab}!A:A", headers=self.headers)
        )
        return [row[0] if row else "" for row in body.get("values", [])]

    def _append(self, tab: str, rows: list[list[str]]) -> None:
        self._check(
            self.http.post(
                f"{SHEETS_API}/{self.sheet_id}/values/{tab}!A1:append",
                params={"valueInputOption": "RAW", "insertDataOption": "INSERT_ROWS"},
                json={"values": rows},
                headers=self.headers,
            )
        )

    def append_document(self, doc: Document) -> str:
        self.ensure_tabs()
        doc_id = str(doc.id)
        written = []
        for tab, header, rows in (
            (LINE_ITEMS_TAB, LINE_ITEM_HEADER, line_item_rows(doc)),
            (INVOICES_TAB, INVOICE_HEADER, [invoice_row(doc)]),
        ):
            existing = self._column_a(tab)
            if doc_id in existing:
                continue  # already written by an earlier attempt
            if not rows:
                continue
            self._append(tab, rows if existing else [header, *rows])
            written.append(f"{len(rows)} row(s) to {tab}")
        return "; ".join(written) or "already in sheet (skipped duplicate)"
