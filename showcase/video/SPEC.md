# InvoiceAI showcase video — design spec

Mode: autonomous free creation (video-shotcraft `references/pipeline.md`). The user chose "you decide".

## 1. Product brief
- **Product:** InvoiceAI turns invoices (PDF, scans, photos) into checked, structured data. AI extraction gives each field a confidence score, and a person reviews only the fields below the threshold. Business rules catch inconsistencies, and approved invoices go to CSV, Google Sheets or a webhook.
- **Use:** portfolio piece, autoplaying on a portfolio site and in LinkedIn/X posts, often muted and small.
- **Audience:** hiring managers and clients judging product sense and full-stack skill.
- **Must show (feature list):**
  1. Upload / documents list.
  2. AI extraction with confidence.
  3. Only unsure fields flagged.
  4. Business-rule errors.
  5. Approve → export (CSV, Sheets, webhook).
  6. Brand plus tech stack.
- **Format:** 1920×1080, 30 fps, about 40 s, English.

## 2. Decisions
| Requirement | Decision |
|---|---|
| Real product, not mock-ups | All UI shots are real screenshots of the running app (Playwright, 2× full page, 4× hero crops, `layout.json` boxes). |
| Data | Synthetic samples bundled with the repo (fictional vendors). The demo admin is `alex.morgan@example.com` (fictional). No customer data or secrets. Mock extraction runs offline; its small "Mock extractor" model label stays visible in the review header, unedited. |
| Audio | SFX only, no BGM, so the beat-sync rules and the second (no-music) render are not needed. The user can add music for the platform. |
| Muted viewing | Every feature shot carries a ≥56 px caption or a 3D annotation (Q11, C1). |
| Honesty | Captions describe product behaviour ("every field comes back with a confidence score") and don't claim a specific model produced these frames. |

## 3. Visual direction (from the product's own tokens)
- **Fonts:** Inter (headlines 700/800, tracking −0.02 em; UI 600). JetBrains Mono for data, labels and the status line.
- **Colours:**
  - Surface `#faf8ff` and `#f2f3ff`; ink `#131b2e`; muted `#434655`.
  - Primary `#2563eb`, deep `#004ac6`.
  - Flag amber `#f59e0b`, error rose `#e11d48`, ok emerald `#10b981`.
- **Light:** cool white, never warm/amber paper. Vignettes are navy `rgba(19,27,46,…)`.
- **Motion character:** "professional trust" preset.
  - About 21 f main moves with `bezier(0,0,0.2,1)` and no overshoot on fades and pans.
  - Landings that should bounce keep the card's overshoot (y1 > 1).
- **Rejected directions:**
  - "Dark tech HUD": off-brand for a light B2B tool.
  - "Paper/ink" (Ink Press): serif and amber don't belong to this product.

## 4. Feature → shot map (cards resolved in `gallery/api/library.json`)
| # | Feature | Card (style) | Why |
|---|---|---|---|
| S1 | brand + promise | blur-slide | low-energy default for the title |
| S2 | documents list | row-embed | data "lands" into the real table |
| S3 | extraction + confidence | scanline-annotate-focus | scan = reading; viewfinder = found field; dot colour = confidence |
| S4 | lead-in title | marker-underline-title | one emphasised word, "unsure" |
| S5 | flagged field | spotlight-hero-card | single hero with a full action arc; amber beam = flag |
| S6 | rule error | draw-svg-trace | the pen circles the problem |
| S7 | export | list-stack-press + digit roll | deliveries stack up, with a counter |
| S8 | sign-off | outro-group-photo-launch | one element from every feature around the wordmark |

Each technique is the hero only once (P4): rows drop in from above in S2 and rise and stack from below in S7.

