// P2 — manual entry: a real invoice on the left, a spreadsheet on the right being typed by
// hand at human speed (R3). Two digits of the total get swapped (731.70 -> 713.70), then the
// mismatch lights up on both sides. Hand-built spreadsheet (not a replica of any product),
// in the app's own type and colour tokens (Q1 non-replica rule: legible, publication-grade).
import React from 'react';
import { AbsoluteFill, Easing, Img, staticFile, useCurrentFrame } from 'remotion';
import { ip, mulberry32 } from '../lib/motion';
import { C, INTER, MONO } from '../theme';

// Helios invoice page (1289 x 1755 source), shown 640 wide
const CARD = { x: 130, y: 96, w: 640 };
const K = CARD.w / 1289;
const CARD_H = Math.round(1755 * K);
// "£731.70" total on the page, in source pixels -> card pixels
const TOTAL = { x: 1052 * K, y: 694 * K, w: 104 * K, h: 34 * K };

const SHEET = { x: 860, y: 250, w: 920 };
const COLS = [
  { label: 'Vendor', w: 320 },
  { label: 'Invoice #', w: 240 },
  { label: 'Date', w: 190 },
  { label: 'Total', w: 170, right: true },
];
const ROW_H = 64;
const DONE = [
  ['Northwind Supplies', 'INV-2024-1042', '12/09/2024', '581.02'],
  ['Acme Logistics', 'INV-2024-8841', '22/09/2024', '1,250.00'],
];
const TYPED = ['Helios Cloud Hosting', 'HCH-77310', '01/08/2024', '713.70'];
// Human speed (R3): ~3.4 f per key ≈ 9 keys/s with deterministic hesitations, and a
// look-back-at-the-invoice pause between cells.
const CHAR_F = 3.4;
const CELL_PAUSE = 12;
const TYPE_START = 10;
const jitter = mulberry32(7);

// frame at which each character appears, per cell; and the frame typing ends
const CHAR_AT: number[][] = (() => {
  const out: number[][] = [];
  let f = TYPE_START;
  for (const s of TYPED) {
    const cell: number[] = [];
    for (let i = 0; i < s.length; i++) {
      cell.push(Math.round(f));
      f += CHAR_F * (0.6 + jitter() * 0.9) + (s[i] === ' ' ? 2 : 0);
    }
    out.push(cell);
    f += CELL_PAUSE;
  }
  return out;
})();
const CELL_START = CHAR_AT.map((c) => c[0]);
export const TYPING_END = CHAR_AT[3][CHAR_AT[3].length - 1] + 2;

