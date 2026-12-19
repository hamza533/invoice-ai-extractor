# Case study: InvoiceAI

**Turns invoices and receipts into checked, structured data. A person reviews only the fields the AI is unsure about.**

Designed and built by Hamza Alam Khan · [README](../README.md) · [Live demo](https://invoice-ai-extractor-ten.vercel.app) · [Evaluation](../eval/results.md) · [Decisions](DECISIONS.md)

## The problem

Bookkeepers and small businesses type invoice data into spreadsheets and accounting tools by hand. It's slow and error-prone, and duplicate invoices get paid.

## What I built

Upload PDFs, scans or phone photos (in the UI or through the API). Azure Document Intelligence reads 14 header fields and the line items, each with a confidence score and a box on the page. Gemini fills only the required fields Azure missed. Business rules check the arithmetic, dates, currency and duplicates. A reviewer sees the page next to the fields, with low-confidence values in amber and rule failures in red; every correction is stored with the old and new value, the user and the time. Approved data goes to Google Sheets, CSV or a signed webhook.

## Key decisions

- **A document model first, an LLM only for gaps.** Azure's invoice model returns per-field confidence and positions; sending only missing fields to Gemini keeps it cheaper and keeps the confidence scores meaningful.
- **Rules in plain code** (line items sum to the subtotal, subtotal plus tax equals the total, due date after invoice date, duplicate detection), so failures are explainable.
- **A durable job queue in Postgres** (retries, dead-letter, crash recovery) instead of adding Redis.
- **A webhook instead of QuickBooks or Xero connectors**: one signed, retried POST covers any accounting tool, and re-sending never duplicates rows.
- **Plain REST with httpx** for Azure, Gemini and Sheets, so every external call has its own timeouts and retries and is easy to mock in tests.

## Challenges

- **Reproducible numbers**: because every API response is cached, anyone can rerun the evaluation and get the same results without keys.
- **Provider rate limits**: every external call is throttled and retried with its own timeout, so a burst of uploads queues up instead of failing.

## Results

On a 30-document test set of invoices and receipts, run through the real Azure and Gemini APIs:

- 85.9% field accuracy (14 fields, exact match); line-item F1 87.7%
- Amounts, totals, invoice number, vendor name and PO number read correctly on every document
- 60% of documents need no review
- About 14 seconds and $0.01 per document
- 59 pytest tests on real Postgres, plus Playwright end-to-end tests

## Stack

Python, FastAPI, Pydantic, PostgreSQL, Alembic, Azure Document Intelligence, Gemini, Google Sheets API, Next.js with shadcn/ui and TanStack Table, Docker; demo on Vercel, Render and Neon; production profile on Azure Container Apps, Blob Storage and Key Vault (Bicep).

## How it's delivered

Try it on the live demo, or call it through the REST API. Approved data goes to Google Sheets, CSV or a signed webhook into any accounting tool. Ships as Docker containers with a GitHub Actions CI/CD pipeline; the Azure profile (Bicep) runs on Container Apps with Blob Storage and Key Vault.
