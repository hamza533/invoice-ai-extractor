# Showcase assets

Portfolio material for InvoiceAI: a narrated product film of about 63 seconds and nine screenshots of the real app.

| Path | What it is |
|---|---|
| `video/out/invoiceai-showcase.mp4` | The film: 1920×1080, 30 fps, H.264 + AAC, about 63 s. It has an English voice-over with matching subtitles, so it also works muted. No music. |
| [`portfolio/`](portfolio/README.md) | **The final portfolio package, unzipped:** the film, a thumbnail, the nine screenshots and a README with a suggested project description. Browse or download it straight from GitHub. |
| `InvoiceAI-portfolio.zip` | The same package as one zip (root folder `InvoiceAI-portfolio/`). It stays local and is not committed; rebuild it from `portfolio/` whenever the screenshots change. |
| `screenshots/01–07-*.png` | Desktop screens at 3840×2160 (2× retina): sign-in, documents, upload, review (flagged field), review (rule error), exports, settings |
| `screenshots/08–09-phone-*.png` | Phone screens at 1170×2532 (390×844 @3×): documents and review |
| `video/SPEC.md` | Brief, decisions, shot list and the deliberate deviations |
| `video/vo/` | Voice-over script (`script.json`) and the script that records it (`generate_vo.py`) |
| `capture/capture.mjs` | Playwright script that took the screenshots and the video textures |

## What the footage shows (honest notes for captions and posts)
- All data is synthetic: the five bundled samples plus eight invoices from the eval set, and a fictional demo user (`alex.morgan@example.com`).
- Extraction ran with **real Azure Document Intelligence and Gemini**. The flagged field is a real low-confidence read: Azure read the Helios customer as "Dental Group" at 36%. The fix shown is a real correction saved through the app.
- The film is for a non-technical audience. It covers a few technical labels (model name, confidence chips, threshold) with the surface they sit on. Nothing on screen is replaced or invented.
- Webhook deliveries are real HTTP 200s to a local test receiver. Google Sheets isn't configured in the demo, so the film says "your spreadsheet, or any tool you connect" and shows a CSV-style sheet.

## Rebuild
Needs Docker only. Capture and render run in `mcr.microsoft.com/playwright:v1.65.1-noble`.

1. Start the app with real keys in `.env` and the demo data. See the root README; use the alternate ports if 3000, 8000 or 55432 are taken.
2. Capture. Copy the outputs to `screenshots/`, `video/public/textures/` and `video/src/layout.json`. The script saves the Helios correction, so the "before" shots can only be taken once per fresh database. Run from the repo root:
   ```bash
   docker run --rm --network invoice-ai-extractor_default \
     -e ADMIN_EMAIL=... -e ADMIN_PW=... -e BASE=http://ui:3000 -e OUT=/out \
     -v "$PWD/showcase/capture:/cap" -v invoice-ui-node-modules:/cap/node_modules \
     -v "$PWD/showcase/capture/out:/out" -w /cap \
     mcr.microsoft.com/playwright:v1.65.1-noble node capture.mjs
   ```
3. Voice-over. This step is optional, because the recorded lines are already in `video/public/vo/`. It uses `GEMINI_API_KEY` from the running API container, and only the script text is sent. With `VO_REUSE=1`, it re-splits a saved `take.wav` without a new request. Run from the repo root:
   ```bash
   docker compose cp showcase/video/vo/script.json api:/tmp/script.json
   docker compose exec -T api python - < showcase/video/vo/generate_vo.py
   docker compose cp api:/tmp/vo/. showcase/video/public/vo/
   ```
4. Render, from `showcase/video`. Run `npm ci` first, through the same `rr.sh` runner. Rendering takes about 8 minutes.
   ```bash
   ./rr.sh 'npx remotion render src/index.ts InvoiceShowcase out/invoiceai-showcase.mp4 --codec=h264 --crf=18 --browser-executable=$BROWSER'
   ```
   Fonts (Inter, JetBrains Mono, Material Symbols) load from Google Fonts at render time.

## Credits and licences
- Voice-over: Google Gemini text-to-speech (`gemini-3.1-flash-tts-preview`, voice "Sulafat").
- Motion recipes adapted from the video-shotcraft skill. Rendered with [Remotion](https://www.remotion.dev): it is free for individuals and small teams, but companies may need a licence, so check its terms before commercial use.
- Sound effects: Mixkit (free licence). Each file's source URL is listed in `video/public/audio/ATTRIBUTION.md`. Library sounds with no traceable source were deliberately not used.
