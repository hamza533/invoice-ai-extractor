# Architecture

```mermaid
flowchart LR
  U[Reviewer / API client] -->|upload PDF, JPG, PNG| UI[Next.js review UI]
  UI -->|/api/* proxy, session cookie + CSRF| API[FastAPI]
  API -->|magic-byte check| S[(File storage<br/>local · Postgres bytea · Azure Blob)]
  API --> DB[(PostgreSQL<br/>documents · fields · issues · corrections · jobs · exports · usage)]
  API -->|enqueue extract job| Q[[jobs table<br/>SKIP LOCKED]]
  W[Worker<br/>separate or embedded] -->|claim with lease| Q
  W -->|prebuilt-invoice| ADI[Azure Document Intelligence]
  W -->|weak required fields only| LLM[Gemini Flash<br/>app/llm.py]
  W --> V[Validation rules] --> DB
  API -->|approved → enqueue export| Q
  W --> GS[Google Sheets<br/>Invoices + LineItems tabs]
  W --> WH[Webhook<br/>signed, Idempotency-Key]
  API --> CSV[CSV download]
```

## Document lifecycle
`uploaded` → (worker claims the extract job) `processing` → `needs_review` (or `approved` when `AUTO_APPROVE=true` and nothing is flagged) → reviewer edits (each change is a Correction) → `approved` or `rejected` → export → `exported`. A job that keeps failing ends `dead` and the document `failed`; "Re-parse" queues a new job.

## Why a field is flagged
- it is required and missing, or
- it came from Azure/LLM with confidence below the threshold (default 0.80), or
- an error-level rule names it (totals, line-item sum, dates, currency, duplicate).

## Jobs
- `jobs` rows are claimed with `SELECT … FOR UPDATE SKIP LOCKED`; a claim sets a lease (`locked_at`). If the worker dies, the lease expires (`JOB_LEASE_SECONDS`, default 300) and another worker reclaims it. Extraction is idempotent per document: it replaces whatever a half-finished run wrote.
- Failures retry with exponential backoff and jitter (5 s, 10 s, 20 s … capped at 5 min); after `JOB_MAX_ATTEMPTS` (5) the job is `dead`.
- On SIGTERM the worker stops claiming, finishes the current job, and releases it if interrupted.

## Production profile
See `deploy/azure/README.md`: Container Apps (API + worker), PostgreSQL Flexible Server, Blob Storage, Key Vault, managed identity, Application Insights, all in Bicep.
