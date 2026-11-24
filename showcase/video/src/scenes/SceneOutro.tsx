// S8 — outro-group-photo-launch (demos/outro/outro-group-photo-launch/OutroGroupPhotoLaunch.tsx).
// Kept: one representative element per shown feature flies in from its side (cue 4 + 3 f
// steps, 12 f flights on bezier(0.34,1.4,0.44,1) — real overshoot), rot x2 -> settled,
// scale x1.12 -> 1, ghost trail at 8 % lag, landing glow 6 f; render order = cue order;
// wordmark letterpress (delay 42 + i·1.8, 8 f) while the group recedes (−12 % opacity,
// −8 % saturation); rule 58->70 with 190 px extension lines; crane (rotateX 4°->0, scale
// 1.06->1 over 40 f, then slow push +0.035); light sweep, stage light, deterministic dust;
// background page blurs 0->14 px; >= 30 f sign-off hold (here 80 f). Re-skinned: cool
// light, brand-blue rule/glow/dust, Inter wordmark with the product logo, no closing
// fade (the film ends on the brand). Outro carries no narration caption (C1 exception).
import React from 'react';
import { AbsoluteFill, Easing, Img, staticFile, useCurrentFrame } from 'remotion';
import { PageCam } from '../lib/PageCam';
import { ip } from '../lib/motion';
import layout from '../layout.json';
import { C, INTER, LogoMark, MONO } from '../theme';

export const OUTRO_DURATION = 160;

const FLY_EASE = Easing.bezier(0.34, 1.4, 0.44, 1);
const CRANE_EASE = Easing.bezier(0.3, 0, 0.2, 1);
const LETTERS = 'InvoiceAI'.split('');

type Crop = { src: string; pageH: number; x: number; y: number; w: number; h: number };
type FlyEl = {
  key: string;
  crop?: Crop; // crop from a full-page texture
  file?: string; // or a standalone hi-res crop
  w: number;
  h: number;
  cx: number;
  cy: number;
  scale: number;
  rot: number;
  dx: number;
  dy: number;
  radius: number;
  cue: number;
};

const DOCS = { src: 'textures/documents-full.png', pageH: layout.documents.pageH };
const REVIEW = { src: 'textures/review-northwind.png', pageH: layout.reviewNorthwind.pageH };
const EXPORTS = { src: 'textures/exports-full.png', pageH: layout.exports.pageH };
const ROW0 = layout.documents.rows[0];
const ROW_ACME = layout.documents.rows[4];
const EXP0 = layout.exports.rows[0];

// render order = cue order; positions keep the centre band (wordmark) clear
const ELS: FlyEl[] = [
  { key: 'row', crop: { ...DOCS, x: ROW0.x, y: ROW0.y, w: 1210, h: ROW0.h }, w: 1210, h: ROW0.h, cx: 780, cy: 150, scale: 0.62, rot: -1.5, dx: 0, dy: -260, radius: 10, cue: 4 },
  { key: 'stats', crop: { ...DOCS, x: 688, y: 174, w: 392, h: 140 }, w: 392, h: 140, cx: 300, cy: 330, scale: 0.78, rot: -4, dx: -480, dy: 0, radius: 14, cue: 7 },
  { key: 'invoice', crop: { ...REVIEW, x: 300, y: 196, w: 746, h: 600 }, w: 746, h: 600, cx: 1630, cy: 300, scale: 0.42, rot: 4, dx: 500, dy: -60, radius: 6, cue: 10 },
  // lower group sits below the stack line (y ~650) so nothing crosses the text
  { key: 'field', file: 'textures/vendor-field-4x.png', w: 368, h: 62, cx: 330, cy: 800, scale: 1.2, rot: 3, dx: -460, dy: 120, radius: 10, cue: 13 },
  { key: 'csv', crop: { ...EXPORTS, x: 826, y: 176, w: 525, h: 165 }, w: 525, h: 165, cx: 1665, cy: 800, scale: 0.62, rot: -3, dx: 480, dy: 80, radius: 14, cue: 16 },
  { key: 'acme', crop: { ...DOCS, x: ROW_ACME.x, y: ROW_ACME.y, w: 1250, h: ROW_ACME.h }, w: 1250, h: ROW_ACME.h, cx: 580, cy: 955, scale: 0.6, rot: 2, dx: -200, dy: 300, radius: 10, cue: 19 },
  { key: 'issue', file: 'textures/issue-card-4x.png', w: 784, h: 64, cx: 1150, cy: 830, scale: 0.78, rot: -2, dx: 260, dy: 300, radius: 10, cue: 22 },
  { key: 'export', crop: { ...EXPORTS, x: EXP0.x, y: EXP0.y, w: 780, h: EXP0.h }, w: 780, h: EXP0.h, cx: 1480, cy: 990, scale: 0.66, rot: 1.5, dx: 380, dy: 160, radius: 8, cue: 25 },
];

