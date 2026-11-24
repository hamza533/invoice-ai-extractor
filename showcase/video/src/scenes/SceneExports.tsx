// S7 — list-stack-press (demos/ui-entrance/list-stack-press/ListStackPress.tsx) on the
// real Exports page. Kept: 6 f anticipation on the counter (scale 0.96->1, opacity 0.3->1)
// before the first arrival; items rise 600 px with alternating ±2° tilt, scale 1.06->1,
// 22 f on bezier(0.45,0.05,0.25,1.12); every later arrival presses the settled stack 6 px
// and releases over 8 f; a secondary highlight grows 2–4 f after landing; one glaze sweep
// over the whole stack at the end; odometer counter (continuous position, 8 f per step <
// the 10 f cue gap, last step settles before the hold). Straight-on camera that follows
// the stack. Adapted: the items are the real export-history rows; the odometers roll
// IN PLACE inside the page's own "Total exports" and "Sent" stat cards (page space),
// matching their Inter 700 30 px numerals, instead of a floating screen counter.
import React from 'react';
import { AbsoluteFill, Easing, staticFile, useCurrentFrame } from 'remotion';
import { PageCam, type CamKey } from '../lib/PageCam';
import { ip } from '../lib/motion';
import layout from '../layout.json';
import { C, INTER } from '../theme';

export const EXPORTS_DURATION = 140;

const PAGE_H = layout.exports.pageH;
const ROWS = layout.exports.rows;
const TABLE = layout.exports.table;
const SRC = 'textures/exports-full.png';
const CUES = [6, 16, 26, 36, 46, 56];
const DUR = 22;
const FLY_EASE = Easing.bezier(0.45, 0.05, 0.25, 1.12);
const TILTS = [2, -2, 2, -2, 2, -2];
const ROLL_DUR = 8;
const STAT_NUMS = [
  { x: 296, y: 422 }, // Total exports
  { x: 704, y: 422 }, // Sent
];

// Opens on the stat cards (both odometers in frame for the anticipation beat), then
// follows the stack down to a framing where the full page width fits (zoom 1.18:
// x 270–1898, y 163–1078) and holds still.
const CAM: CamKey[] = [
  { frame: 0, cx: 1000, cy: 480, zoom: 1.3 },
  { frame: 12, cx: 1000, cy: 500, zoom: 1.28 },
  { frame: 60, cx: 1084, cy: 620, zoom: 1.18 },
  { frame: 140, cx: 1084, cy: 620, zoom: 1.18 },
];

