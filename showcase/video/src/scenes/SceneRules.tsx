// S6 — draw-svg-trace (demos/ui-entrance/draw-svg-trace/DrawSvgTrace.tsx) on the real
// Acme review page. Kept: empty hold 0-8, outline drawn 8->48 (40 f, inOut cubic) with
// pathLength=1, a 0.045 pen-head dash riding the tip, closure flash 48-50 up / 50-56 down
// (darker + 4->8 px, no glow on a light page), content fades in 48-56, trace hands over
// to the element's own border 54-64, then a true still >= 35 f. Adapted: the subject is
// the "Line items != subtotal" issue card (texture under a patch until the outline
// closes), pen in the app's error rose, page-space so it lives with the camera.
import React from 'react';
import { AbsoluteFill, Easing, useCurrentFrame } from 'remotion';
import { HideModelLabel } from '../lib/HideModelLabel';
import { PageCam, type CamKey } from '../lib/PageCam';
import { ip } from '../lib/motion';
import layout from '../layout.json';
import { C } from '../theme';

export const RULES_DURATION = 150;

const PAGE_H = layout.reviewAcme.pageH;
const CARD = layout.reviewAcme.issues[0];
// The trace follows the card's real outline (rounded-lg = 8 px) so the hand-over to the
// card's own border (in the texture) is seamless — no second ring is left behind.
const PAD = 1;
const X = CARD.x - PAD;
const Y = CARD.y - PAD;
const W = CARD.w + PAD * 2;
const H = CARD.h + PAD * 2;
const RX = 8;
// right pane = surface-container-low (#f2f3ff) at 30 % over the page (#faf8ff)
const PANEL = '#f8f7ff';
const PEN = 0.045;
const ROSE_DEEP = '#9f1239';

const CAM: CamKey[] = [
  // pushes in on the warning so its title reads at ~40 px (Q11); right edge stays on the page
  { frame: 0, cx: 1355, cy: 330, zoom: 1.7 },
  { frame: 64, cx: 1415, cy: 300, zoom: 1.9 },
  { frame: 400, cx: 1415, cy: 300, zoom: 1.9 },
];

export const SceneRules: React.FC = () => {
  const frame = useCurrentFrame();
  const p = ip(frame, [8, 48], [0, 1], Easing.inOut(Easing.cubic));
  const flash = frame < 50 ? ip(frame, [48, 50], [0, 1]) : ip(frame, [50, 56], [1, 0], Easing.out(Easing.quad));
  const strokeW = 4 + flash * 4;
  const strokeColor = flash > 0.5 ? ROSE_DEEP : C.rose;
  const contentOp = ip(frame, [48, 56], [0, 1], Easing.out(Easing.quad));
  const traceOp = ip(frame, [54, 64], [1, 0]); // hands over to the card's own border
  const penOp = p > 0.02 && p < 0.985 ? 1 : 0;

  return (
    <AbsoluteFill>
      <PageCam src="textures/review-acme.png" pageH={PAGE_H} keys={CAM} ease={Easing.bezier(0.33, 0, 0.2, 1)}>
        <HideModelLabel page="acme" />
        {/* the card is "not drawn yet": page background over it until the outline closes */}
        <div
          style={{
            position: 'absolute',
            left: X,
            top: Y,
            width: W,
            height: H,
            background: PANEL,
            opacity: 1 - contentOp,
          }}
        />
        {traceOp > 0.001 && (
          <svg width={W} height={H} style={{ position: 'absolute', left: X, top: Y, overflow: 'visible', opacity: traceOp }}>
            <rect
              x={1}
              y={1}
              width={W - 2}
              height={H - 2}
              rx={RX}
              fill="none"
              stroke={strokeColor}
              strokeWidth={strokeW}
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset={1 - p}
              strokeLinecap="round"
            />
            {penOp > 0 && (
              <rect
                x={1}
                y={1}
                width={W - 2}
                height={H - 2}
                rx={RX}
                fill="none"
                stroke={C.rose}
                strokeWidth={7}
                pathLength={1}
                strokeDasharray={`${PEN} ${1 - PEN}`}
                strokeDashoffset={PEN - p}
                strokeLinecap="round"
              />
            )}
          </svg>
        )}
      </PageCam>
    </AbsoluteFill>
  );
};
