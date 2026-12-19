# AGENTS.md

## Project
Turns invoices into checked, structured data. A person only reviews the fields the AI is unsure about.
Full requirements: docs/SPEC.md. Shared rules: docs/CONVENTIONS.md. API contract: docs/api.md. UI designs: docs/ui/.

## Start here
1. Read docs/PROGRESS.md (current status + next step).
2. Read docs/SPEC.md and docs/DECISIONS.md before changing the stack.

## Commands
make setup | make dev | make test | make lint | make check | make eval | make seed | make create-admin | make e2e

- `make test` needs Postgres; it starts the compose `db` service (host port 55432) unless `CI` is set.
- No local Python/Node? Everything also runs in Docker: `docker compose up --build` for the app; see README "Quick start".

## Structure
```
app/            FastAPI service + worker
  api/          routers (auth, documents, exports, settings/users/usage) and serializers
  azure_di.py   Azure Document Intelligence prebuilt-invoice (REST) + response mapping
  llm.py        the ONLY LLM module (Gemini fallback, structured output, Pydantic-validated)
  mock_extractor.py  offline extractor for bundled samples (tests, e2e, keyless demo)
  pipeline.py   extract → fallback → normalise → validate → status
  validation.py business rules (pure)        normalize.py  dates/amounts/currency
  jobs.py       Postgres job queue (SKIP LOCKED, leases, backoff, dead-letter)
  worker.py     job worker (separate process or embedded thread)
  exports.py    CSV, Google Sheets, webhook (idempotent)
  auth.py       users, Argon2, session cookies, CSRF, roles
  storage.py    local | postgres | azure_blob    demo.py  demo guards + retention purge
migrations/     Alembic
tests/          pytest (unit + integration on real Postgres)
eval/           generate.py (synthetic docs), fetch_receipts.py (CORD), run.py (metrics), cache/, results.*
sample_data/    5 synthetic files + their ground truth JSON
ui/             Next.js App Router + TypeScript + shadcn/ui + Tailwind + TanStack Table; e2e/ = Playwright
deploy/azure/   Bicep production profile (validated in CI, not deployed)
docs/           SPEC, CONVENTIONS, PROGRESS, DECISIONS, architecture, api, ui/
```

## Rules
- Follow docs/SPEC.md stack; adding a dependency requires a DECISIONS.md entry.
- `make check` must pass before committing; never commit secrets.
- Small conventional commits on a feat/ or fix/ branch.
- End every session by updating docs/PROGRESS.md (status, next step, session log line).
- Schema changes: edit `app/models.py`, then `uv run alembic revision --autogenerate -m "..."`, review the file. Never `create_all`.
- LLM calls only through `app/llm.py`. External HTTP calls get timeouts + retries (`app/extraction.request_with_retry`).
- Logs: IDs and metadata only, never document contents, personal data or secrets.
- Keep docs/api.md in sync with `app/schemas.py`.

## MCP servers
| Server | Why | Claude Code | Cursor / Codex / Antigravity |
|---|---|---|---|
| shadcn | install/browse UI components | in .mcp.json | `pnpm dlx shadcn@latest mcp init --client cursor` (or `codex`); Antigravity: add `npx shadcn@latest mcp` in its MCP settings |
| neon (deploy step only) | manage the demo DB | `claude mcp add --transport http neon https://mcp.neon.tech/mcp` then `/mcp` to log in | add URL `https://mcp.neon.tech/mcp` in the tool's MCP settings |

## Gotchas
- **Azure DI free tier (F0) analyzes only the first 2 pages of each request** (500 pages/month). Keep test documents to 1–2 pages; a 3-page invoice silently loses page 3 in development.
- **Gemini free-tier rate limits are low (~5 requests/minute).** `app/llm.py` retries 429s with backoff (12 s base); `eval/run.py` throttles to one call per 13 s. Free-tier data may be used by Google: synthetic/public data only.
- **Demo mode stores uploads in Postgres** (`STORAGE_BACKEND=postgres`, `stored_files` table) because Render's free plan has no persistent disk. Files ≤10 MB; everything except the seeded samples is purged after 24 h. Neon's free plan has 0.5 GB, so don't raise the limits.
- **Render free plan sleeps when idle; the cold start is ~40 s.** The UI polls `/health` and shows "Waking up the demo server". The embedded worker also sleeps, so queued jobs resume only after a request wakes the API.
- Session cookies are SameSite=Lax and first-party because the UI proxies `/api/*` to the API (Next.js rewrite). Calling the Render URL directly from the browser will not send the cookie.
- `EXTRACTION_MODE=mock` only knows files listed in `sample_data/*.json` and `eval/ground_truth/*.json`; any other upload fails with a clear error. Never use it for eval numbers.
- Host port 5432 may be taken; compose publishes Postgres on 55432.

## Public-facing docs

README.md and docs/case-study.md are read by recruiters and clients. Keep them to what the project does and what it has proven. Open items, known limits, pending evaluations and next steps go in docs/PROGRESS.md (section "Open items and known limits"), not in the README or the case study.
