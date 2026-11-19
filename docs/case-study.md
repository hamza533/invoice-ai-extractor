# Case study draft (Upwork)

> Fill the bracketed numbers from `eval/results.md` after the first keyed evaluation run. Do not publish with placeholders.

**Problem.** Small businesses and bookkeepers type invoice data into spreadsheets and accounting tools by hand. It is slow, error-prone, and duplicate invoices get paid.

**Solution.** An invoice extractor with human review of only the uncertain fields. Azure Document Intelligence reads each invoice or receipt and scores every field; Gemini Flash fills only the required fields Azure missed. Business rules check the arithmetic, dates, currency and duplicates. A reviewer sees the document next to the fields, with low-confidence values in amber and rule failures in red, fixes what is needed (every change is audited), and approves. Approved data goes to Google Sheets, CSV or any accounting tool through a signed, retried webhook.

**Stack.** Azure Document Intelligence (prebuilt-invoice), Gemini Flash fallback, FastAPI + Pydantic, PostgreSQL with a durable job queue, Next.js + shadcn/ui review UI, Docker; production profile on Azure Container Apps with Key Vault and managed identity (Bicep). See docs/DECISIONS.md for why each was chosen.

**Result.** Extracts 14 invoice fields at [XX]% accuracy on [50] test documents; [YY]% need no review; ~[Z] seconds and $[0.0N] per document.
