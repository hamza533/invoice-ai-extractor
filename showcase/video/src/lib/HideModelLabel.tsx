// The film is for a non-technical audience. A few review-screen labels are technical
// ("Model: Azure Document Intelligence …", per-field confidence chips like "93% Azure",
// "14 fields · threshold 80%"), so they are covered with the surface they sit on, in page
// space inside PageCam. Nothing is replaced or invented: the fields, their values, flag
// icons and amber/red outlines stay exactly as the app draws them.
// Positions were measured on the running app (Playwright, 1920x1080, Fit width).
import React from 'react';

type Rect = [number, number, number, number, string?];

const CARD = '#ffffff'; // field card and toolbar
const PANEL = '#f8f7ff'; // right pane: surface-container-low at 30 % over the page

// confidence chips: two columns (right edges 1496 and 1880), one per field row
const chips = (firstRowY: number): Rect[] =>
  Array.from({ length: 7 }, (_, i) => firstRowY + i * 74).flatMap((y) => [
    [1404, y - 1, 94, 24] as Rect,
    [1788, y - 1, 94, 24] as Rect,
  ]);

const PAGES: Record<'northwind' | 'helios' | 'acme', Rect[]> = {
  northwind: [[1440, 130, 470, 34], ...chips(289), [1700, 248, 185, 20]],
  helios: [[1440, 130, 470, 34], ...chips(289), [1700, 248, 185, 20]],
  acme: [[1440, 130, 470, 34], ...chips(361), [1700, 320, 185, 20]],
};

export const HideModelLabel: React.FC<{ page: keyof typeof PAGES }> = ({ page }) => (
  <>
    {PAGES[page].map(([x, y, w, h, bg], i) => (
      <div key={i} style={{ position: 'absolute', left: x, top: y, width: w, height: h, background: bg ?? CARD }} />
    ))}
  </>
);
