# API contract

The FastAPI service is the source of truth; the generated OpenAPI docs are at `/docs` on the API.
This file is the human-readable contract the UI is built against. Keep both in sync.

## Conventions
- JSON everywhere except uploads (multipart), CSV downloads and file/page previews.
- IDs are UUID strings. Timestamps are ISO 8601 UTC strings. Money and quantities are **strings** holding a normalised decimal (`"1250.00"`), never floats.
- Errors: `{"detail": "human readable message"}` with the usual status codes (400, 401, 403, 404, 409, 413, 415, 422, 429).
- **The UI calls the API through its own origin**: Next.js rewrites `/api/:path*` to `${API_URL}/:path*`, so cookies are first-party. Every path below is relative to the API root (the UI prefixes `/api`).

## Auth (session cookie + CSRF)
- `POST /auth/login` `{email, password}` → `200 {user, csrf_token}`. Sets two cookies:
  - `session` (httpOnly, Secure in production, SameSite=Lax), 12-hour lifetime.
  - `csrf_token` (readable by JS).
  - `401` bad credentials, `429` too many failed attempts (5 per 15 min per IP + email).
- `POST /auth/logout` → `204`.
- `GET /auth/me` → `200 {user, csrf_token}` or `401`.
- `GET /auth/config` (public) → `{demo_mode: bool, demo_credentials: {email, password} | null}`.
- **CSRF:** every `POST/PUT/PATCH/DELETE` except `/auth/login` must send header `X-CSRF-Token: <csrf_token cookie value>`; otherwise `403`.
- `user` = `{id, email, role: "admin" | "reviewer"}`.
- Roles: reviewers upload, correct, approve, reject and export. Only admins change settings, manage users, delete documents and send test webhooks (`403` otherwise).

## Health
- `GET /health` → `{status: "ok"}` (liveness, no DB). The UI polls this on load to detect a sleeping demo server.
- `GET /ready` → `{status: "ok", checks: {database: "ok", storage: "ok"}}` or `503`.

## Documents
`DocumentStatus` = `uploaded | processing | needs_review | approved | rejected | exported | failed`.

### DocumentSummary
```json
{
  "id": "uuid", "filename": "acme.pdf", "content_type": "application/pdf",
  "size_bytes": 123456, "page_count": 1, "status": "needs_review",
  "vendor_name": "Acme Ltd", "vendor_tax_id": "GB123", "invoice_number": "INV-1",
  "invoice_date": "2024-09-22", "total_amount": "1240.00", "currency": "USD",
  "flagged_fields": 2,
  "issues": [{"rule": "totals", "severity": "error", "message": "..."}],
  "processing_ms": 2310, "cost_usd": "0.0100", "error": null,
  "created_at": "2024-09-22T10:00:00Z", "updated_at": "..."
}
```

### DocumentDetail = DocumentSummary +
```json
{
  "fields": [{
    "name": "subtotal", "label": "Subtotal", "kind": "amount",
    "value": "1250.00", "confidence": 0.74, "source": "llm",
    "required": true, "flagged": true,
    "bbox": {"page": 1, "x": 0.61, "y": 0.72, "w": 0.2, "h": 0.03}
  }],
  "line_items": [{
    "id": "uuid", "position": 0, "description": "Freight", "quantity": "1",
    "unit_price": "840.00", "amount": "840.00", "source": "azure",
    "confidence": {"description": 0.96, "quantity": 0.9, "unit_price": 0.93, "amount": 0.95}
  }],
  "issues": [{"id": "uuid", "rule": "line_items_sum", "field": "subtotal",
              "message": "Line items total 1240.00 ≠ subtotal 1250.00 (difference -10.00)", "severity": "error"}],
  "corrections": [{"id": "uuid", "field": "subtotal", "old_value": "1200.00", "new_value": "1250.00",
                   "user_email": "reviewer@example.com", "created_at": "..."}],
  "exports": [ExportRecord],
  "threshold": 0.8,
  "models": {"ocr": "Azure Document Intelligence prebuilt-invoice", "llm": "gemini-3.6-flash"},
  "reject_reason": null
}
```
- `fields` always lists all 14 header fields in this order: vendor_name, vendor_address, vendor_tax_id, customer_name, invoice_number, invoice_date, due_date, purchase_order, currency, subtotal, tax_amount, total_amount, amount_due, payment_terms.
- `kind` is `text | date | amount | currency`. Dates are `YYYY-MM-DD`. `source` is `azure | llm | manual`. `confidence` is `null` for manual values and missing fields.
- `flagged` = the field is required and missing, below the threshold, or named by an `error` issue. The UI highlights flagged fields (amber for low confidence, red for rule failures).
- `bbox` is normalised to the page (0–1, origin top-left) or `null`.
- Line-item fields: `rule` names are `required_missing | line_items_sum | totals | date_parse | due_date | duplicate | currency`.

