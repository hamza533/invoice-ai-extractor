// S2 — row-embed (demos/ui-entrance/row-embed/RowEmbed.tsx) on the real documents list.
// Rows drop from the air (perspective translateY(-120·air) rotateX(16°·air)), scale
// 1.06 -> 0.995 then a 4 f press back to 1; slot patch under the flyer vanishes 2 f
// after landing; 2 px accent seam opens from the centre on touchdown (5 f) and fades
// (8 f). Camera pans down while rows land. 13 rows instead of the demo's handful, so
// the cue gap is 7 f (12 f flight kept) to land everything by f106.
import React from 'react';
import { staticFile, useCurrentFrame, Easing } from 'remotion';
import { PageCam, type CamKey } from '../lib/PageCam';
import { ip } from '../lib/motion';
import layout from '../layout.json';
import { C } from '../theme';

export const DOCUMENTS_DURATION = 160;

const PAGE_H = layout.documents.pageH;
const ROWS = layout.documents.rows;
const SRC = 'textures/documents-full.png';
const FLY_EASE = Easing.bezier(0.3, 0, 0.25, 1);

const CAM: CamKey[] = [
  // view stays on the page: 960/zoom + 256 <= cx <= 1920 - 960/zoom
  // Stays at zoom >= 1.16 so the sidebar never enters (view x 260–1916), and starts below
  // the stat cards (cost / timing figures are not for this audience).
  { frame: 0, cx: 1088, cy: 790, zoom: 1.16 },
  { frame: 110, cx: 1088, cy: 900, zoom: 1.16 },
  { frame: 400, cx: 1088, cy: 900, zoom: 1.16 },
];

export const SceneDocuments: React.FC = () => {
  const frame = useCurrentFrame();
  const srcUrl = staticFile(SRC);

  return (
    <PageCam src={SRC} pageH={PAGE_H} keys={CAM} ease={Easing.bezier(0.33, 0, 0.3, 1)}>
      {/* The app's sidebar is viewport-fixed, so the full-page capture stops it at
          y=1080. Continue its column (white + right border) for the lower page. */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 1079,
          width: 256,
          height: PAGE_H - 1079,
          background: '#ffffff',
          borderRight: '1px solid #e3e5f0',
          boxSizing: 'border-box',
        }}
      />
      {ROWS.map((r, i) => {
        const cue = 10 + i * 7;
        const land = cue + 12;
        const patchOpacity = ip(frame, [land, land + 2], [1, 0]);

        let flyer: React.ReactNode = null;
        if (frame >= cue && frame < cue + 16) {
          const p = ip(frame, [cue, cue + 12], [0, 1], FLY_EASE);
          const appear = ip(frame, [cue, cue + 3], [0, 1]);
          const scale =
            frame < land ? 1.06 - 0.065 * p : ip(frame, [land, land + 4], [0.995, 1], Easing.out(Easing.quad));
          const air = 1 - p;
          flyer = (
            <div
              style={{
                position: 'absolute',
                left: r.x,
                top: r.y,
                width: r.w,
                height: r.h,
                borderRadius: 8,
                backgroundColor: '#fff',
                backgroundImage: `url(${srcUrl})`,
                backgroundSize: `1920px ${PAGE_H}px`,
                backgroundPosition: `-${r.x}px -${r.y}px`,
                opacity: appear,
                transform: `perspective(900px) translateY(${-120 * air}px) rotateX(${16 * air}deg) scale(${scale})`,
                boxShadow: `0 ${30 * air}px ${60 * air}px rgba(19,27,46,${0.2 * air}), 0 ${8 * air}px ${16 * air}px rgba(19,27,46,${0.1 * air})`,
                zIndex: 3,
              }}
            />
          );
        }

        let seam: React.ReactNode = null;
        if (frame >= land && frame < land + 8) {
          const spread = ip(frame, [land, land + 5], [0, 1], Easing.out(Easing.cubic));
          const seamOpacity = ip(frame, [land, land + 2, land + 8], [1, 1, 0]);
          const seamW = r.w * spread;
          seam = (
            <div
              style={{
                position: 'absolute',
                left: r.x + (r.w - seamW) / 2,
                top: r.y + r.h - 2,
                width: seamW,
                height: 2,
                background: C.primary,
                boxShadow: '0 0 6px rgba(37,99,235,0.4)',
                opacity: seamOpacity,
                zIndex: 2, // under the next flying row (zIndex 3)
              }}
            />
          );
        }

        return (
          <React.Fragment key={i}>
            {patchOpacity > 0 ? (
              <div
                style={{
                  position: 'absolute',
                  left: r.x,
                  top: r.y,
                  width: r.w,
                  height: r.h,
                  background: '#ffffff',
                  opacity: patchOpacity,
                  zIndex: 1,
                }}
              />
            ) : null}
            {flyer}
            {seam}
          </React.Fragment>
        );
      })}
    </PageCam>
  );
};
