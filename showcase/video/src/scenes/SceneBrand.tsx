// "Meet InvoiceAI" — blur-slide (demos/typography/blur-slide) on the logo and wordmark only:
// y + blur + opacity on one shared p, outCubic, letter-level stagger kept tight; the mark
// lands, then holds >= 1 s (R1) while the voice says the name.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { E, lerp, seg } from '../lib/motion';
import { C, INTER, LogoMark } from '../theme';

const WORD = 'InvoiceAI'.split('');

export const SceneBrand: React.FC = () => {
  const frame = useCurrentFrame();
  const t = Math.min(1, frame / 40); // the whole reveal lands by ~f40
  const pLogo = seg(t, 0, 0.55, E.outCubic);
  const tWord = seg(t, 0.15, 1);
  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(1400px 800px at 50% 46%, #ffffff 0%, ${C.bg} 55%, #eef0ff 100%)`,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 44 }}>
        <span
          style={{
            display: 'inline-block',
            opacity: pLogo,
            transform: `translateY(${lerp(pLogo, 60, 0)}px)`,
            filter: `blur(${(1 - pLogo) * 18}px)`,
          }}
        >
          <LogoMark size={170} />
        </span>
        <div style={{ display: 'flex', fontFamily: INTER, fontWeight: 700, fontSize: 176, letterSpacing: '-0.035em', color: C.ink }}>
          {WORD.map((ch, i) => {
            const p = seg(tWord, i * 0.05, i * 0.05 + 0.5, E.outCubic);
            return (
              <span
                key={i}
                style={{
                  display: 'inline-block',
                  opacity: p,
                  transform: `translateY(${lerp(p, 60, 0)}px)`,
                  filter: `blur(${(1 - p) * 18}px)`,
                }}
              >
                {ch}
              </span>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};
