# SPEC – Invoice & Document AI Extractor
**Repo:** `invoice-ai-extractor` · **Priority:** 1 · **Follows:** `docs/CONVENTIONS.md`

## 1. Goal
Upload invoices and receipts (scanned or digital). The system extracts structured fields with a confidence score for each field, and checks them against business rules. A person reviews and corrects the low-confidence fields, then the approved data goes to Google Sheets, CSV or a webhook.

**One-line value statement:** "Turns invoices into checked, structured data. A person only reviews the fields the AI is unsure about."

## 2. Who it's for and the problem
Small and medium businesses, bookkeepers and agencies who type invoice data into spreadsheets or accounting tools by hand. The work is slow and error-prone, and duplicate invoices get paid.

## 3. Scope
### In scope (MVP)
1. **Upload:** batch upload of PDF, JPG and PNG through the UI or the API, up to 20 files per batch and 10 MB per file.
2. **Extraction:** the fields in section 6, plus line items, each with a confidence score from 0 to 1.
3. **LLM fallback:** only for required fields that Azure leaves missing or scores below the threshold. Values filled this way are marked `source = "llm"`.
4. **Validation rules:**
   - Line items sum to the subtotal, and subtotal + tax = total (tolerance ±0.01).
   - Dates parse, and the due date is on or after the invoice date.
   - A duplicate is flagged when vendor + invoice number + total already exists.
   - Currency is a valid ISO 4217 code.
5. **Review UI:** a list of documents with status. The detail view shows the document preview next to the editable fields. Low-confidence or invalid fields are highlighted. The reviewer can approve or reject.
6. **Export of approved documents:** Google Sheets (append one row per invoice and one per line item on a second tab), CSV download, and a webhook (POST JSON to a configured URL, with retry).
7. **Audit trail:** every manual correction is stored with the old value, new value, user and timestamp.
8. **Evaluation script:** field-level accuracy, line-item accuracy, average time per document and cost per document, on a test set of 50 documents.

### Out of scope
- Multi-tenant (multiple companies). The app is single-tenant, with multiple users and roles (`admin`, `reviewer`). The first admin is created with `make create-admin`.
- Direct integrations with QuickBooks or Xero. The webhook covers these.
- Training custom models.
- Email inbox ingestion. Note it as a next step.

## 4. Stack (decided; change only with a `DECISIONS.md` entry)
| Component | Choice | Why (client-facing reason) |
|---|---|---|
| OCR + extraction | **Azure Document Intelligence, `prebuilt-invoice` model** | Built for invoices. Returns a confidence score for every field and strong line-item tables. The free tier (500 pages/month) covers development. |
| Fallback extraction | Gemini Flash (free tier) with structured JSON output (Pydantic schema), behind `app/llm.py` | Only fills fields Azure missed. Free tier keeps development at $0; swapping to OpenAI or Azure OpenAI changes only `app/llm.py`. |
| Backend | FastAPI + Pydantic v2 | Validation rules are typed models; the API docs are generated. |
| Background processing | Postgres-backed job queue + worker (CONVENTIONS section 10). `WORKER_MODE=separate` in production, `embedded` on the free demo | Durable: retries, dead-letter status, and recovery after a crash, with no Redis or broker to run. Extraction jobs are idempotent per document. |
| Auth | Built-in users with Argon2 + session cookies; roles `admin` and `reviewer` (CONVENTIONS section 10) | Reviewers correct and approve; only admins change settings and integrations. The correction audit trail records the real user. |
| Migrations | Alembic | Required for production schema changes. |
| Production profile | Azure Container Apps (API + worker) + Azure Database for PostgreSQL Flexible Server + Blob Storage + Key Vault + managed identity + Application Insights, defined in Bicep under `deploy/azure/` | What a client would actually run. The Bicep is validated in CI but not deployed. Azure DI is already in Azure, so documents stay in one cloud. |
| Database | PostgreSQL | Review state, audit history, and duplicate detection as a query. |
| File storage | One `storage.py` interface with three backends: local volume (development), Postgres `bytea` (demo mode: files ≤10 MB, deleted after 24 h), Azure Blob Storage (real client deployments) | Originals must be kept for review and audit. The demo host has no persistent disk, so demo uploads live in the database at $0. |
| Review UI | Next.js (App Router) + TypeScript | Human review is the product, so it needs a real UI. |
| UI components | **shadcn/ui** (Radix primitives) + Tailwind CSS; TanStack Table for the documents and line-item tables | Accessible, ready-made components (tables, dialogs, sliders, toggles), so time goes into the review flow, not rebuilding basics. shadcn copies the component code into the repo, so there's no locked-in UI library and the client can change anything. Tailwind matches the HTML/Tailwind that design tools such as Stitch export. UI designs live in `docs/ui/`. |
| Export | Google Sheets API (service account), CSV, webhook | The webhook covers any CRM or accounting tool without separate integrations. |
| Local development | Docker Compose (API + UI + Postgres) | Everything runs locally during development; nothing is deployed until the project is finished. |
| Live demo (end of project) | **Vercel** (Next.js UI, Hobby plan) + **Render** (FastAPI, free web service, Docker) + **Neon** (Postgres, free plan) | All free. Vercel is the native host for Next.js and doesn't sleep. Neon's free database has no time limit. Only the API sleeps when idle. |

