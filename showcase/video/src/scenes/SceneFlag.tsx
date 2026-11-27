// Flag + fix — spotlight-hero-card (demos/opening/spotlight-hero-card/SpotlightHeroCard.tsx)
// on the real Helios review page, where the AI read the customer as "Dental Group" and
// flagged it. Kept from the card: roving spotlight (waypoints, pool 620->420->360, lock pulse
// +6 %), straight-on hold then a 16 f push to a LEFT-side view (rotY 34, rotX 8, rotZ 2,
// persp 1200, zoom 2.6, focus 30 px left), rise with overshoot bezier(0.2,1.25,0.3,1),
// sin bob, two beam laps (5+2.5 then 3.5+1.75), vacated-slot patch + breathing outline,
// reseat with a 0.997 press, camera locked after touchdown.
// Story beat added: while the field hovers, the reviewer's real correction ("Brightside
// Dental Group", captured after a real edit) wipes in left->right, then the field reseats.
// The hover is stretched to the voice-over: timings are relative to LOCK and FIX.
import React from 'react';
import { AbsoluteFill, Easing, Img, staticFile, useCurrentFrame } from 'remotion';
import { HideModelLabel } from '../lib/HideModelLabel';
import { PageCam, type CamKey } from '../lib/PageCam';
import { ip } from '../lib/motion';
import layout from '../layout.json';
import { C } from '../theme';

const PAGE_H = layout.reviewHelios.pageH;
const CARD = layout.reviewHelios.customerField;
const MCX = CARD.x + CARD.w / 2;
const MCY = CARD.y + CARD.h / 2;
const RADIUS = 10;
const LOCK = 40; // spotlight locks, push-in starts

const PUSH_EASE = Easing.bezier(0.35, 0, 0.2, 1);
const POP_EASE = Easing.bezier(0.2, 1.25, 0.3, 1);
const RESEAT_EASE = Easing.bezier(0.4, 0, 0.3, 1.05);
const LX = (MCX / 1920) * 100;
const LY = (MCY / 1080) * 100;

export const flagDuration = (fixAt: number) => fixAt + 74;

