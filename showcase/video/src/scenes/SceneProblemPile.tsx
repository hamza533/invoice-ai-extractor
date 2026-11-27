// P1 — "a pile of invoices": real invoice pages from the demo data drop onto a desk pile.
// Motion grammar from deck-deal-flyin / card-stack: a physical metaphor with accelerating
// cadence (R2: gaps shrink 16 f -> 4 f), landing overshoot (y1 > 1), shadows that tighten
// as each page lands, every new page nudging the pile; 0.5 s rest at the end. Slow push-in.
import React from 'react';
import { AbsoluteFill, Easing, Img, staticFile, useCurrentFrame } from 'remotion';
import { ip, mulberry32 } from '../lib/motion';
import { C } from '../theme';

const N = 12;
const W = 360;
const H = Math.round(W * 1.414);
export const DROP = 13;
const LAND_EASE = Easing.bezier(0.3, 1.25, 0.5, 1);

// accelerating cadence: gaps 16 f -> 4 f
export const PILE_CUES = (() => {
  const out: number[] = [];
  let f = 6;
  for (let i = 0; i < N; i++) {
    out.push(Math.round(f));
    f += 16 - (12 * i) / (N - 1);
  }
  return out;
})();
export const PILE_LAST_LAND = PILE_CUES[N - 1] + DROP;

const rand = mulberry32(42);
const PAGES = Array.from({ length: N }, (_, i) => ({
  file: `textures/invoices/inv${String((i % 13) + 1).padStart(2, '0')}.png`,
  x: 960 + (rand() - 0.5) * 780,
  y: 500 + (rand() - 0.5) * 120,
  rot: (rand() - 0.5) * 24,
  fromX: (rand() - 0.5) * 500,
}));

export const SceneProblemPile: React.FC = () => {
  const frame = useCurrentFrame();
  const push = ip(frame, [0, 200], [1, 1.07], Easing.bezier(0.3, 0, 0.6, 1));

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(1500px 900px at 50% 55%, #ffffff 0%, ${C.bg} 50%, #e9ecfb 100%)`,
        overflow: 'hidden',
      }}
    >
      <AbsoluteFill style={{ transform: `scale(${push})`, transformOrigin: '50% 55%' }}>
        {/* soft contact shadow under the pile, grows with it */}
        <div
          style={{
            position: 'absolute',
            left: 960 - 380,
            top: 560 + H / 2 - 40,
            width: 760,
            height: 90,
            borderRadius: '50%',
            background: 'radial-gradient(closest-side, rgba(19,27,46,0.22), transparent)',
            filter: 'blur(14px)',
            opacity: ip(frame, [PILE_CUES[0], PILE_CUES[N - 1] + DROP], [0.3, 1]),
          }}
        />
        {PAGES.map((p, i) => {
          const cue = PILE_CUES[i];
          if (frame < cue) return null;
          const t = ip(frame, [cue, cue + DROP], [0, 1], LAND_EASE);
          const air = Math.max(0, 1 - t);
          // later pages nudge the pile: a 3 px dip that springs back over 6 f
          let nudge = 0;
          for (let j = i + 1; j < N; j++) {
            const land = PILE_CUES[j] + DROP;
            nudge = Math.max(nudge, ip(frame, [land - 1, land + 2, land + 6], [0, 3, 0]));
          }
          const settled = frame >= cue + DROP;
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: p.x - W / 2,
                top: p.y - H / 2,
                width: W,
                height: H,
                transform: `translate(${p.fromX * air}px, ${-1000 * air + (settled ? nudge : 0)}px) rotate(${p.rot + 14 * air}deg) scale(${1 + 0.06 * air})`,
                boxShadow: `0 ${4 + 40 * air}px ${14 + 60 * air}px rgba(19,27,46,${0.16 + 0.1 * air})`,
                borderRadius: 4,
                overflow: 'hidden',
                background: '#fff',
              }}
            >
              <Img src={staticFile(p.file)} style={{ width: '100%', height: '100%', display: 'block' }} />
            </div>
          );
        })}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
