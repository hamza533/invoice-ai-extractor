"""Webhook (against a real local echo server) and Google Sheets (fake API) exports, idempotency."""

import json
import threading
import uuid
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any
from urllib.parse import unquote

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update

from app import exports
from app.db import get_sessionmaker
from app.jobs import now
from app.models import Document, Job
from tests.conftest import run_jobs, upload

SAMPLE = "northwind-office-supplies.pdf"


class Echo:
    def __init__(self) -> None:
        self.requests: list[dict[str, Any]] = []
        self.fail_next = 0


@pytest.fixture
def echo() -> Iterator[tuple[str, Echo]]:
    state = Echo()

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            body = self.rfile.read(int(self.headers["Content-Length"]))
            if state.fail_next:
                state.fail_next -= 1
                self.send_response(503)
                self.end_headers()
                return
            state.requests.append(
                {"headers": dict(self.headers), "body": json.loads(body), "raw": body}
            )
            self.send_response(200)
            self.end_headers()

        def log_message(self, *args: object) -> None:
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_port}/hook", state
    server.shutdown()


def approved_doc(client: TestClient, headers: dict[str, str]) -> str:
    doc_id = str(upload(client, headers, SAMPLE)[0]["id"])
    run_jobs()
    client.post(f"/documents/{doc_id}/approve", headers=headers)
    return doc_id


def test_webhook_delivers_signed_json_once(
    client: TestClient, reviewer: dict[str, str], echo: tuple[str, Echo], set_env: Any
) -> None:
    url, state = echo
    set_env("WEBHOOK_URL", url)
    set_env("WEBHOOK_SECRET", "s3cret")
    doc_id = approved_doc(client, reviewer)

    queued = client.post(
        "/exports", json={"document_ids": [doc_id], "destination": "webhook"}, headers=reviewer
    )
    assert queued.status_code == 202 and queued.json()["exports"][0]["status"] == "queued"
    run_jobs()

    assert len(state.requests) == 1
    sent = state.requests[0]
    assert sent["body"]["event"] == "invoice.approved"
    assert sent["body"]["data"]["fields"]["invoice_number"] == "INV-2024-1042"
    assert sent["headers"]["Idempotency-Key"] == queued.json()["exports"][0]["id"]
    assert sent["headers"]["X-Signature-SHA256"] == exports.sign(sent["raw"], "s3cret")
    assert client.get(f"/documents/{doc_id}").json()["status"] == "exported"

    # Re-sending the same document is a no-op: no second POST.
    again = client.post(
        "/exports", json={"document_ids": [doc_id], "destination": "webhook"}, headers=reviewer
    )
    assert again.json()["exports"][0]["status"] == "sent"
    run_jobs()
    assert len(state.requests) == 1


def test_webhook_retries_after_failure(
    client: TestClient,
    reviewer: dict[str, str],
    echo: tuple[str, Echo],
    set_env: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    url, state = echo
    set_env("WEBHOOK_URL", url)
    state.fail_next = 1
    doc_id = approved_doc(client, reviewer)
    client.post(
        "/exports", json={"document_ids": [doc_id], "destination": "webhook"}, headers=reviewer
    )
    run_jobs()  # first attempt gets 503 → retry scheduled with backoff
    assert state.requests == []
    with get_sessionmaker()() as session:
        session.execute(update(Job).values(run_after=now()))
        session.commit()
    run_jobs()
    assert len(state.requests) == 1
    history = client.get("/exports").json()
    assert history["items"][0]["status"] == "sent" and history["items"][0]["attempts"] == 2


def test_only_approved_documents_export(client: TestClient, reviewer: dict[str, str]) -> None:
    doc_id = upload(client, reviewer, SAMPLE)[0]["id"]
    run_jobs()
    response = client.post(
        "/exports", json={"document_ids": [doc_id], "destination": "webhook"}, headers=reviewer
    )
    assert response.status_code == 409


class FakeSheet:
    """Minimal in-memory Google Sheets API: metadata, values.get, values.append, batchUpdate."""

    def __init__(self) -> None:
        self.tabs: dict[str, list[list[str]]] = {"Sheet1": []}

    def handler(self, request: httpx.Request) -> httpx.Response:
        path = unquote(request.url.path)
        if path.endswith(":batchUpdate"):
            for req in json.loads(request.content)["requests"]:
                self.tabs[req["addSheet"]["properties"]["title"]] = []
            return httpx.Response(200, json={})
        if ":append" in path:
            tab = path.split("/values/")[1].split("!")[0]
            self.tabs[tab].extend(json.loads(request.content)["values"])
            return httpx.Response(200, json={})
        if "/values/" in path:
            tab = path.split("/values/")[1].split("!")[0]
            return httpx.Response(200, json={"values": [[r[0]] for r in self.tabs[tab]]})
        return httpx.Response(
            200, json={"sheets": [{"properties": {"title": t}} for t in self.tabs]}
        )


def test_sheets_appends_header_rows_and_never_duplicates(
    client: TestClient, reviewer: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    sheet = FakeSheet()
    http = httpx.Client(transport=httpx.MockTransport(sheet.handler))
    monkeypatch.setattr(
        exports.SheetsClient, "from_settings", classmethod(lambda cls, _id: cls("sheet", "t", http))
    )
    doc_id = approved_doc(client, reviewer)
    client.post(
        "/exports", json={"document_ids": [doc_id], "destination": "sheets"}, headers=reviewer
    )
    run_jobs()

    invoices, items = sheet.tabs["Invoices"], sheet.tabs["LineItems"]
    assert invoices[0] == exports.INVOICE_HEADER and invoices[1][0] == doc_id
    assert items[0] == exports.LINE_ITEM_HEADER and len(items) == 3  # header + 2 line items

    # A retry after a crash (same document written again) must not add rows.
    with get_sessionmaker()() as session:
        doc = session.get(Document, uuid.UUID(doc_id))
        assert doc is not None
        detail = exports.SheetsClient("sheet", "t", http).append_document(doc)
    assert "skipped" in detail
    assert len(sheet.tabs["Invoices"]) == 2 and len(sheet.tabs["LineItems"]) == 3