export const SceneFlag: React.FC<{ fixAt: number }> = ({ fixAt }) => {
  const frame = useCurrentFrame();
  const RISE = LOCK + 16;
  const RESEAT = fixAt + 24;
  const LAND = RESEAT + 18;

  const cam: CamKey[] = [
    { frame: 0, cx: 960, cy: 540, zoom: 1, rotX: 0, rotY: 0, rotZ: 0, persp: 1200 },
    { frame: LOCK, cx: 960, cy: 540, zoom: 1, rotX: 0, rotY: 0, rotZ: 0, persp: 1200 },
    { frame: RISE, cx: MCX - 30, cy: MCY, zoom: 2.6, rotX: 8, rotY: 34, rotZ: 2, persp: 1200 },
    { frame: LAND + 400, cx: MCX - 30, cy: MCY, zoom: 2.6, rotX: 8, rotY: 34, rotZ: 2, persp: 1200 },
  ];

  const spotEase = Easing.bezier(0.4, 0, 0.3, 1);
  const wp = [4, 10, 20, 28, LOCK - 4, RISE];
  const spotX = ip(frame, wp, [22, 22, 40, 70, LX, 50], spotEase);
  const spotY = ip(frame, wp, [30, 30, 62, 55, LY, 50], spotEase);
  const spotOn = ip(frame, [2, 10], [0, 1]);
  const poolBase = ip(frame, [LOCK - 10, LOCK, RISE], [620, 420, 360], Easing.bezier(0.4, 0, 0.3, 1));
  const poolPulse = ip(frame, [LOCK, LOCK + 4, LOCK + 9], [0, 0.06, 0]);
  const poolRx = poolBase * (1 + poolPulse);
  const poolRy = poolBase * 0.8 * (1 + poolPulse);
  const vignette = ip(frame, [LOCK - 10, LOCK, RISE], [0.06, 0.14, 0.18]);

  const rise = ip(frame, [RISE, RISE + 10], [0, 1], POP_EASE);
  const reseat = ip(frame, [RESEAT, LAND], [0, 1], RESEAT_EASE);
  const lift = rise * (1 - reseat);
  const bob = Math.sin(((frame - RISE - 10) / 40) * Math.PI * 2) * 4 * lift;
  const z = 110 * lift + bob;
  const landed = frame >= LAND;
  const press = ip(frame, [LAND - 4, LAND - 1, LAND], [1, 0.997, 1]);
  const shadow = `0 ${8 * lift}px ${10 + 12 * lift}px rgba(19,27,46,${0.18 * lift}), 0 ${46 * lift}px ${90 * lift}px rgba(19,27,46,${0.22 * lift})`;

  const slotVis = Math.min(1, rise * 2) * (1 - reseat);
  const landPulse = ip(frame, [LAND - 4, LAND, LAND + 4], [0, 1, 0]);
  const slotEdge = Math.min(1, 0.4 * (1 - reseat)) + landPulse * 0.6;

  const b1 = RISE + 12;
  const b2 = RISE + 32;
  const beam1Prog = ip(frame, [b1, b1 + 14], [0, 1]);
  const beam1On = frame >= b1 - 1 && frame <= b1 + 15;
  const beam2Prog = ip(frame, [b2, b2 + 20], [0, 1], Easing.bezier(0.4, 0, 0.4, 1));
  const beam2On = frame >= b2 - 1 && frame <= b2 + 21;
  const beamTrail = ip(frame, [b2 + 20, b2 + 32], [0.35, 0]);
  const bw = CARD.w + 6;
  const bh = CARD.h + 6;

  // the correction: wipes in left -> right like it is being typed over
  const fix = ip(frame, [fixAt, fixAt + 14], [0, 1], Easing.bezier(0.3, 0, 0.3, 1));
  // once fixed, the slot outline breathes green instead of amber
  const slotColor = fix > 0.5 ? C.emerald : C.amber;

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <PageCam src="textures/review-helios.png" pageH={PAGE_H} keys={cam} ease={PUSH_EASE}>
        <HideModelLabel page="helios" />
        <div style={{ transformStyle: 'preserve-3d' }}>
          {rise > 0.02 ? (
            // The white backing stays after the field lands: the page texture underneath still
            // has the flagged field's amber glow just outside the box, which must not reappear.
            <div
              style={{
                position: 'absolute',
                left: CARD.x - 6,
                top: CARD.y - 6,
                width: CARD.w + 12,
                height: CARD.h + 12,
                background: '#ffffff',
                borderRadius: RADIUS + 4,
                opacity: Math.min(1, rise * 2),
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  inset: 4,
                  borderRadius: RADIUS,
                  border: `1.5px solid ${slotColor}`,
                  opacity: slotVis > 0.02 ? slotEdge : 0,
                }}
              />
            </div>
          ) : null}

          <div
            style={{
              position: 'absolute',
              left: CARD.x,
              top: CARD.y,
              width: CARD.w,
              height: CARD.h,
              transform: `translateZ(${z}px) scale(${press})`,
              transformOrigin: 'center center',
              transformStyle: 'preserve-3d',
            }}
          >
            <div
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: RADIUS,
                overflow: 'hidden',
                background: '#fff',
                boxShadow: landed ? 'none' : shadow,
              }}
            >
              <Img
                src={staticFile('textures/customer-field-4x.png')}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}
              />
              <Img
                src={staticFile('textures/customer-field-fixed-4x.png')}
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  display: 'block',
                  clipPath: `inset(0 ${(1 - fix) * 100}% 0 0)`,
                }}
              />
              {/* the crop's own confidence chip ("36% Azure" / "Manual"), covered like the page's */}
              <div style={{ position: 'absolute', right: 0, top: 0, width: 92, height: 24, background: '#fff' }} />
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'linear-gradient(160deg, rgba(255,255,255,0.45), transparent 40%)',
                  opacity: lift,
                }}
              />
            </div>

            {(beam1On || beam2On) && lift > 0.4 ? (
              <svg
                width={bw}
                height={bh}
                viewBox={`0 0 ${bw} ${bh}`}
                style={{
                  position: 'absolute',
                  left: -3,
                  top: -3,
                  overflow: 'visible',
                  opacity: beam1On ? 1 : 0.62,
                  filter: `drop-shadow(0 0 5px ${C.amber}) drop-shadow(0 0 14px rgba(253,230,138,0.6))`,
                }}
              >
                <rect x={2} y={2} width={bw - 4} height={bh - 4} rx={RADIUS} fill="none" stroke={C.amber}
                  strokeWidth={beam1On ? 5 : 3.5} strokeLinecap="round" pathLength={1} strokeDasharray="0.14 1"
                  strokeDashoffset={-(beam1On ? beam1Prog : beam2Prog)} />
                <rect x={2} y={2} width={bw - 4} height={bh - 4} rx={RADIUS} fill="none" stroke="rgba(255,251,235,0.98)"
                  strokeWidth={beam1On ? 2.5 : 1.75} strokeLinecap="round" pathLength={1} strokeDasharray="0.14 1"
                  strokeDashoffset={-(beam1On ? beam1Prog : beam2Prog)} />
              </svg>
            ) : null}

            {beamTrail > 0.01 ? (
              <div
                style={{
                  position: 'absolute',
                  inset: -3,
                  borderRadius: RADIUS + 3,
                  border: `1.5px solid ${C.amber}`,
                  opacity: beamTrail,
                }}
              />
            ) : null}
          </div>
        </div>
      </PageCam>

      <AbsoluteFill
        style={{
          background: `radial-gradient(${poolRx}px ${poolRy}px at ${spotX}% ${spotY}%, rgba(255,255,255,0.24), rgba(255,255,255,0.05) 45%, rgba(19,27,46,${vignette * spotOn}) 100%)`,
          opacity: spotOn,
          pointerEvents: 'none',
        }}
      />
    </AbsoluteFill>
  );
};
