// Screen-space caption and cut flash, re-skinned to the product tokens.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { ip } from './motion';
import { C, INTER } from '../theme';

/** Narration caption: 56 px Inter on a white pill (Q11: >= 56 px for read text). */
export const Caption: React.FC<{ text: string; duration: number }> = ({ text, duration }) => {
  const frame = useCurrentFrame();
  const inT = ip(frame, [0, 10], [0, 1], (t) => 1 - Math.pow(1 - t, 3));
  const outT = ip(frame, [duration - 8, duration], [1, 0]);
  return (
    <AbsoluteFill style={{ justifyContent: 'flex-end', alignItems: 'center', pointerEvents: 'none' }}>
      <div
        style={{
          marginBottom: 64,
          display: 'flex',
          alignItems: 'center',
          gap: 22,
          padding: '20px 40px 22px',
          borderRadius: 999,
          background: 'rgba(255,255,255,0.94)',
          boxShadow: '0 18px 48px rgba(19,27,46,0.16), 0 2px 6px rgba(19,27,46,0.08)',
          border: `1px solid ${C.outline}`,
          fontFamily: INTER,
          fontWeight: 600,
          fontSize: 56,
          lineHeight: 1.1,
          letterSpacing: '-0.015em',
          color: C.ink,
          opacity: inT * outT,
          transform: `translateY(${(1 - inT) * 18}px)`,
          whiteSpace: 'nowrap',
        }}
      >
        <span style={{ width: 16, height: 16, borderRadius: 4, background: C.primary, flexShrink: 0 }} />
        {text}
      </div>
    </AbsoluteFill>
  );
};

/** Cool-white bloom over a hard cut: 10 f, straddling the seam 5 f each side. */
export const FlashCut: React.FC<{ duration?: number }> = ({ duration = 10 }) => {
  const frame = useCurrentFrame();
  const o = ip(frame, [0, duration * 0.5, duration], [0, 0.88, 0]);
  return (
    <AbsoluteFill
      style={{
        pointerEvents: 'none',
        opacity: o,
        background:
          'radial-gradient(ellipse at 50% 45%, rgba(250,250,255,0.98), rgba(238,242,255,0.6) 55%, transparent 82%)',
      }}
    />
  );
};
