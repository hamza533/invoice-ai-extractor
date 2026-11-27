// Payoff — the same spreadsheet as the problem scene, now filled from approved invoices
// without typing. list-stack-press (demos/ui-entrance/list-stack-press/ListStackPress.tsx):
// 6 f anticipation on the counter (0.8 -> 1, clearly visible), rows rise from below with
// alternating ±1.5° tilt on bezier(0.45,0.05,0.25,1.12), every new row presses the settled
// stack 4 px and releases over 8 f, a secondary highlight 3 f after landing, one glaze at the
// end clipped to the table, odometer counter (8 f per step < 10 f cue gap). Straight-on.
// The values are the real demo invoices; Helios lands with the CORRECT total, the callback
// to the typo in the problem scene. Hand-built illustration of the user's spreadsheet.
import React from 'react';
import { AbsoluteFill, Easing, useCurrentFrame } from 'remotion';
import { ip } from '../lib/motion';
import { C, INTER, MONO } from '../theme';

const SHEET = { x: 360, y: 190, w: 1200 };
const COLS = [
  { label: 'Vendor', w: 420 },
  { label: 'Invoice #', w: 260 },
  { label: 'Date', w: 220 },
  { label: 'Total', w: 220, right: true },
  { label: '', w: 80 },
];
const ROW_H = 72;
const HEAD_H = 76;
const ROWS = [
  ['Northwind Office Supplies', 'INV-2024-1042', '12/09/2024', '581.02'],
  ['Orion IT Services', 'R-63954', '18/07/2024', '5.04'],
  ['Helios Cloud Hosting', 'HCH-77310', '01/08/2024', '731.70'],
  ['Harbour Coffee Roasters', '2024-69650', '11/07/2024', '5,588.51'],
  ['Bluebird Café', '2024-97909', '07/11/2024', '2,798.52'],
  ['Verdant Landscaping', '58597', '10/02/2024', '10,376.05'],
];
const HELIOS = 2;
const CUES = ROWS.map((_, i) => 8 + i * 10);
const DUR = 22;
const FLY_EASE = Easing.bezier(0.45, 0.05, 0.25, 1.12);
export const SEND_LAST_LAND = CUES[CUES.length - 1] + DUR;

const DIGITS = '0123456789';
const DigitRoll: React.FC<{ pos: number; size: number }> = ({ pos, size }) => (
  <span style={{ display: 'inline-block', overflow: 'hidden', height: size * 1.2, verticalAlign: 'bottom' }}>
    <span style={{ display: 'block', transform: `translateY(${-pos * size * 1.2}px)` }}>
      {DIGITS.split('').map((d) => (
        <span key={d} style={{ display: 'block', height: size * 1.2, lineHeight: `${size * 1.2}px`, fontVariantNumeric: 'tabular-nums' }}>
          {d}
        </span>
      ))}
    </span>
  </span>
);

const Cell: React.FC<{ w: number; right?: boolean; children?: React.ReactNode; style?: React.CSSProperties }> = ({
  w,
  right,
  children,
  style,
}) => (
  <div
    style={{
      width: w,
      height: ROW_H,
      padding: '0 22px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: right ? 'flex-end' : 'flex-start',
      borderRight: `1px solid ${C.outline}`,
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      boxSizing: 'border-box',
      ...style,
    }}
  >
    {children}
  </div>
);