const DIGITS = '0123456789';
const LINE_H = 38;
const DigitRoll: React.FC<{ pos: number }> = ({ pos }) => (
  <span style={{ display: 'inline-flex', overflow: 'hidden', height: LINE_H }}>
    <span style={{ display: 'block', transform: `translateY(${-pos * LINE_H}px)` }}>
      {DIGITS.split('').map((d, j) => (
        <span
          key={j}
          style={{
            display: 'block',
            fontFamily: INTER,
            fontWeight: 700,
            fontSize: 30,
            lineHeight: `${LINE_H}px`,
            letterSpacing: '-0.75px',
            color: C.ink,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {d}
        </span>
      ))}
    </span>
  </span>
);

export const SceneExports: React.FC = () => {
  const frame = useCurrentFrame();
  const srcUrl = staticFile(SRC);

  let rollPos = 0;
  for (const c of CUES) {
    rollPos += ip(frame, [c + DUR, c + DUR + ROLL_DUR], [0, 1], Easing.bezier(0.25, 0.8, 0.25, 1));
  }
  // Anticipation must clear the visible threshold (card pitfall): 0.96->1 read as
  // nothing on a 30 px numeral, so it is 0.8->1 and 0.15->1 here.
  const antT = ip(frame, [0, 6], [0, 1], Easing.out(Easing.quad));
  const counterScale = 0.8 + 0.2 * antT;
  const counterOpacity = 0.15 + 0.85 * antT;

  const stackPress = (settledIndex: number) => {
    let press = 0;
    for (let j = settledIndex + 1; j < CUES.length; j++) {
      const cue = CUES[j];
      press = Math.max(press, ip(frame, [cue, cue + 4, cue + 8], [0, 6, 0]));
    }
    return press;
  };

  const glazeX = ip(frame, [86, 100], [-500, TABLE.w + 500], Easing.bezier(0.45, 0, 0.35, 1));
  const glazeVis = ip(frame, [85, 90, 96, 99], [0, 1, 1, 0]);

  return (
    <AbsoluteFill>
      <PageCam src={SRC} pageH={PAGE_H} keys={CAM} ease={Easing.bezier(0.33, 0, 0.25, 1)}>
        {/* odometers in the page's own stat cards */}
        {STAT_NUMS.map((n, i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: n.x - 4,
              top: n.y,
              width: 40,
              height: LINE_H,
              background: '#ffffff',
              paddingLeft: 4,
              opacity: counterOpacity,
              transform: `scale(${counterScale})`,
              transformOrigin: 'left center',
            }}
          >
            <DigitRoll pos={rollPos} />
          </div>
        ))}

        {/* empty slots until each row lands */}
        {ROWS.map((r, i) => (
          <div
            key={`slot-${i}`}
            style={{
              position: 'absolute',
              left: r.x,
              top: r.y,
              width: r.w,
              height: r.h,
              background: '#ffffff',
              opacity: frame >= CUES[i] + DUR - 2 ? 0 : 1,
            }}
          />
        ))}

        {ROWS.map((r, i) => {
          const cue = CUES[i];
          const t = ip(frame, [cue, cue + DUR], [0, 1], FLY_EASE);
          if (t <= 0) return null;
          const settled = t >= 0.999;
          const dy = 600 * (1 - t) + (settled ? stackPress(i) : 0);
          const rot = TILTS[i] * (1 - t);
          const scale = 1.06 - 0.06 * t;
          const shadow = settled
            ? '0 1px 3px rgba(19,27,46,.06)'
            : `0 32px 64px rgba(19,27,46,${0.2 * (1 - t) + 0.06})`;
          const hlStart = cue + DUR + 3;
          const hlGrow = ip(frame, [hlStart, hlStart + 7], [0, 1], Easing.bezier(0.3, 0, 0.2, 1));
          const hlFade = ip(frame, [hlStart + 7, hlStart + 12], [1, 0]);
          return (
            <div
              key={`row-${i}`}
              style={{
                position: 'absolute',
                left: r.x,
                top: r.y,
                width: r.w,
                height: r.h,
                transform: `translateY(${dy}px) rotate(${rot}deg) scale(${scale})`,
                transformOrigin: 'center center',
                boxShadow: shadow,
                borderRadius: 6,
                backgroundColor: '#fff',
                backgroundImage: `url(${srcUrl})`,
                backgroundSize: `1920px ${PAGE_H}px`,
                backgroundPosition: `-${r.x}px -${r.y}px`,
                overflow: 'hidden',
              }}
            >
              {hlGrow > 0 && hlFade > 0 ? (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    bottom: 0,
                    width: `${hlGrow * 40}%`,
                    background: 'rgba(16,185,129,0.10)',
                    borderRight: `2px solid ${C.emerald}`,
                    opacity: hlFade,
                  }}
                />
              ) : null}
            </div>
          );
        })}

        {/* single glaze over the whole stack, clipped to the table */}
        <div
          style={{
            position: 'absolute',
            left: TABLE.x,
            top: TABLE.y,
            width: TABLE.w,
            height: TABLE.h,
            overflow: 'hidden',
            borderRadius: 12,
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              position: 'absolute',
              top: -80,
              height: TABLE.h + 160,
              left: glazeX,
              width: 320,
              transform: 'rotate(14deg)',
              opacity: glazeVis * 0.55,
              background:
                'linear-gradient(90deg, transparent, rgba(219,225,255,0.85) 45%, rgba(219,225,255,0.85) 55%, transparent)',
              mixBlendMode: 'multiply',
            }}
          />
        </div>
      </PageCam>
    </AbsoluteFill>
  );
};
