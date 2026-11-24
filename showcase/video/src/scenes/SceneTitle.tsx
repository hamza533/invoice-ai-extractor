// S4 — marker-underline-title (demos/typography/marker-underline-title/MarkerUnderlineTitle.tsx).
// Kept: title block rises 36 px over 22 f (outCubic, opacity *1.6), marker drawn 32->42 f
// (10 f, ease-out 2.2) left->right through a clip rect; stroke built from a tilted
// (left-low, right-high) centre line with width swelling mid-stroke and rough edges.
// Re-skinned: Inter 700, product ink, marker in the app's flag amber; the stroke is
// stretched to the measured word width.
import React, { useId } from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { ip, mulberry32 } from '../lib/motion';
import { C, INTER } from '../theme';

export const TITLE_DURATION = 80;

const buildStroke = (len: number, seed: number) => {
  const rand = mulberry32(seed);
  const N = 40;
  const top: string[] = [];
  const bot: string[] = [];
  const wob = Array.from({ length: N + 1 }, () => rand() - 0.5);
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const x = t * len;
    const mid = 19 - t * 9 + Math.sin(t * Math.PI * 1.6 + 0.4) * 2.6 + wob[i] * 1.6;
    const wBase = 14 + Math.sin(t * Math.PI) * 6 - Math.max(0, t - 0.86) * 46;
    const w = Math.max(2.2, wBase + wob[i] * 3);
    top.push(`${x.toFixed(1)},${(mid - w / 2).toFixed(1)}`);
    bot.push(`${x.toFixed(1)},${(mid + w / 2).toFixed(1)}`);
  }
  return `M${top.join('L')}L${bot.reverse().join('L')}Z`;
};

const LEN = 384; // width of italic "unsure" at 112 px Inter 700 + tail (measured on v2)

export const SceneTitle: React.FC = () => {
  const frame = useCurrentFrame();
  const revealId = `reveal-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  const enter = ip(frame, [0, 22], [0, 1]);
  const eo = 1 - Math.pow(1 - enter, 3);
  const titleY = (1 - eo) * 36;
  const titleOp = Math.min(1, enter * 1.6);

  const draw = ip(frame, [32, 42], [0, 1]);
  const drawE = 1 - Math.pow(1 - draw, 2.2);
  const path = buildStroke(LEN, 77);

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(1400px 800px at 50% 45%, #ffffff 0%, ${C.bg} 60%, #eef0ff 100%)`,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        style={{
          opacity: titleOp,
          transform: `translateY(${titleY}px)`,
          fontFamily: INTER,
          fontWeight: 700,
          fontSize: 112,
          color: C.ink,
          textAlign: 'center',
          lineHeight: 1.14,
          letterSpacing: '-0.03em',
        }}
      >
        <div>Review only what</div>
        <div>
          the AI is{' '}
          <span
            style={{ fontStyle: 'italic', position: 'relative', display: 'inline-block', marginRight: '0.1em' }}
          >
            <svg
              width={LEN}
              height={44}
              viewBox={`0 0 ${LEN} 44`}
              style={{ position: 'absolute', left: -10, bottom: -18, overflow: 'visible' }}
            >
              <defs>
                <clipPath id={revealId}>
                  <rect x={0} y={-20} width={drawE * (LEN + 6)} height={60} />
                </clipPath>
              </defs>
              {draw > 0 && <path d={path} fill={C.amber} clipPath={`url(#${revealId})`} />}
            </svg>
            <span style={{ position: 'relative' }}>unsure</span>
          </span>{' '}
          about.
        </div>
      </div>
    </AbsoluteFill>
  );
};
