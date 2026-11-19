# Progress (handoff log)

## Status
**Milestone:** MVP build on branch `feat/mvp` (not merged; no remote/PR yet).

**Done**
- Backend: FastAPI app, Alembic, models, auth (Argon2, DB sessions, CSRF, login rate limit, admin/reviewer), Postgres job queue + worker (leases, backoff, dead-letter, graceful shutdown, embedded/separate), Azure DI REST client + mapping, Gemini fallback (`app/llm.py`), mock extractor, normalisation, validation rules, duplicate detection, exports (CSV, Sheets, webhook; idempotent), demo mode (per-IP limit, cost cap, 24 h purge, destructive actions off), JSON logs + request IDs, `/health` + `/ready`, Sentry (optional).
- Tests written: unit (rules, normalise, Azure mapping, LLM, sniffing) and integration on Postgres (flow, auth/roles, jobs durability, exports, demo).
- Infra: Dockerfile, docker-compose (+ e2e override), Makefile, `.env.example`, CI workflows, CodeQL, Dependabot, Bicep production profile (`deploy/azure/`, build + lint clean), `render.yaml`.
- Eval: `eval/generate.py` (synthetic docs), `eval/fetch_receipts.py` (CORD), `eval/run.py` (metrics, response cache).
- Docs: README, AGENTS.md, DECISIONS, architecture, api contract, UI design references (Stitch exports in `docs/ui/stitch/`).
- UI (Next.js + shadcn/ui): see the session log below for its state.

**In progress / next**
1. Generate `sample_data/` and the 30 synthetic eval docs (`docker build -t invoice-eval eval && docker run --rm -v "$PWD:/src" invoice-eval`).
2. Run `make check` green (ruff, mypy, pytest) and `make e2e`.
3. Get keys (Azure DI F0, Gemini) → `uv run python -m eval.fetch_receipts` → `uv run python -m eval.run` → commit `eval/cache/`, `eval/results.*` and fill the README Results table + case-study line.
4. Push to GitHub, open a PR, get CI green.
5. Record demo GIF + 60–90 s video; deploy demo (Render + Vercel + Neon), then add the neon MCP server.

## Blockers / open questions
- No Azure Document Intelligence or Gemini key in this environment, so the evaluation numbers are not produced yet.
- Downloading the 20 CORD receipts (Hugging Face) is a step for the repo owner to run.

## How to verify
```bash
docker compose up -d --build --wait        # db, api, worker, ui
docker compose exec api python -m app.cli create-admin
# http://localhost:3000 → sign in → Upload → "Try with sample invoices"
make check                                 # ruff + mypy + eslint/tsc + pytest (needs uv + node)
make e2e                                   # Playwright: upload → review → approve → export
```
Expected: samples reach "Needs review" within seconds (mock mode) or ~5–15 s (Azure); `acme-logistics-freight.pdf` shows a "line items ≠ subtotal" error; uploading the same file twice flags a duplicate.

## Session log
- 2026-11-19 – Claude Code (desktop) – Captured Stitch designs; built backend, tests, infra, eval tooling and docs on `feat/mvp`.
