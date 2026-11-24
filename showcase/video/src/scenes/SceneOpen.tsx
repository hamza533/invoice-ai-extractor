// S1 — blur-slide (demos/typography/blur-slide/BlurSlide.tsx), re-skinned.
// Words: y dy->0 + blur->0 + opacity, all on ONE shared p (card rule), outCubic,
// 3–4 f word stagger. The demo is tuned in a 480-wide design space at 4x; here
// the same ratios are scaled to the 96 px headline (k = 96/34).
// Timing keeps the demo's 114-frame map (t = frame/113), then holds >= 30 f.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { E, lerp, seg } from '../lib/motion';
import { C, INTER, LogoMark } from '../theme';

export const OPEN_DURATION = 140;

const K = 96 / 34;
const TITLE = ['Invoices', 'in.', 'Checked', 'data', 'out.'];
const ACCENT_FROM = 2; // "Checked data out." in brand blue
const SUB = 'Invoice extraction with a human in the loop.'.split(' ');

const Word: React.FC<{ p: number; dy: number; children: React.ReactNode; style?: React.CSSProperties }> = ({
  p,
  dy,
  children,
  style,
}) => (
  <span
    style={{
      display: 'inline-block',
      opacity: p,
      transform: `translateY(${lerp(p, dy, 0)}px)`,
      filter: `blur(${(1 - p) * 10 * K * 0.7}px)`,
      ...style,
    }}
  >
    {children}
  </span>
);

export const SceneOpen: React.FC = () => {
  const frame = useCurrentFrame();
  const t = Math.min(1, frame / 113);

  // Logo leads as the first "word" of the title line window.
  const tLogo = seg(t, 0.0, 0.3);
  const pLogo = seg(tLogo, 0, 1, E.outCubic);
  const tTitle = seg(t, 0.06, 0.62);
  const tSub = seg(t, 0.34, 0.9);

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(1400px 800px at 50% 42%, #ffffff 0%, ${C.bg} 55%, #eef0ff 100%)`,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 40 }}>
        <Word p={pLogo} dy={30 * K}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 26 }}>
            <LogoMark size={92} />
            <span
              style={{ fontFamily: INTER, fontWeight: 600, fontSize: 64, letterSpacing: '-0.02em', color: C.ink }}
            >
              InvoiceAI
            </span>
          </span>
        </Word>

        <div
          style={{
            display: 'flex',
            gap: '0.28em',
            fontFamily: INTER,
            fontWeight: 800,
            fontSize: 96,
            lineHeight: 1.1,
            letterSpacing: '-0.03em',
            color: C.ink,
          }}
        >
          {TITLE.map((w, i) => (
            <Word
              key={i}
              p={seg(tTitle, i * 0.055, i * 0.055 + 0.32, E.outCubic)}
              dy={40 * K * 0.6}
              style={{ color: i >= ACCENT_FROM ? C.primary : C.ink }}
            >
              {w}
            </Word>
          ))}
        </div>

        <div
          style={{
            display: 'flex',
            gap: '0.32em',
            fontFamily: INTER,
            fontWeight: 400,
            fontSize: 40,
            lineHeight: 1.4,
            color: C.muted,
          }}
        >
          {/* 8 words: gap pressed to 0.035 (card: > 8 words -> 0.035) */}
          {SUB.map((w, i) => (
            <Word key={i} p={seg(tSub, i * 0.035, i * 0.035 + 0.32, E.outCubic)} dy={26 * K * 0.6}>
              {w}
            </Word>
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};
