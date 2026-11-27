# Decisions

Short entries: "chose X over Y because Z". Newest last. This is the "Stack" part of the case study.

## Stack (from SPEC section 4)
- **Azure Document Intelligence `prebuilt-invoice`** over a general OCR + LLM pipeline, because it is built for invoices, returns a confidence and bounding box per field, and its free tier covers development.
- **Gemini Flash as fallback only** over sending every document to an LLM, because it fills just the required fields Azure missed (cheaper, faster, and Azure's confidences stay meaningful).
- **FastAPI + Pydantic v2** over Django/Flask, because typed models give validation and OpenAPI docs for free.
- **Postgres job queue (SKIP LOCKED)** over Redis/Celery or FastAPI BackgroundTasks, because it is durable (retries, dead-letter, crash recovery) with no extra service to run.
- **Built-in users (Argon2 + DB sessions + CSRF), roles admin/reviewer** over a hosted identity provider, because a single-tenant app needs only two roles and the audit trail must name the real user.
- **Alembic** over `create_all`, because production schema changes must be versioned and repeatable.
- **Next.js + shadcn/ui + Tailwind + TanStack Table** over a component library dependency, because the component code lives in the repo and Tailwind matches the Stitch export.
- **Webhook** over QuickBooks/Xero integrations, because one signed, retried POST covers any accounting tool.
- **Vercel + Render + Neon (free) for the demo; Azure Container Apps + Flexible Server + Blob + Key Vault for production**, because the demo must cost $0 and clients mostly run Azure (and Azure DI is already there).

## Implementation decisions
- **Azure DI and Gemini over plain REST (httpx) instead of their SDKs**, because each needs ~60 lines, one HTTP client serves both plus the webhook and Sheets, and `httpx.MockTransport` makes them easy to test. The Azure Blob backend does use `azure-storage-blob` + `azure-identity`, because managed-identity auth is not worth hand-rolling.
- **Google Sheets: `google-auth` only for signing the service-account JWT, REST via httpx**, instead of `google-api-python-client` (large) or google-auth's `requests` transport (an extra HTTP library).
- **`pypdfium2` + `Pillow`** for page counts, magic-byte-checked uploads and page previews, because pdfium is a hardened PDF parser and ships as a wheel (no system packages).
- **`argon2-cffi`** for password hashing (CONVENTIONS section 10 requires Argon2).
- **`python-multipart`** is FastAPI's required parser for file uploads.
- **`sentry-sdk`** is optional error tracking (off unless `SENTRY_DSN` is set), as CONVENTIONS section 10 asks.
- **No PDF library for the synthetic test set.** `eval/generate.py` draws invoices straight to PDF with the 14 standard PDF fonts (about 100 lines). WeasyPrint was tried first but needs Pango system libraries, which made regeneration depend on Docker and apt mirrors; the built-in writer runs anywhere Python runs and still produces a real text layer.
- **`EXTRACTION_MODE=mock`** over recorded Azure fixtures for tests and the e2e run, because CI has no Azure key. It replays the ground truth of our own synthetic files with deterministic confidences (two fields below threshold) and refuses any other file. Evaluation never uses it.
- **LLM confidence = self-reported, halved when the value is not in Azure's OCR text**, because Gemini returns no calibrated confidence; the grounding check catches invented values cheaply.
- **Runtime settings in an `app_settings` table** (threshold, auto-approve, fallback, rules, sheet ID, webhook URL) with `.env` as defaults, because admins change them in the UI while secrets stay in env/Key Vault.
- **Login rate limiting and demo upload limits stored in Postgres** instead of in memory, because the API is stateless and may run several replicas.
- **Duplicate = same vendor + invoice number + total on an earlier, non-rejected document**, so only the re-upload is flagged and rejecting the duplicate clears the match.
- **The UI proxies `/api/*` to the API (Next.js rewrite)** instead of cross-site cookies (SameSite=None), because third-party-cookie blocking would break login on Vercel + Render.
- **Retention: 24 h in demo mode, `RETENTION_DAYS` (default 2,555 = 7 years, a common bookkeeping requirement) otherwise**, purged by the worker every 10 minutes along with expired sessions, old login attempts and finished jobs.
- **UI keeps the Stitch layout but drops mock-up content the product doesn't have** (QuickBooks/Xero presets, SOC-2 badges, other OCR engines, GL codes, storage quota); see docs/ui/README.md.
- **UI dependencies beyond the SPEC stack, all standard parts of a shadcn/ui setup:** Radix UI primitives (what shadcn components wrap), `class-variance-authority` + `clsx` + `tailwind-merge` (shadcn `cn()` helper), `tailwindcss-animate` (shadcn animations), `sonner` (shadcn toast), `lucide-react` (shadcn icon set). Prettier + `eslint-config-prettier` format the TS code. Material Symbols (Google Fonts stylesheet, no npm package) supplies the icons used in the Stitch designs. Toasts sit top-right because at the bottom they covered the review footer's Approve button.
- **CI pins GitHub Actions to commit SHAs** and Trivy to a release not affected by the 2026 trivy-action tag compromise.
- **Images apply Debian security updates at build time and the UI runtime drops npm/corepack**, because the pinned bases lag behind security fixes and npm's bundled packages are what scans flag; the runtime only runs `node server.js`.
- **CodeQL is skipped on a private repo unless the repository variable `CODE_SCANNING=true`** (set it once GitHub Code Security is on), because uploading results needs code scanning and the job otherwise fails every run. It runs automatically on push and PR once the repo is public; the weekly scheduled scan needs the variable, since schedule events do not say whether the repo is private.
- **Portfolio film built with Remotion in `showcase/video/`, outside the app stack**, because it is a separate project with its own lockfile and is never deployed. It renders in the Playwright Docker image (no local Node), animates real Playwright screenshots of the running app and uses Mixkit sound effects whose sources are listed in `showcase/video/public/audio/ATTRIBUTION.md`. Remotion's own licence applies: free for individuals and small teams, but companies may need a paid licence.
- **`LLM_MODEL` defaults to `gemini-3.6-flash`** (2026-11): Google returns 404 for `gemini-2.5-flash` to new API keys, and the newest Flash models (3.7, 3.8) returned 503 "high demand" on most calls in testing while 3.6 answered every time. Cost reporting uses its list price ($1.50 in / $7.50 out per 1M tokens). A 404 is a permanent error (bad or retired model), and **a failed fallback never fails the document**: Azure's result is kept and the weak fields stay flagged for review.
- **Portfolio film voice-over from Gemini text-to-speech** (`gemini-3.1-flash-tts-preview`, voice "Sulafat"), recorded as one take and split at the pauses by `showcase/video/vo/generate_vo.py`. It runs in the API container with the existing `httpx` and key, so it adds no dependency. One take keeps the voice consistent and fits the free tier's small daily TTS quota. Only the script text is sent to Google, and every cut line was checked by transcribing it.