## 5. Storyboard / frame timeline (30 fps, 1190 f ≈ 39.7 s)
| shot | from | dur | content | QA frames |
|---|---|---|---|---|
| S1 open | 0 | 140 | Logo + "Invoices in. Checked data out." + subline; ≥30 f hold | 60, 130 |
| S2 documents | 140 | 160 | 13 rows drop and embed, blue seam; camera pans down; caption | 200, 290 |
| S3 scan | 300 | 180 | Invoice close-up, scan line, 5 viewfinders with confidence tags, status line | 390, 470 |
| S4 title | 480 | 80 | "Review only what the AI is *unsure* about." + amber marker | 520, 555 |
| S5 flag | 560 | 180 | Spotlight → push in to the Vendor field → lift, two amber beam laps, 3D note → reseat; caption | 620, 700 |
| S6 rules | 740 | 150 | Rose pen circles "Line items ≠ subtotal", content fades in; caption | 800, 880 |
| S7 exports | 890 | 140 | 6 delivery rows rise and stack, press, counter to 6; caption | 950, 1020 |
| S8 outro | 1030 | 160 | 8 elements fly in, wordmark letterpress, rule, stack line; ≥30 f hold | 1100, 1185 |

Cuts S2→S3, S5→S6 and S7→S8 get a cool-white flash (5 f each side).

## 6. Intentional deviations (each one is a conscious choice, per aesthetic-rules)
- **S2 row-embed:** 13 rows instead of the demo's handful. The cue gap is 7 f (12 f flights kept), so every row lands by f106. The camera adds a slight zoom-out (1.16 → 1.0) to the card's even pan, still linear.
- **S3 scanline-annotate-focus:**
  - The labels are product-style tooltips (slate pill + mono, like the app's own bbox tooltip) instead of the card's grey mono text, because they must read on a light page.
  - Labels sit inside, below or to the left of their box so none crosses another.
  - The camera follows the line linearly (the line itself keeps zero easing).
  - Only the pull-back is eased.
  - The status pill sits at the bottom and hands over to the caption.
  - Frames 0–106 carry only the 32 px status line, not a ≥56 px caption. This is an accepted C1 deviation: the scan is self-explanatory, and the caption follows at f120.
- **S5 spotlight-hero-card:**
  - The vignette peaks at 0.28, not 0.42 (on a light lavender UI, 0.42 reads as grey dirt).
  - The 3D note is one line on a white plate above the field, not two lines to its left: at zoom 2.6 the left of the frame is the invoice viewer, and text there tangles.
  - Beam widths follow the card.
- **S6 draw-svg-trace:**
  - The trace follows the issue card's real outline (8 px radius) and hands over to the card's own border from the texture.
  - Content is hidden under a patch in the panel colour until closure.
  - The card's second use (the underline) is skipped: one subject per trace.
- **S7 list-stack-press:**
  - The odometers roll inside the page's own stat cards, not as a floating screen counter.
  - The anticipation is 0.8 → 1 scale, because the demo's 0.96 can't be seen on a 30 px numeral.
  - The highlight is an emerald tint, because "sent" is a success state.
- **S8 outro-group-photo-launch:**
  - Cool light, blue rule/glow/dust; the wordmark is plain ink like the product logo.
  - There is no closing fade-out: the film ends on the brand.
  - The tagline is the tech stack (portfolio context) rather than a slogan, so the opening line is not repeated.
- **Sound:**
  - No per-row sound in S2 (card).
  - S7 rows get alternating paper foley that steps down in volume (S2 rule).
  - `paper-slide` (10 f) and `impact-deep-whoosh` (2 f) are pulled earlier by their documented peak lag.
  - A 1 f AAC output offset is assumed from sound-design §4.6. It is **not re-measured** on this machine, because the available ffmpeg build has no audio-analysis filters.
  - Three library sounds with no traceable licence (`riser-cine`, `sparkle`, `whoosh-big`) are replaced by traceable Mixkit files.
- **Not shown on purpose:** Google Sheets export (not configured in the demo, so the caption says CSV/webhook only), duplicate detection (exists in the product, but no duplicate is in the demo data, so no caption claims it) and the upload screen (S2 shows the list that uploads land in).
- **Mock mode:** the confidence badges read "Azure" because that is the product's label for the extraction source. In these frames the values come from the offline mock extractor, and the review header says so ("Mock extractor (offline test mode)").
