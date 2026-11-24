// S3 — scanline-annotate-focus (demos/effects/scanline-annotate-focus/ScanlineAnnotateFocus.tsx)
// on the real review page. Kept from the demo: linear (no-ease) scan over t 0.06->0.66,
// trigger when the line passes a target's BOTTOM edge with a >= 0.05 gap, viewfinder of 4
// L-corners collapsing 1.75x -> 1 on outBack (0.13), confirm flash 0.04->0.22, label
// after the frame settles (+0.05, 0.11 outCubic, y 4->0), live counter from `fired`.
// Adapted: page space inside PageCam (camera follows the line, then pulls back to show
// the extracted-data panel); light page, so corners are brand blue / flag amber and
// labels use the product's own bbox tooltip style (slate pill, mono, tone dot).
import React from 'react';
import { AbsoluteFill, Easing, useCurrentFrame } from 'remotion';
import { PageCam, type CamKey } from '../lib/PageCam';
import { E, ip, lerp, seg } from '../lib/motion';
import layout from '../layout.json';
import { C, MONO } from '../theme';

export const SCAN_DURATION = 180;
const SCAN_T = 137; // the demo's 138-frame map for the scan itself

const PAGE_H = layout.reviewNorthwind.pageH;
const CANVAS = layout.reviewNorthwind.canvas;
const Y0 = 228;
const Y1 = 760;

type Tone = 'ok' | 'low';
// Label placement: labels sit in empty paper so none crosses another box.
type Target = {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  tone: Tone;
  at?: 'above' | 'left' | 'below' | 'inside';
  ft: number;
};

const TARGETS: Target[] = (() => {
  const ts: Target[] = [
    { x: 348, y: 255, w: 648, h: 113, label: 'Vendor · 66%', tone: 'low', at: 'inside', ft: 0 },
    { x: 346, y: 404, w: 190, h: 52, label: 'Customer · 73%', tone: 'low', at: 'below', ft: 0 },
    { x: 846, y: 392, w: 156, h: 116, label: 'Invoice # · dates · 91%', tone: 'ok', at: 'left', ft: 0 },
    { x: 348, y: 531, w: 650, h: 86, label: 'Line items · 2 rows · 93%', tone: 'ok', at: 'below', ft: 0 },
    { x: 720, y: 632, w: 280, h: 108, label: 'Total · 581.02 USD · 95%', tone: 'ok', at: 'below', ft: 0 },
  ];
  const rawT = (tg: Target) => 0.06 + ((tg.y + tg.h - Y0) / (Y1 - Y0)) * 0.6;
  let prev = -1;
  for (const tg of [...ts].sort((a, b) => a.y + a.h - (b.y + b.h))) {
    tg.ft = Math.max(rawT(tg), prev + 0.05);
    prev = tg.ft;
  }
  return ts;
})();

/** Frames (shot-relative) where each viewfinder starts locking — used by the SFX table. */
export const SCAN_LOCK_FRAMES = TARGETS.map((tg) => Math.round(tg.ft * SCAN_T)).sort((a, b) => a - b);

const ARM = 18; // page px (36 px on screen at zoom 2)
const STROKE = 3;

// The scan line itself must move with zero easing (card), so while it runs the camera
// follows LINEARLY (PageCam gets a linear ease). Only the pull-back is eased, baked into
// dense keys so the scan segment stays linear.
const PULL_EASE = Easing.bezier(0.33, 0, 0.2, 1);
const pullKeys: CamKey[] = Array.from({ length: 15 }, (_, i) => {
  const f = 104 + i * 2;
  const p = PULL_EASE((f - 104) / 28);
  return { frame: f, cx: lerp(p, 672, 960), cy: lerp(p, 610, 540), zoom: lerp(p, 2.0, 1.0) };
});
const CAM: CamKey[] = [
  { frame: 0, cx: 672, cy: 420, zoom: 2.0 },
  { frame: 92, cx: 672, cy: 610, zoom: 2.0 },
  ...pullKeys,
  { frame: 180, cx: 960, cy: 540, zoom: 1.0 },
];

