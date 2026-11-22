# Changelog

All notable changes are listed here. Versions follow [Semantic Versioning](https://semver.org/);
images are tagged with the version.

## [Unreleased]

## [0.1.0] – 2026-11-19
### Added
- Upload of PDF/JPG/PNG (≤20 files, ≤10 MB, magic-byte checked) through the UI and API.
- Extraction with Azure Document Intelligence `prebuilt-invoice` (14 fields + line items with confidence and bounding boxes) and a Gemini Flash fallback for weak required fields.
- Validation rules: line-item sum, subtotal + tax = total, dates, due date ≥ invoice date, ISO 4217 currency, duplicates.
- Review UI (Next.js + shadcn/ui) built from the Stitch designs; correction audit trail.
- Exports: CSV, Google Sheets (Invoices + LineItems tabs, idempotent), signed webhook with retries.
- Postgres job queue with leases, backoff and dead-letter; separate or embedded worker.
- Users with Argon2, session cookies, CSRF, login rate limiting, admin/reviewer roles.
- Demo mode: per-IP limit, daily cost cap, 24 h deletion, destructive actions disabled.
- Evaluation scripts, synthetic test-set generator, CI, Bicep production profile, Render config.
