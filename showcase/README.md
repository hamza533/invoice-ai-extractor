# Showcase assets

Portfolio material for InvoiceAI: a ~40 s product film and nine screenshots of the real app.

| Path | What it is |
|---|---|
| `video/out/invoiceai-showcase.mp4` | The film: 1920×1080, 30 fps, H.264 + AAC, about 40 s, sound effects only (no music) |
| `screenshots/01–07-*.png` | Desktop screens at 3840×2160 (2× retina): sign-in, documents, upload, review (flagged field), review (rule error), exports, settings |
| `screenshots/08–09-phone-*.png` | Phone screens at 1170×2532 (390×844 @3×): documents and review |
| `video/SPEC.md` | Brief, visual tokens, shot list, frame timeline and every deliberate deviation |
| `capture/capture.mjs` | Playwright script that took the screenshots and the video textures |

## What the footage shows (honest notes for captions and posts)
- All data is synthetic: the five bundled samples plus eight invoices from the eval set, and a fictional demo user (`alex.morgan@example.com`).
- Extraction ran in **offline mock mode**, because no Azure key is configured. The confidence badges say "Azure" because that's the product's source label; the review header says "Mock extractor (offline test mode)". Real Azure/Gemini numbers come from `eval/` once keys are set.
- Webhook deliveries are real HTTP 200s to a local test receiver. Google Sheets isn't configured in the demo, so the film doesn't claim it.

## Rebuild
Needs Docker only. Everything runs in `mcr.microsoft.com/playwright:v1.65.1-noble`.

1. Start the app with demo data. See the root README; add `EXTRACTION_MODE=mock`, and use the alternate ports if 3000, 8000 or 55432 are taken.
2. Capture. Copy the outputs to `screenshots/`, `video/public/textures/` and `video/src/layout.json`. Run from the repo root:
   ```bash
   docker run --rm --network invoice-ai-extractor_default \
     -e ADMIN_EMAIL=... -e ADMIN_PW=... -e BASE=http://ui:3000 -e OUT=/out \
     -v "$PWD/showcase/capture:/cap" -v invoice-ui-node-modules:/cap/node_modules \
     -v "$PWD/showcase/capture/out:/out" -w /cap \
     mcr.microsoft.com/playwright:v1.65.1-noble node capture.mjs
   ```
3. Render, from `showcase/video`. Run `npm ci` first, through the same `rr.sh` runner. Rendering takes about 6 minutes.
   ```bash
   ./rr.sh 'npx remotion render src/index.ts InvoiceShowcase out/invoiceai-showcase.mp4 --codec=h264 --crf=18 --browser-executable=$BROWSER'
   ```
   Fonts (Inter, JetBrains Mono, Material Symbols) load from Google Fonts at render time.

## Credits and licences
- Motion recipes adapted from the video-shotcraft skill. Rendered with [Remotion](https://www.remotion.dev): it is free for individuals and small teams, but companies may need a licence, so check its terms before commercial use.
- Sound effects: Mixkit (free licence). Each file's source URL is listed in `video/public/audio/ATTRIBUTION.md`. Three library sounds with no traceable source were deliberately not used.