**Not used, on purpose:** Tesseract or a second OCR engine, LangChain, a task queue, Redis.

## 5. Architecture
```mermaid
flowchart LR
  U[User / API client] -->|upload| API[FastAPI]
  API --> S[(File storage)]
  API --> DB[(PostgreSQL)]
  API -->|background task| X[Extractor]
  X -->|prebuilt-invoice| ADI[Azure Document Intelligence]
  X -->|missing / low-confidence fields only| LLM[Gemini Flash]
  X --> V[Validation rules]
  V --> DB
  UI[Next.js review UI] <--> API
  API -->|approved| EXP{Export}
  EXP --> GS[Google Sheets]
  EXP --> CSV[CSV]
  EXP --> WH[Webhook]
```

## 6. Data model
**Document:** id, filename, storage_path, page_count, status (`uploaded | processing | needs_review | approved | rejected | exported | failed`), processing_ms, cost_usd, created_at.

**Invoice fields** (the 14 header fields named in the README result line), each stored as value + confidence + source (`azure | llm | manual`):
vendor_name, vendor_address, vendor_tax_id, customer_name, invoice_number, invoice_date, due_date, purchase_order, currency, subtotal, tax_amount, total_amount, amount_due, payment_terms.

**Line item:** description, quantity, unit_price, amount, each with confidence.

**ValidationIssue:** document_id, rule, field, message, severity (`error | warning`).

**Correction:** document_id, field, old_value, new_value, user, created_at.

## 7. Key rules
- **Confidence threshold:** default 0.80, set via `CONFIDENCE_THRESHOLD`. A field below it, or a field that fails a rule, puts the document in `needs_review`.
- A document with no low-confidence fields and no errors may be **auto-approved** if `AUTO_APPROVE=true` (off by default).
- Only Azure's free tier is used in development. The free tier analyzes only the first 2 pages of each request, so test documents are 1–2 pages.
- In demo mode, uploaded files are deleted after 24 hours.
- Gemini free-tier rate limits are low (about 5 requests a minute). The LLM client retries with backoff, and the eval script throttles itself.

## 7a. Deployment (only at the end of the project)
- **Render:** the FastAPI service built from the repo's `Dockerfile`, defined in `render.yaml`. Health check at `GET /health`.
- **Vercel:** the Next.js app from `/ui`. `NEXT_PUBLIC_API_URL` points at the Render URL.
- **Neon:** one project for this repo. Run migrations on deploy and `make seed` to load the sample documents.
- **CORS:** the API allows only the Vercel domain (`ALLOWED_ORIGINS`).
- **Cold start:** the UI calls `/health` on load and shows "Waking up the demo server (~40 s)…" until the API responds.
- **README:** a "Deploy your own" section listing each platform's settings, and a note that Vercel Hobby is for personal, non-commercial use, so client deployments use the client's own plan.

