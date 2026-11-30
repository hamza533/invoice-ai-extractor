# UI designs

Source: Google Stitch project "InvoiceAI Bookkeeping Dashboard" (design system "InvoiceAI Precision System").
The exported HTML for each screen is in `stitch/`. Each file's `<script id="tailwind-config">` holds the colour,
type and spacing tokens; `ui/tailwind.config.ts` reproduces them.

| Screen | File | Route in `/ui` |
|---|---|---|
| Login + "waking up the demo server" state | `stitch/login.html` | `/login` (+ the wake-up overlay on every page) |
| Documents list | `stitch/documents-list.html` | `/` |
| Upload | `stitch/upload.html` | `/upload` |
| Review document (split view) | `stitch/review.html` | `/documents/[id]` |
| Exports | `stitch/exports.html` | `/exports` |
| Settings & rules | `stitch/settings.html` | `/settings` |

## Design tokens (summary)
- **Fonts:** Inter (UI text), JetBrains Mono (money, IDs, numbers; always `font-feature-settings: "tnum"`), Material Symbols Outlined (icons).
- **Colours:** primary `#004ac6`, primary-container `#2563eb`, surface `#faf8ff`, surface-container-lowest `#ffffff`, surface-container-low `#f2f3ff`, outline-variant `#c3c6d7`, on-surface `#131b2e`, on-surface-variant `#434655`, error `#ba1a1a`.
- **Confidence states:** high/approved = emerald (`#10B981`, tint `#ECFDF5`), needs review = amber (`#F59E0B`, tint `#FFFBEB`), error/duplicate = red (`#EF4444`, tint `#FEF2F2`).
- **Type scale:** headline-xl 30/38 bold, headline-lg 22/28, headline-md 18/24, body-base 14/20, body-sm 13/18, label-caps 11/16 uppercase +0.05em, data-mono-base 13/18.
- **Layout:** fixed 256 px sidebar, 64 px top bar, 24 px card padding, `rounded-xl` cards, 1 px `outline-variant` borders, near-flat shadows.

## Where the build deliberately differs from the mock-ups
The mock-ups contain placeholder content that would be untrue for this product. The UI keeps the layout and styling but shows only real data and real features:
- No QuickBooks/Xero presets, "SOC-2" badges, alternative OCR engines, GL coding, storage quota or notification bell: none of these exist in this product (see `docs/SPEC.md` scope).
- **Plain language everywhere** (2026-12): the UI never names the AI services, models or settings keys, and shows no confidence percentages or HTTP codes. The mock-up's model label is replaced by "Click a field to see it on the invoice". Fields show "Looks good", "Please check", "Not found", "Doesn't add up" or "Edited", with a one-sentence tooltip. "Webhook" is shown as "Connected app" and "CSV" as "Spreadsheet download". Messages say what happened and what to do next. The API's own user-facing errors and check messages follow the same rule; technical reasons stay in logs, the jobs table and an admin-only tooltip on failed exports.
- Every number on the list, upload, exports and settings screens comes from the API (`docs/api.md`); nothing is hard-coded.
- Settings are editable only by admins; reviewers see them read-only.
- The login screen has no "forgot password" link (single-tenant app; an admin resets users).