export const SceneSend: React.FC = () => {
  const frame = useCurrentFrame();
  const enter = ip(frame, [0, 12], [0, 1], Easing.bezier(0, 0, 0.2, 1));
  const antT = ip(frame, [0, 6], [0, 1], Easing.out(Easing.quad));

  let rollPos = 0;
  for (const c of CUES) rollPos += ip(frame, [c + DUR, c + DUR + 8], [0, 1], Easing.bezier(0.25, 0.8, 0.25, 1));

  const stackPress = (settled: number) => {
    let press = 0;
    for (let j = settled + 1; j < CUES.length; j++) {
      press = Math.max(press, ip(frame, [CUES[j], CUES[j] + 4, CUES[j] + 8], [0, 4, 0]));
    }
    return press;
  };

  const glazeX = ip(frame, [SEND_LAST_LAND + 8, SEND_LAST_LAND + 22], [-400, SHEET.w + 400], Easing.bezier(0.45, 0, 0.35, 1));
  const glazeVis = ip(frame, [SEND_LAST_LAND + 7, SEND_LAST_LAND + 11, SEND_LAST_LAND + 18, SEND_LAST_LAND + 21], [0, 1, 1, 0]);

  return (
    <AbsoluteFill style={{ background: `radial-gradient(1500px 900px at 50% 45%, #ffffff 0%, ${C.bg} 55%, #eceffd 100%)` }}>
      <div
        style={{
          position: 'absolute',
          left: SHEET.x,
          top: SHEET.y,
          width: SHEET.w,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 24}px)`,
          background: '#fff',
          borderRadius: 18,
          border: `1px solid ${C.outline}`,
          boxShadow: '0 30px 80px rgba(19,27,46,0.14), 0 2px 6px rgba(19,27,46,0.06)',
          overflow: 'hidden',
          fontFamily: INTER,
          fontSize: 28,
          color: C.ink,
        }}
      >
        <div
          style={{
            height: HEAD_H,
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            padding: '0 26px',
            background: C.surfaceLow,
            borderBottom: `1px solid ${C.outline}`,
            fontWeight: 600,
          }}
        >
          <span style={{ width: 16, height: 16, borderRadius: 4, background: C.emerald }} />
          Invoices this month
          <span
            style={{
              marginLeft: 'auto',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              padding: '6px 16px',
              borderRadius: 999,
              background: '#ecfdf5',
              color: '#047857',
              fontSize: 26,
              opacity: 0.2 + 0.8 * antT,
              transform: `scale(${0.8 + 0.2 * antT})`,
              transformOrigin: 'right center',
            }}
          >
            <DigitRoll pos={rollPos} size={26} /> added, no typing
          </span>
        </div>
        <div style={{ display: 'flex', background: '#f7f8fc', borderBottom: `1px solid ${C.outline}`, fontWeight: 600, color: C.muted }}>
          {COLS.map((c, i) => (
            <Cell key={i} w={c.w} right={c.right}>
              {c.label}
            </Cell>
          ))}
        </div>

        <div style={{ position: 'relative', height: ROW_H * ROWS.length }}>
          {ROWS.map((row, i) => {
            const t = ip(frame, [CUES[i], CUES[i] + DUR], [0, 1], FLY_EASE);
            if (t <= 0) return null;
            const settled = t >= 0.999;
            const dy = 520 * (1 - t) + (settled ? stackPress(i) : 0);
            const rot = (i % 2 ? -1.5 : 1.5) * (1 - t);
            const landAt = CUES[i] + DUR;
            const check = ip(frame, [landAt + 3, landAt + 9], [0, 1], Easing.bezier(0.2, 1.3, 0.4, 1));
            const hl = ip(frame, [landAt + 3, landAt + 10], [0, 1]) * ip(frame, [landAt + 10, landAt + 15], [1, 0]);
            const isHelios = i === HELIOS;
            const heliosGlow = isHelios ? ip(frame, [landAt + 3, landAt + 9, landAt + 40, landAt + 52], [0, 1, 1, 0]) : 0;
            return (
              <div
                key={i}
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: i * ROW_H,
                  height: ROW_H,
                  display: 'flex',
                  background: `rgba(16,185,129,${0.08 * hl + 0.06 * heliosGlow})`,
                  borderBottom: `1px solid ${C.outline}`,
                  transform: `translateY(${dy}px) rotate(${rot}deg)`,
                  boxShadow: settled ? 'none' : `0 ${24 * (1 - t)}px ${48 * (1 - t)}px rgba(19,27,46,${0.18 * (1 - t)})`,
                }}
              >
                {row.map((v, k) => (
                  <Cell
                    key={k}
                    w={COLS[k].w}
                    right={COLS[k].right}
                    style={{
                      ...(k > 0 ? { fontFamily: MONO, fontSize: 26 } : {}),
                      ...(isHelios && k === 3
                        ? { color: heliosGlow > 0.3 ? '#047857' : C.ink, fontWeight: heliosGlow > 0.3 ? 700 : 400 }
                        : {}),
                    }}
                  >
                    {v}
                  </Cell>
                ))}
                <Cell w={COLS[4].w} style={{ justifyContent: 'center', borderRight: 'none' }}>
                  <span
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 17,
                      background: C.emerald,
                      color: '#fff',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 22,
                      fontWeight: 700,
                      transform: `scale(${check})`,
                    }}
                  >
                    ✓
                  </span>
                </Cell>
              </div>
            );
          })}
          <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
            <div
              style={{
                position: 'absolute',
                top: -60,
                bottom: -60,
                left: glazeX,
                width: 260,
                transform: 'rotate(14deg)',
                opacity: glazeVis * 0.5,
                background: 'linear-gradient(90deg, transparent, rgba(209,250,229,0.9) 45%, rgba(209,250,229,0.9) 55%, transparent)',
                mixBlendMode: 'multiply',
              }}
            />
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