## 8. Evaluation
- **Test set:** 50 documents with hand-checked ground truth in `eval/ground_truth/*.json`. Use roughly 30 synthetic invoices generated from varied HTML templates and rendered to PDF, including some printed and re-scanned or noise-added, plus roughly 20 receipts from a public dataset with a compatible license (for example SROIE or CORD). Record the source and license of each in `eval/DATASETS.md`.
- **Metrics:**
  - Exact-match accuracy per field after normalisation (dates as ISO, amounts as Decimal, whitespace and case for strings).
  - Line-item F1.
  - Share of documents auto-cleared versus sent to review.
  - Average seconds per document.
  - Average cost per document.
- **Comparison:** run once with Azure only and once with Azure + LLM fallback, to show what the fallback adds. This is the only comparison.
- **Output:** `eval/results.md` and `eval/results.json`, committed. The README result line comes from these numbers.

## 9. Acceptance criteria
- [ ] Uploading the 5 files in `sample_data/` through the UI gives extracted fields with confidence scores within 60 seconds.
- [ ] Low-confidence fields and rule failures are visibly highlighted. Editing a field records a Correction.
- [ ] Re-uploading the same invoice is flagged as a duplicate.
- [ ] An approved document exports to Google Sheets (header row + line items tab), to CSV, and to a webhook (verified with a local echo endpoint in the tests).
- [ ] `uv run python -m eval.run` reproduces the README numbers.
- [ ] The API covers upload, status, fields, correct, approve and export, documented in OpenAPI.
- [ ] Demo mode (rate limit, cost cap, 24-hour deletion) works.
- [ ] Everything in CONVENTIONS section 8 is done, including the AI-tool handoff check in section 3a.
- [ ] Production readiness (CONVENTIONS section 10) is met, including:
  - Durable jobs survive killing the worker mid-extraction and resume.
  - Webhook and Sheets exports are idempotent: re-sending doesn't duplicate rows.
  - Uploads are checked by magic bytes.
  - Roles are enforced: a reviewer can't change settings.
  - A Playwright end-to-end test covers upload → review → approve → export.
  - `deploy/azure/` Bicep validates in CI.
  - The README "Production deployment" section shows the monthly cost estimate at 1,000 and 10,000 invoices a month.
- [ ] `AGENTS.md` "Gotchas" lists: the Azure DI free-tier 2-page limit, Gemini free-tier rate limits, demo-mode storage in Postgres, and the Render cold start.

## 10. Environment variables
`AZURE_DI_ENDPOINT`, `AZURE_DI_KEY`, `GEMINI_API_KEY`, `LLM_MODEL` (a Gemini Flash model), `LLM_FALLBACK=true|false`, `DATABASE_URL`, `STORAGE_BACKEND=local|postgres|azure_blob`, `ALLOWED_ORIGINS`, `NEXT_PUBLIC_API_URL`, `AZURE_BLOB_CONNECTION_STRING`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_SHEET_ID`, `WEBHOOK_URL`, `CONFIDENCE_THRESHOLD=0.8`, `AUTO_APPROVE=false`, `DEMO_MODE`, `DAILY_COST_CAP_USD`, `SESSION_SECRET`, `WORKER_MODE=embedded|separate`, `SENTRY_DSN` (optional).

## 11. Expected development cost
**$0.**
- Azure Document Intelligence: free tier (F0, 500 pages/month). The Azure sign-up may ask for a card to verify identity, but nothing is charged.
- Gemini Flash: free tier.
- Google Sheets API: free.
- Local Docker during development.
- Demo hosting on the Vercel Hobby, Render free and Neon free plans.

## 12. Upwork case study inputs
- **Problem:** manual invoice entry.
- **Solution:** extraction plus human review of uncertain fields.
- **Stack:** from `DECISIONS.md`.
- **Result:** "Extracts 14 invoice fields at XX% accuracy on 50 test documents; YY% need no review; ~Z seconds and $0.0N per document."