export const SceneScan: React.FC = () => {
  const frame = useCurrentFrame();
  const t = Math.min(1, frame / SCAN_T);

  const lineY = lerp(seg(t, 0.06, 0.66), Y0, Y1);
  const lineOpacity = seg(t, 0.04, 0.09) * (1 - seg(t, 0.66, 0.71));
  const fired = TARGETS.reduce((n, tg) => n + (seg(t, tg.ft, tg.ft + 0.11, E.outCubic) > 0 ? 1 : 0), 0);
  const done = seg(t, 0.66, 0.7); // result beat right after the last lock (f90–96)
  // labels are read at zoom 2; they fade before the pull-back shrinks them below 32 px
  const labelsOut = ip(frame, [100, 110], [1, 0]);
  // status sits where the caption will be; it holds the result, then hands over at f114–120
  const statusIn = seg(t, 0.03, 0.08) * ip(frame, [114, 120], [1, 0]);

  return (
    <AbsoluteFill>
      <PageCam src="textures/review-northwind.png" pageH={PAGE_H} keys={CAM} ease={(x) => x}>
        {TARGETS.map((tg, i) => {
          const a = seg(t, tg.ft, tg.ft + 0.11, E.outCubic);
          const s = lerp(E.outBack(seg(t, tg.ft, tg.ft + 0.13)), 1.75, 1);
          const fillO = 0.1 * seg(t, tg.ft + 0.04, tg.ft + 0.09) * (1 - seg(t, tg.ft + 0.09, tg.ft + 0.22));
          const la = seg(t, tg.ft + 0.05, tg.ft + 0.16, E.outCubic) * labelsOut;
          const col = tg.tone === 'low' ? C.amber : C.primary;
          const border = `${STROKE}px solid ${col}`;
          const corners: React.CSSProperties[] = [
            { left: -STROKE, top: -STROKE, borderTop: border, borderLeft: border },
            { right: -STROKE, top: -STROKE, borderTop: border, borderRight: border },
            { left: -STROKE, bottom: -STROKE, borderBottom: border, borderLeft: border },
            { right: -STROKE, bottom: -STROKE, borderBottom: border, borderRight: border },
          ];
          return (
            <React.Fragment key={i}>
              <div
                style={{
                  position: 'absolute',
                  left: tg.x - 6,
                  top: tg.y - 6,
                  width: tg.w + 12,
                  height: tg.h + 12,
                  opacity: Math.min(1, a * 1.6),
                  transform: `scale(${a > 0 ? s : 1.75})`,
                  zIndex: 5,
                }}
              >
                {corners.map((c, k) => (
                  <div key={k} style={{ position: 'absolute', width: ARM, height: ARM, ...c }} />
                ))}
                <div style={{ position: 'absolute', inset: 0, borderRadius: 3, background: col, opacity: fillO }} />
              </div>
              <div
                style={{
                  position: 'absolute',
                  ...(tg.at === 'left'
                    ? { right: 1920 - (tg.x - 16), top: tg.y + 4 }
                    : tg.at === 'below'
                      ? { left: tg.x - 6, top: tg.y + tg.h + 12 }
                      : tg.at === 'inside'
                        ? { right: 1920 - (tg.x + tg.w - 12), top: tg.y + 12 }
                        : { left: tg.x - 6, top: tg.y - 6 - 30 }),
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  padding: '3px 9px',
                  borderRadius: 5,
                  background: C.slate900,
                  color: '#fff',
                  font: `500 17px ${MONO}`,
                  letterSpacing: '-0.01em',
                  whiteSpace: 'nowrap',
                  boxShadow: '0 4px 10px rgba(15,23,42,0.25)',
                  opacity: la,
                  transform: `translateY(${lerp(la, 4, 0)}px)`,
                  zIndex: 6,
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    background: tg.tone === 'low' ? C.amber : C.emerald,
                  }}
                />
                {tg.label}
              </div>
            </React.Fragment>
          );
        })}

        {/* scan line: gradient trail + bright core, clipped to the invoice canvas */}
        <div
          style={{
            position: 'absolute',
            left: CANVAS.x,
            width: CANVAS.w,
            top: lineY - 40,
            height: 40,
            opacity: lineOpacity,
            background:
              'linear-gradient(180deg, transparent, rgba(37,99,235,0.08) 55%, rgba(37,99,235,0.03) 96%, transparent)',
            zIndex: 7,
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: 2,
              background: 'rgba(37,99,235,0.95)',
              boxShadow: '0 0 7px rgba(37,99,235,0.8), 0 0 18px rgba(37,99,235,0.35)',
            }}
          />
        </div>
      </PageCam>

      {/* status line: live count -> result */}
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'flex-end', pointerEvents: 'none' }}>
        <div
          style={{
            marginBottom: 76,
            padding: '12px 28px',
            borderRadius: 999,
            background: 'rgba(255,255,255,0.94)',
            border: `1px solid ${C.outline}`,
            boxShadow: '0 10px 30px rgba(19,27,46,0.12)',
            font: `600 32px ${MONO}`,
            letterSpacing: '0.08em',
            color: done >= 1 ? C.primary : C.muted,
            opacity: statusIn,
            whiteSpace: 'nowrap',
          }}
        >
          {done >= 1 ? (
            <>
              14 FIELDS · <span style={{ color: '#b45309' }}>2 NEED REVIEW</span>
            </>
          ) : (
            `EXTRACTING · 0${fired}/0${TARGETS.length}`
          )}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