const Cell: React.FC<{ w: number; right?: boolean; children: React.ReactNode; style?: React.CSSProperties }> = ({
  w,
  right,
  children,
  style,
}) => (
  <div
    style={{
      width: w,
      height: ROW_H,
      padding: '0 18px',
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

export const SceneProblemTyping: React.FC<{ mismatchAt?: number }> = ({ mismatchAt = TYPING_END + 4 }) => {
  const frame = useCurrentFrame();
  const enter = ip(frame, [0, 14], [0, 1], Easing.bezier(0, 0, 0.2, 1));
  const bad = ip(frame, [mismatchAt, mismatchAt + 8], [0, 1], Easing.bezier(0, 0, 0.2, 1));
  const caretOn = Math.floor(frame / 15) % 2 === 0;

  const typedNow = TYPED.map((s, i) => s.slice(0, CHAR_AT[i].filter((at) => frame >= at).length));
  // on the typo, the invoice pushes in on its total so the real number is readable
  const zoomIn = ip(frame, [mismatchAt - 4, mismatchAt + 14], [0, 1], Easing.bezier(0.3, 0, 0.2, 1));
  const activeCell = (() => {
    for (let i = TYPED.length - 1; i >= 0; i--) if (frame >= CELL_START[i]) return i;
    return 0;
  })();

  return (
    <AbsoluteFill
      style={{ background: `radial-gradient(1500px 900px at 50% 50%, #ffffff 0%, ${C.bg} 55%, #eceffd 100%)` }}
    >
      {/* the invoice */}
      <div
        style={{
          position: 'absolute',
          left: CARD.x,
          top: CARD.y,
          width: CARD.w,
          height: CARD_H,
          transform: `translateX(${(1 - enter) * -40}px) rotate(-1.5deg) scale(${1 + 0.75 * zoomIn})`,
          transformOrigin: `${TOTAL.x + TOTAL.w / 2}px ${TOTAL.y + TOTAL.h / 2}px`,
          opacity: enter,
          boxShadow: '0 24px 60px rgba(19,27,46,0.16), 0 2px 6px rgba(19,27,46,0.08)',
          borderRadius: 4,
          overflow: 'hidden',
          background: '#fff',
        }}
      >
        <Img src={staticFile('textures/invoices/inv03.png')} style={{ width: '100%', display: 'block' }} />
        <div
          style={{
            position: 'absolute',
            left: TOTAL.x - 8,
            top: TOTAL.y - 6,
            width: TOTAL.w + 16,
            height: TOTAL.h + 12,
            borderRadius: 8,
            border: `3px solid ${C.rose}`,
            background: 'rgba(225,29,72,0.08)',
            opacity: bad,
            transform: `scale(${1.25 - 0.25 * bad})`,
          }}
        />
      </div>

      {/* the spreadsheet */}
      <div
        style={{
          position: 'absolute',
          left: SHEET.x,
          top: SHEET.y,
          width: SHEET.w,
          transform: `translateX(${(1 - enter) * 40}px)`,
          opacity: enter,
          background: '#fff',
          borderRadius: 16,
          border: `1px solid ${C.outline}`,
          boxShadow: '0 24px 60px rgba(19,27,46,0.12), 0 2px 6px rgba(19,27,46,0.06)',
          overflow: 'hidden',
          fontFamily: INTER,
          fontSize: 26,
          color: C.ink,
        }}
      >
        <div
          style={{
            height: 64,
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            padding: '0 22px',
            background: C.surfaceLow,
            borderBottom: `1px solid ${C.outline}`,
            fontWeight: 600,
            fontSize: 26,
          }}
        >
          <span style={{ width: 14, height: 14, borderRadius: 3, background: C.emerald }} />
          Invoices this month
        </div>
        <div style={{ display: 'flex', background: '#f7f8fc', borderBottom: `1px solid ${C.outline}`, fontWeight: 600, color: C.muted }}>
          {COLS.map((c) => (
            <Cell key={c.label} w={c.w} right={c.right}>
              {c.label}
            </Cell>
          ))}
        </div>
        {DONE.map((row, r) => (
          <div key={r} style={{ display: 'flex', borderBottom: `1px solid ${C.outline}` }}>
            {row.map((v, i) => (
              <Cell key={i} w={COLS[i].w} right={COLS[i].right} style={i > 0 ? { fontFamily: MONO, fontSize: 24 } : undefined}>
                {v}
              </Cell>
            ))}
          </div>
        ))}
        <div style={{ display: 'flex', borderBottom: `1px solid ${C.outline}`, background: 'rgba(37,99,235,0.04)' }}>
          {TYPED.map((_, i) => {
            const isTotal = i === 3;
            const showCaret = frame >= CELL_START[i] && i === activeCell && frame < mismatchAt && caretOn;
            return (
              <Cell
                key={i}
                w={COLS[i].w}
                right={COLS[i].right}
                style={{
                  ...(i > 0 ? { fontFamily: MONO, fontSize: 24 } : {}),
                  ...(isTotal
                    ? {
                        background: `rgba(225,29,72,${0.1 * bad})`,
                        boxShadow: `inset 0 0 0 ${3 * bad}px ${C.rose}`,
                        color: bad > 0.5 ? '#be123c' : C.ink,
                        fontWeight: bad > 0.5 ? 700 : 400,
                      }
                    : {}),
                  ...(i === activeCell && frame < mismatchAt ? { boxShadow: `inset 0 0 0 2px ${C.primary}` } : {}),
                }}
              >
                {typedNow[i]}
                {showCaret ? <span style={{ width: 2, height: 30, background: C.ink, marginLeft: 2 }} /> : null}
              </Cell>
            );
          })}
        </div>
        {[0, 1].map((r) => (
          <div key={`e${r}`} style={{ display: 'flex', borderBottom: r === 0 ? `1px solid ${C.outline}` : undefined }}>
            {COLS.map((c) => (
              <Cell key={c.label} w={c.w} right={c.right}>
                {''}
              </Cell>
            ))}
          </div>
        ))}
      </div>

      {/* the mismatch, spelled out */}
      <div
        style={{
          position: 'absolute',
          left: SHEET.x,
          top: SHEET.y + 64 * 2 + ROW_H * 5 + 34,
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          padding: '14px 26px',
          borderRadius: 14,
          background: '#fff1f2',
          border: '1.5px solid #fecdd3',
          fontFamily: INTER,
          fontSize: 34,
          fontWeight: 600,
          color: '#be123c',
          opacity: bad,
          transform: `translateY(${(1 - bad) * 12}px)`,
        }}
      >
        Typed 713.70 — the invoice says 731.70
      </div>
    </AbsoluteFill>
  );
};