const DUST = Array.from({ length: 20 }, (_, i) => ({
  x: (i * 439 + 137) % 1920,
  y0: (i * 613 + 271) % 1080,
  rise: 0.3 + (i % 5) * 0.11,
  swayAmp: 9 + (i % 4) * 5,
  swayFreq: 0.022 + (i % 3) * 0.008,
  phase: (i * 0.83) % (Math.PI * 2),
  size: 2.5 + (i % 3) * 0.6,
  opacity: 0.18 + ((i * 7) % 5) * 0.05,
}));

const Texture: React.FC<{ el: FlyEl }> = ({ el }) =>
  el.crop ? (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        backgroundColor: '#fff',
        backgroundImage: `url(${staticFile(el.crop.src)})`,
        backgroundSize: `1920px ${el.crop.pageH}px`,
        backgroundPosition: `-${el.crop.x}px -${el.crop.y}px`,
      }}
    />
  ) : (
    <Img src={staticFile(el.file!)} style={{ position: 'absolute', inset: 0, width: el.w, height: el.h, display: 'block' }} />
  );

export const SceneOutro: React.FC = () => {
  const frame = useCurrentFrame();

  const blur = ip(frame, [0, 24], [0, 14], Easing.bezier(0.4, 0, 0.4, 1));
  const rule = ip(frame, [58, 70], [0, 1], Easing.bezier(0.3, 0, 0.2, 1));
  const tag = ip(frame, [68, 80], [0, 1]);
  const recede = ip(frame, [42, 50], [0, 1]);
  const craneT = ip(frame, [0, 40], [0, 1], CRANE_EASE);
  const pushT = ip(frame, [40, OUTRO_DURATION], [0, 1]);
  const camScale = 1.06 - 0.06 * craneT + 0.035 * pushT;
  const camTilt = 4 * (1 - craneT);
  const sweepX = ip(frame, [2, 14], [-700, 2020], Easing.bezier(0.4, 0, 0.6, 1));
  const sweepOpacity = ip(frame, [2, 5, 11, 14], [0, 0.35, 0.35, 0]);
  const stageLight = ip(frame, [42, 50, 58], [0, 0.6, 0.35]);
  const vignette = ip(frame, [42, 54], [0, 0.08]);
  const ruleExt = ip(frame, [58, 66], [0, 1], Easing.bezier(0.3, 0, 0.2, 1));
  const ruleExtFade = ip(frame, [66, 72], [1, 0]);
  const wordSpacing = ip(frame, [62, 66], [-0.035, -0.02], Easing.bezier(0.3, 0, 0.2, 1));
  const logoT = ip(frame, [38, 46], [0, 1], Easing.bezier(0.2, 0.75, 0.3, 1));

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <AbsoluteFill
        style={{
          transform: `perspective(1400px) rotateX(${camTilt}deg) scale(${camScale})`,
          transformOrigin: '50% 45%',
        }}
      >
        <PageCam src={DOCS.src} pageH={DOCS.pageH} keys={[{ frame: 0, cx: 960, cy: 620, zoom: 0.8 }]} blur={blur} />
        <AbsoluteFill
          style={{
            background:
              'radial-gradient(1200px 800px at 50% 48%, rgba(250,248,255,0.9), rgba(250,248,255,0.62) 60%, rgba(250,248,255,0.42))',
          }}
        />

        <AbsoluteFill>
          {ELS.map((el) => {
            if (frame < el.cue) return null;
            const t = ip(frame, [el.cue, el.cue + 12], [0, 1], FLY_EASE);
            const opacity = ip(frame, [el.cue, el.cue + 3], [0, 1]);
            const x = el.dx * (1 - t);
            const y = el.dy * (1 - t);
            const rot = el.rot * (2 - t);
            const scale = el.scale * (1.12 - 0.12 * t);
            const air = Math.max(0, 1 - t);
            const shadow =
              air > 0.01
                ? `0 ${10 + 26 * air}px ${24 + 46 * air}px rgba(19,27,46,${0.14 + 0.1 * air}), 0 2px 6px rgba(19,27,46,.08)`
                : '0 12px 28px rgba(19,27,46,.14), 0 2px 6px rgba(19,27,46,.08)';
            const linT = ip(frame, [el.cue, el.cue + 12], [0, 1]);
            const showGhost = linT > 0.05 && linT < 0.95;
            const glow = ip(frame, [el.cue + 12, el.cue + 18], [0.35, 0]);
            const showGlow = frame >= el.cue + 12 && frame < el.cue + 18;
            const glowR = el.w * el.scale * 0.5;
            const box: React.CSSProperties = {
              position: 'absolute',
              left: el.cx - el.w / 2,
              top: el.cy - el.h / 2,
              width: el.w,
              height: el.h,
              transformOrigin: 'center center',
              borderRadius: el.radius / el.scale,
              overflow: 'hidden',
            };
            return (
              <div key={el.key}>
                {showGhost ? (
                  <div
                    style={{
                      ...box,
                      transform: `translate(${x + el.dx * 0.08}px, ${y + el.dy * 0.08}px) rotate(${rot}deg) scale(${scale})`,
                      opacity: 0.2 * Math.max(0, 1 - linT),
                      filter: 'blur(8px)',
                    }}
                  >
                    <Texture el={el} />
                  </div>
                ) : null}
                <div
                  style={{
                    ...box,
                    transform: `translate(${x}px, ${y}px) rotate(${rot}deg) scale(${scale})`,
                    boxShadow: shadow,
                    border: `1px solid ${C.outline}`,
                    opacity: opacity * (1 - 0.12 * recede),
                    filter: `saturate(${1 - 0.08 * recede})`,
                  }}
                >
                  <Texture el={el} />
                </div>
                {showGlow ? (
                  <div
                    style={{
                      position: 'absolute',
                      left: el.cx - glowR,
                      top: el.cy - glowR,
                      width: glowR * 2,
                      height: glowR * 2,
                      borderRadius: '50%',
                      background: 'radial-gradient(circle, rgba(37,99,235,0.55), rgba(37,99,235,0) 70%)',
                      opacity: glow,
                      mixBlendMode: 'multiply',
                    }}
                  />
                ) : null}
              </div>
            );
          })}
        </AbsoluteFill>
      </AbsoluteFill>

      <AbsoluteFill style={{ pointerEvents: 'none' }}>
        {DUST.map((d, i) => {
          const y = (((d.y0 - frame * d.rise) % 1080) + 1080) % 1080;
          const x = d.x + Math.sin(frame * d.swayFreq + d.phase) * d.swayAmp;
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: x,
                top: y,
                width: d.size,
                height: d.size,
                borderRadius: '50%',
                background: C.primary,
                opacity: d.opacity,
              }}
            />
          );
        })}
      </AbsoluteFill>

      {sweepOpacity > 0 ? (
        <AbsoluteFill style={{ pointerEvents: 'none' }}>
          <div
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: sweepX - 300,
              width: 600,
              background: 'linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,1) 50%, rgba(255,255,255,0))',
              opacity: sweepOpacity,
            }}
          />
        </AbsoluteFill>
      ) : null}

      {stageLight > 0 ? (
        <AbsoluteFill
          style={{
            pointerEvents: 'none',
            background:
              'radial-gradient(760px 360px at 960px 490px, rgba(255,255,255,0.98), rgba(255,255,255,0.5) 55%, rgba(255,255,255,0) 78%)',
            opacity: stageLight,
          }}
        />
      ) : null}
      {vignette > 0 ? (
        <AbsoluteFill
          style={{
            pointerEvents: 'none',
            background: 'radial-gradient(1400px 900px at 50% 50%, rgba(19,27,46,0) 55%, rgba(19,27,46,0.7) 100%)',
            opacity: vignette,
          }}
        />
      ) : null}

      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', pointerEvents: 'none' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: -40 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 40 }}>
            <span
              style={{
                display: 'inline-block',
                opacity: logoT,
                transform: `translateY(${(1 - logoT) * 28}px) scale(${1.35 - 0.35 * logoT})`,
                filter: `blur(${(1 - logoT) * 8}px)`,
              }}
            >
              <LogoMark size={150} />
            </span>
            <div
              style={{
                fontFamily: INTER,
                fontSize: 168,
                fontWeight: 700,
                color: C.ink,
                letterSpacing: `${wordSpacing}em`,
                display: 'flex',
                lineHeight: 1,
              }}
            >
              {LETTERS.map((ch, i) => {
                const delay = Math.round(42 + i * 1.8);
                const t = ip(frame, [delay, delay + 8], [0, 1], Easing.bezier(0.2, 0.75, 0.3, 1));
                return (
                  <span
                    key={i}
                    style={{
                      opacity: t,
                      transform: `translateY(${(1 - t) * 28}px) scale(${1.35 - 0.35 * t})`,
                      filter: `blur(${(1 - t) * 8}px)`,
                      display: 'inline-block',
                      color: C.ink, // plain ink, like the product logo
                    }}
                  >
                    {ch}
                  </span>
                );
              })}
            </div>
          </div>
          <div style={{ position: 'relative', height: 6, width: 300, margin: '44px auto 0' }}>
            <div
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: 3,
                background: C.primary,
                transform: `scaleX(${rule})`,
              }}
            />
            {ruleExt > 0 && ruleExtFade > 0 ? (
              <>
                <div
                  style={{
                    position: 'absolute',
                    top: 2.5,
                    height: 1,
                    right: '100%',
                    width: 190 * ruleExt,
                    background: C.primary,
                    opacity: ruleExtFade,
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    top: 2.5,
                    height: 1,
                    left: '100%',
                    width: 190 * ruleExt,
                    background: C.primary,
                    opacity: ruleExtFade,
                  }}
                />
              </>
            ) : null}
          </div>
          <div
            style={{
              fontFamily: MONO,
              fontWeight: 500,
              fontSize: 32,
              letterSpacing: '0.02em',
              color: C.muted,
              marginTop: 40,
              opacity: tag,
              transform: `translateY(${(1 - tag) * 10}px)`,
              padding: '10px 24px',
              borderRadius: 12,
              background: 'rgba(250,248,255,0.85)',
            }}
          >
            FastAPI · PostgreSQL · Next.js · Azure Document Intelligence · Gemini
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
