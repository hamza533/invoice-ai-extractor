# Invoice & Document AI Extractor

> Demo GIF: _to be recorded at the end of the project (CONVENTIONS section 8)._

**For bookkeepers and small businesses who type invoices into spreadsheets: upload invoices and receipts, get checked, structured data, and review only the fields the AI is unsure about.**

[Live demo](#deploy-your-own) (not deployed yet) · 2-min video (to be recorded) · [Architecture](docs/architecture.md) · [API](docs/api.md)

## What it does
1. **Upload** PDFs, JPGs and PNGs (up to 20 files, 10 MB each) in the UI or with `POST /documents`.
2. **Extract** 14 header fields and the line items with **Azure Document Intelligence `prebuilt-invoice`**, each with a confidence score and a bounding box.
3. **Fill gaps** with **Gemini Flash**, only for required fields Azure missed or scored below the threshold (marked `source = "llm"`).
4. **Check** business rules: line items sum to the subtotal, subtotal + tax = total (±0.01), dates parse and the due date is not before the invoice date, ISO 4217 currency, duplicates (same vendor + invoice number + total).
5. **Review** in a split view: the page with highlighted boxes next to editable fields. Low-confidence fields are amber, rule failures red. Every correction is stored with old value, new value, user and time.
6. **Export** approved documents to **Google Sheets** (Invoices + LineItems tabs), **CSV**, or a signed **webhook** with retries. Re-sending never duplicates rows.

## Results
The evaluation script is committed (`eval/run.py`) and the test set is described in [eval/DATASETS.md](eval/DATASETS.md).
**The numbers are not filled in yet:** they need one run with an Azure Document Intelligence key and a Gemini key (see [Evaluation](#evaluation)). This table is generated from `eval/results.md` after that run.

| Metric | Azure only | Azure + LLM fallback |
|---|---:|---:|
| Field accuracy (14 fields, exact match) | – | – |
| Line-item F1 | – | – |
| Documents needing no review | – | – |
| Seconds per document | – | – |
| Cost per document (list price) | – | – |

## Architecture
```mermaid
flowchart LR
  U[Reviewer / API client] --> UI[Next.js review UI]
  UI -->|/api proxy, session cookie + CSRF| API[FastAPI]
  API --> S[(File storage)]
  API --> DB[(PostgreSQL)]
  API -->|enqueue| Q[[jobs table]]
  W[Worker] -->|claim, SKIP LOCKED| Q
  W -->|prebuilt-invoice| ADI[Azure Document Intelligence]
  W -->|missing / low-confidence required fields| LLM[Gemini Flash]
  W --> V[Validation rules] --> DB
  W --> GS[Google Sheets]
  W --> WH[Webhook]
  API --> CSV[CSV]
```
More detail: [docs/architecture.md](docs/architecture.md).

## Stack & why
- **Azure Document Intelligence `prebuilt-invoice`:** built for invoices, per-field confidence and boxes, free tier covers development.
- **Gemini Flash fallback (`app/llm.py`):** fills only what Azure missed; swapping to OpenAI/Azure OpenAI changes one file.
- **FastAPI + Pydantic v2:** typed rules and generated OpenAPI docs (`/docs`).
- **Postgres job queue + worker:** durable retries, dead-letter and crash recovery with no Redis.
- **Built-in auth (Argon2, session cookies, CSRF), roles admin/reviewer:** the audit trail names the real user.
- **PostgreSQL + Alembic:** review state, audit history and duplicate detection as a query; versioned migrations.
- **Next.js + shadcn/ui + Tailwind + TanStack Table:** the review screen is the product; component code lives in the repo.
- **Google Sheets / CSV / webhook:** the webhook covers any accounting tool without bespoke integrations.
- Full list with the alternatives considered: [docs/DECISIONS.md](docs/DECISIONS.md).

## Quick start
Needs Docker. Python and Node are optional (everything runs in containers).
```bash
cp .env.example .env          # fill AZURE_DI_ENDPOINT, AZURE_DI_KEY, GEMINI_API_KEY
docker compose up --build     # db + api + worker + ui
docker compose exec api python -m app.cli create-admin
```
Open http://localhost:3000, sign in, and click **Try with sample invoices** on the Upload page.
No Azure key yet? Set `EXTRACTION_MODE=mock` in `.env`: the five files in `sample_data/` then work offline (other files are refused).

## Configuration
Every variable is in [.env.example](.env.example) with a comment and a link to where to get each key. Admins can change the confidence threshold, auto-approve, LLM fallback, rule switches, sheet ID and webhook URL on the Settings page; secrets stay in the environment.

## Evaluation
```bash
uv run python -m eval.generate --samples   # optional: regenerate sample_data/ (or: docker build -t invoice-eval eval && docker run --rm -v "$PWD:/src" invoice-eval)
uv run python -m eval.fetch_receipts       # 20 CORD receipts (CC BY 4.0)
uv run python -m eval.run                  # → eval/results.md + eval/results.json
```
- 50 documents: 30 synthetic invoices/receipts (some printed-and-rescanned) + 20 CORD receipts.
- Metrics: exact-match accuracy per field after normalisation, line-item F1, share auto-cleared, seconds and cost per document. Two runs: Azure only, and Azure + LLM fallback.
- Every API response is cached in `eval/cache/` (keyed by file hash). Commit the cache and `uv run python -m eval.run` reproduces the numbers with no keys and no API calls.

## Costs
- **Development: $0.** Azure DI free tier (F0, 500 pages/month, first 2 pages per request), Gemini free tier (~5 requests/minute), Google Sheets API free, local Docker.
- **Per document (list prices):** Azure prebuilt-invoice $0.01/page; Gemini 2.5 Flash fallback ≈ $0.0007 for a typical 2k-in / 300-out call, only on documents that need it.
- **Demo hosting: $0** on Vercel Hobby, Render free and Neon free.

## Production deployment
The production profile is Azure: Container Apps (API + worker), Database for PostgreSQL Flexible Server, Blob Storage, Key Vault, managed identity and Application Insights, defined in Bicep under [deploy/azure/](deploy/azure/README.md) and validated in CI (not deployed by us).

Estimated monthly cost (public list prices, East US, to be confirmed with the Azure pricing calculator; 1.3 pages per invoice, Gemini fallback on ~30% of documents):

| | 1,000 invoices/month | 10,000 invoices/month |
|---|---:|---:|
| Azure Document Intelligence | $13.00 | $130.00 |
| Gemini fallback (paid tier) | $0.41 | $4.05 |
| Container Apps (API + worker) | $73.44 | $77.38 |
| PostgreSQL Flexible Server (B1ms) | $16.09 | $16.09 |
| Blob, Log Analytics, Key Vault, ACR | $9.75 | $17.55 |
| **Total** | **≈ $113** | **≈ $245** |

Scaling: the API is stateless (files in Blob, sessions and jobs in Postgres) and scales out on HTTP load; workers scale independently and share the queue safely. Security: managed identity (no secrets in app settings), Key Vault, private storage, HTTPS only, non-root pinned images, CSP and security headers, Dependabot, CodeQL and a container scan in CI. For client data the LLM must be the paid Gemini API or Vertex AI (free-tier data may be used by Google).

## Deploy your own
- **Render (API):** New → Blueprint → this repo (`render.yaml`). Set `DATABASE_URL` (Neon), `AZURE_DI_*`, `GEMINI_API_KEY`, `ALLOWED_ORIGINS` (your Vercel URL). Health check `/health`. Migrations run on start. Then run `python -m app.seed` from the Render shell to load the samples and the demo reviewer.
- **Vercel (UI):** import the repo, root directory `ui`, env `API_URL` / `NEXT_PUBLIC_API_URL` = the Render URL.
- **Neon:** one project; copy its connection string into `DATABASE_URL`.
- Vercel Hobby is for personal, non-commercial use: client deployments go on the client's own plan.
- The free Render service sleeps when idle; the UI shows "Waking up the demo server (~40 s)…" until `/health` answers.

## Limitations & next steps
- Evaluation numbers still need a keyed run (see Results).
- Azure's free tier reads only 2 pages per document; multi-page invoices need the paid tier.
- Email inbox ingestion (forward invoices to an address) is the next feature.
- No direct QuickBooks/Xero connectors: use the webhook.
- Single tenant (one company) with admin and reviewer roles.

## License
[MIT](LICENSE)
