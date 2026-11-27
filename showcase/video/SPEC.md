# InvoiceAI showcase film: design spec (v2, narrated)

Mode: autonomous free creation (video-shotcraft `references/pipeline.md`).

The v2 brief from the owner: "more professional and user friendly, show which problem it solves, no technical details; warm, interesting, professional voice-over".

## 1. Product brief
- **Promise:** turn invoices into checked data, so a person only reviews what the AI is unsure about.
- **Audience:** portfolio visitors, clients and hiring managers. Non-technical first.
- **Story:**
  1. **Problem:** manual entry is slow and error-prone.
  2. **Solution:** the product reads every detail.
  3. **Trust:** it flags uncertainty instead of guessing, and the person fixes it in seconds.
  4. **Safety:** it catches totals that don't add up.
  5. **Outcome:** data goes straight to the spreadsheet or connected tools.
  6. **Close:** less typing, fewer mistakes.
- **Format:** 1920×1080, 30 fps, about 63 s, English voice-over with matching subtitles (works muted).

## 2. Decisions
| Requirement | Decision |
|---|---|
| No technical details | The voice-over and on-screen text avoid tech terms: no model names, no stack, no percentages in overlays, and labels are plain words (Supplier, Customer, Total). The review toolbar's "Model: …" label is covered with the toolbar's own background. The per-field confidence chips ("93% Azure") and the "14 fields · threshold" line are covered the same way (`src/lib/HideModelLabel.tsx`). Field values, flag icons and outlines stay exactly as the app draws them. |
| Real product, real AI | Screens are recaptured after processing the 13 demo invoices with real Azure Document Intelligence and Gemini, not offline mock mode. The flagged example is real: Azure read the Helios customer as "Dental Group" at 36%. The fix is a real correction made through the app (the "after" capture). |
| Voice | Gemini TTS (`gemini-3.1-flash-tts-preview`, voice "Sulafat", described by Google as warm), recorded as one take for a consistent voice. It's split into lines at the pauses, and every split was verified by transcribing each segment. Only the script text was sent to Google. |
| Music | None. The library only has house and hip-hop beds, which compete with a warm narration. The sound effects sit low under the voice, and a music bed can be added on top. |
| Data | Synthetic invoices and a fictional demo user, `alex.morgan@example.com`. |

## 3. Visual direction
The product's own tokens (unchanged from v1):
- Inter and JetBrains Mono.
- Surface `#faf8ff`, ink `#131b2e`, primary `#2563eb`.
- Flag amber, error rose, ok emerald.
- Cool light.
- The "professional trust" motion preset.

## 4. Shots (voice line → picture)
| # | Voice | Picture | Recipe |
|---|---|---|---|
| 1 | "Every month, someone on your team sits down with a pile of invoices…" | Real invoice pages drop onto a pile, faster and faster | deck-deal / card-stack grammar (new scene) |
| 2 | "It's slow. It's repetitive. And one wrong digit…" | A spreadsheet typed by hand next to the invoice; 731.70 typed as 713.70 lights up red | hand-built, non-replica (Q1) |
| 3 | "Meet InvoiceAI." | Logo + wordmark | blur-slide |
| 4 | "Just drop in your invoices…" | Rows land in the real documents list | row-embed |
| 5 | "It picks out the details that matter, in seconds." | Scan line over a real invoice, plain-word viewfinders, then the app's real field boxes | scanline-annotate-focus |
| 6–7 | "…when it isn't sure… it flags it… A quick fix, and you're done." | Spotlight lifts the flagged "Dental Group" field; the reviewer's correction "Brightside Dental Group" wipes in; it reseats | spotlight-hero-card |
| 8 | "It even catches mistakes… totals that don't add up." | Pen traces the real "Line items ≠ subtotal" warning | draw-svg-trace |
| 9 | "Approve it, then send it straight to your spreadsheet, or any tool you connect." | A spreadsheet fills with six real approved rows; the corrected Helios total flashes green; a counter reads "N added, no typing" | row-embed (`SceneSend`, new) |
| 10–11 | "Less typing. Fewer mistakes… InvoiceAI. Invoices in. Checked data out." | Group photo of the real UI pieces; the wordmark stamps on "InvoiceAI"; tagline | outro-group-photo-launch |

Lines 5 and 9 were reworded and re-recorded after an independent review, because the first wording overclaimed ("every detail", "your data goes straight to").

The timeline is computed from the measured voice lengths (`src/timeline.ts`). Beats land on their words: the typo, the fix and the wordmark.

## 5. Deviations kept from v1
These are recorded in git history and the v1 spec:
- The camera follows the scan line linearly.
- The vignette peaks at 0.28 on the light UI.
- The trace hands over to the card's own border.
- The anticipation beat is 0.8 → 1.
- No closing fade: the film ends on the brand.
- Sound: peak-lag compensation for `paper-slide` and `impact-deep-whoosh`; the 1 f AAC offset is assumed, not measured here; only sounds with a recorded licence are used.