### Endpoints
| Method & path | Body / query | Response |
|---|---|---|
| `POST /documents` | multipart, repeated field `files` (PDF/JPG/PNG, ≤20 files, ≤10 MB each, checked by magic bytes) | `201 {documents: [DocumentSummary]}` |
| `POST /documents/samples` | – | `201 {documents: [DocumentSummary]}` (uploads the files in `sample_data/`) |
| `GET /documents` | `status`, `q` (vendor or invoice number), `page` (1-based), `page_size` (≤100, default 20) | `{items: [DocumentSummary], total, page, page_size, counts: {all, uploaded, processing, needs_review, approved, rejected, exported, failed}}` |
| `GET /documents/stats` | – | `{total, today, needs_review, approved, exported, failed, auto_cleared_pct, avg_processing_ms, avg_cost_usd}` |
| `GET /documents/{id}` | – | `DocumentDetail` |
| `GET /documents/{id}/file` | – | original file bytes |
| `GET /documents/{id}/pages/{n}` | `n` 1-based | `image/png` render of that page |
| `PATCH /documents/{id}` | `{fields?: {name: value or null}, line_items?: [{description, quantity, unit_price, amount}]}` (line_items replaces the whole list) | `DocumentDetail`. Each changed value records a Correction; validation re-runs. `409` if rejected or exported. |
| `POST /documents/{id}/approve` | – | `DocumentDetail` (status `approved`) |
| `POST /documents/{id}/reject` | `{reason?: string}` | `DocumentDetail` (status `rejected`) |
| `POST /documents/{id}/reprocess` | – | `DocumentDetail` (status `uploaded`, extraction re-queued) |
| `POST /documents/bulk-approve` | `{ids: [uuid]}` | `{updated: n, skipped: m}`. Approves only clean documents (no flagged fields, no `error` issues); the rest stay in review and count as `skipped`. |
| `DELETE /documents/{id}` | – | `204` (admin only; `403` in demo mode) |

## Exports
`ExportRecord` = `{id, document_id, document_filename, invoice_number, destination: "sheets" | "webhook" | "csv", status: "queued" | "sent" | "failed" | "skipped", attempts, detail, created_by, created_at, updated_at}`

| Method & path | Body / query | Response |
|---|---|---|
| `POST /exports` | `{document_ids: [uuid], destination: "sheets" | "webhook"}` (approved or exported documents only) | `202 {exports: [ExportRecord]}`. Idempotent: a document already sent to a destination is not sent again. |
| `GET /exports/csv` | `ids` (comma-separated; default: all approved + exported), `kind=invoices|line_items` | `text/csv` attachment |
| `GET /exports` | `destination`, `page`, `page_size` | `{items: [ExportRecord], total, page, page_size, stats: {total, sent, failed, success_rate}}` |
| `POST /exports/{id}/retry` | – | `ExportRecord` |
| `POST /exports/test-webhook` | – (admin) | `{ok, status_code, detail}` |

## Settings (admin can write; everyone signed in can read)
- `GET /settings` →
```json
{
  "confidence_threshold": 0.8, "auto_approve": false, "llm_fallback": true,
  "rules": {"line_items_sum": true, "totals": true, "dates": true, "duplicate": true, "currency": true},
  "google_sheet_id": "…", "webhook_url": "https://…",
  "integrations": {"azure": true, "llm": true, "sheets": false, "webhook": true},
  "demo_mode": false, "storage_backend": "local", "worker_mode": "embedded",
  "retention_days": 2555, "llm_model": "gemini-3.6-flash"
}
```
- `PUT /settings` (admin; `403` for reviewers and in demo mode) — partial update of `confidence_threshold` (0.5–0.99), `auto_approve`, `llm_fallback`, `rules`, `google_sheet_id`, `webhook_url`. Returns the full settings. Changing `confidence_threshold` recounts `flagged_fields` for documents in review.

## Users (admin)
- `GET /users` → `[{id, email, role, is_active, created_at}]`
- `POST /users` `{email, password (≥12 chars), role}` → `201` user (`403` in demo mode).

## Usage
- `GET /usage/summary` → `{today_cost_usd, daily_cap_usd, docs_today, demo_mode, retention_hours}`
