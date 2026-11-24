// S5 — spotlight-hero-card (demos/opening/spotlight-hero-card/SpotlightHeroCard.tsx).
// Kept frame-for-frame: roving spotlight (4 waypoints, pool 620->420->360, lock pulse +6%,
// vignette 0.16->0.42), straight-on hold 0-32 then 16 f push to a LEFT-side view (rotY 34,
// rotX 8, rotZ 2, persp 1200, zoom 2.6, focus 30 px left of centre), rise 48-58 with
// overshoot bezier(0.2,1.25,0.3,1), 54 f sin bob, reseat 112-130 with 0.997 press, two
// beam laps (60-74 bright, 80-100 weaker) with a fading ring, vacated-slot patch with
// breathing outline, 3D annotation in page space with a marker highlight, camera locked
// after touchdown. Re-skinned: the hero is the real flagged "Vendor name" field (4x crop),
// beam and slot outline in the app's flag amber, cool light and a navy vignette.
import React from 'react';
import { AbsoluteFill, Easing, Img, staticFile, useCurrentFrame } from 'remotion';
import { PageCam, type CamKey } from '../lib/PageCam';
import { ip } from '../lib/motion';
import layout from '../layout.json';
import { C, INTER } from '../theme';

export const FLAG_DURATION = 180;

const PAGE_H = layout.reviewNorthwind.pageH;
const CARD = layout.reviewNorthwind.vendorField;
const MCX = CARD.x + CARD.w / 2;
const MCY = CARD.y + CARD.h / 2;
const RADIUS = 10;

const CAM: CamKey[] = [
  { frame: 0, cx: 960, cy: 540, zoom: 1, rotX: 0, rotY: 0, rotZ: 0, persp: 1200 },
  { frame: 32, cx: 960, cy: 540, zoom: 1, rotX: 0, rotY: 0, rotZ: 0, persp: 1200 },
  { frame: 48, cx: MCX - 30, cy: MCY, zoom: 2.6, rotX: 8, rotY: 34, rotZ: 2, persp: 1200 },
  { frame: 180, cx: MCX - 30, cy: MCY, zoom: 2.6, rotX: 8, rotY: 34, rotZ: 2, persp: 1200 },
];
const PUSH_EASE = Easing.bezier(0.35, 0, 0.2, 1);
const POP_EASE = Easing.bezier(0.2, 1.25, 0.3, 1);
const RESEAT_EASE = Easing.bezier(0.4, 0, 0.3, 1.05);

// lock point of the field in the straight-on view, in % of the frame
const LX = (MCX / 1920) * 100;
const LY = (MCY / 1080) * 100;

export const SceneFlag: React.FC = () => {
  const frame = useCurrentFrame();
  const spotEase = Easing.bezier(0.4, 0, 0.3, 1);

  const spotX = ip(frame, [4, 8, 16, 22, 28, 48], [25, 25, 42, 74, LX, 50], spotEase);
  const spotY = ip(frame, [4, 8, 16, 22, 28, 48], [30, 30, 64, 58, LY, 50], spotEase);
  const spotOn = ip(frame, [2, 10], [0, 1]);
  const poolBase = ip(frame, [22, 32, 48], [620, 420, 360], Easing.bezier(0.4, 0, 0.3, 1));
  const poolPulse = ip(frame, [32, 36, 41], [0, 0.06, 0]);
  const poolRx = poolBase * (1 + poolPulse);
  const poolRy = poolBase * 0.8 * (1 + poolPulse);
  // demo 0.16->0.42 is tuned for a warm paper page; a light lavender UI goes grey
  // at that density, so the same curve is scaled to a 0.28 peak.
  const vignette = ip(frame, [22, 32, 48], [0.1, 0.22, 0.28]);

  const rise = ip(frame, [48, 58], [0, 1], POP_EASE);
  const reseat = ip(frame, [112, 130], [0, 1], RESEAT_EASE);
  const lift = rise * (1 - reseat);
  const bob = Math.sin(((frame - 58) / 40) * Math.PI * 2) * 4 * lift;
  const z = 110 * lift + bob;
  const landed = frame >= 130;
  const press = ip(frame, [126, 129, 130], [1, 0.997, 1]);
  const shadow = `0 ${8 * lift}px ${10 + 12 * lift}px rgba(19,27,46,${0.18 * lift}), 0 ${46 * lift}px ${90 * lift}px rgba(19,27,46,${0.22 * lift})`;

  const slotVis = Math.min(1, rise * 2) * (1 - reseat);
  const landPulse = ip(frame, [126, 130, 134], [0, 1, 0]);
  const slotEdge = Math.min(1, 0.4 * (1 - reseat)) + landPulse * 0.6;

  const beam1Prog = ip(frame, [60, 74], [0, 1]);
  const beam1On = frame >= 59 && frame <= 75;
  const beam2Prog = ip(frame, [80, 100], [0, 1], Easing.bezier(0.4, 0, 0.4, 1));
  const beam2On = frame >= 79 && frame <= 101;
  const beamTrail = ip(frame, [100, 112], [0.35, 0]);
  const bw = CARD.w + 6;
  const bh = CARD.h + 6;

  // 3D annotation, left of the hovering field
  const noteIn = ip(frame, [60, 70], [0, 1], Easing.bezier(0.2, 0.75, 0.3, 1));
  const noteOut = ip(frame, [116, 126], [1, 0]);
  const noteVis = noteIn * noteOut;
  const noteZ = 92 + Math.sin(((frame - 60) / 44) * Math.PI * 2) * 3;
  const hl = ip(frame, [74, 86], [0, 1], Easing.bezier(0.3, 0, 0.2, 1));

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <PageCam src="textures/review-northwind.png" pageH={PAGE_H} keys={CAM} ease={PUSH_EASE}>
        <div style={{ transformStyle: 'preserve-3d' }}>
          {slotVis > 0.02 ? (
            <div
              style={{
                position: 'absolute',
                left: CARD.x - 2,
                top: CARD.y - 2,
                width: CARD.w + 4,
                height: CARD.h + 4,
                background: '#ffffff',
                borderRadius: RADIUS,
                boxShadow: `inset 0 0 22px rgba(245,158,11,${0.16 * slotEdge})`,
                opacity: slotVis,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: RADIUS,
                  border: `1.5px solid ${C.amber}`,
                  opacity: slotEdge,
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
                src={staticFile('textures/vendor-field-4x.png')}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'linear-gradient(160deg, rgba(255,255,255,0.45), transparent 40%)',
                  opacity: lift,
                }}
              />
            </div>
            <div
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: RADIUS,
                boxShadow: `inset 0 0 0 1px rgba(255,255,255,${0.7 * lift})`,
              }}
            />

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
                <rect
                  x={2}
                  y={2}
                  width={bw - 4}
                  height={bh - 4}
                  rx={RADIUS}
                  fill="none"
                  stroke={C.amber}
                  strokeWidth={beam1On ? 5 : 3.5}
                  strokeLinecap="round"
                  pathLength={1}
                  strokeDasharray="0.14 1"
                  strokeDashoffset={-(beam1On ? beam1Prog : beam2Prog)}
                />
                <rect
                  x={2}
                  y={2}
                  width={bw - 4}
                  height={bh - 4}
                  rx={RADIUS}
                  fill="none"
                  stroke="rgba(255,251,235,0.98)"
                  strokeWidth={beam1On ? 2.5 : 1.75}
                  strokeLinecap="round"
                  pathLength={1}
                  strokeDasharray="0.14 1"
                  strokeDashoffset={-(beam1On ? beam1Prog : beam2Prog)}
                />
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

        {noteVis > 0 ? (
          <div style={{ transformStyle: 'preserve-3d' }}>
            <div
              style={{
                position: 'absolute',
                left: CARD.x - 10,
                top: CARD.y - 46,
                width: 400,
                height: 30,
                transform: 'translateZ(2px)',
                background: 'radial-gradient(ellipse at 50% 50%, rgba(19,27,46,0.28), transparent 70%)',
                filter: 'blur(10px)',
                opacity: 0.55 * noteVis,
              }}
            />
            <div
              style={{
                position: 'absolute',
                // one line ABOVE the field: the left of the frame is the invoice viewer
                left: CARD.x - 30,
                top: CARD.y - 92,
                whiteSpace: 'nowrap',
                // soft white plate so the note never tangles with page text behind it
                padding: '6px 12px 7px',
                borderRadius: 10,
                background: 'rgba(255,255,255,0.94)',
                boxShadow: '0 6px 18px rgba(19,27,46,0.14), 0 1px 3px rgba(19,27,46,0.08)',
                transform: `translateZ(${noteZ}px) translateY(${(1 - noteIn) * 22}px)`,
                opacity: noteVis,
                filter: `blur(${(1 - noteIn) * 4}px)`,
                fontFamily: INTER,
                fontWeight: 700,
                fontSize: 25,
                lineHeight: 1.18,
                letterSpacing: '-0.02em',
                color: C.ink,
              }}
            >
              <span>Only 2 of 14 fields </span>
              <div style={{ position: 'relative', display: 'inline-block' }}>
                <div
                  style={{
                    position: 'absolute',
                    left: -4,
                    top: '14%',
                    bottom: '4%',
                    width: `calc(${hl} * (100% + 8px))`,
                    background: C.amberSoft,
                    borderRadius: 4,
                  }}
                />
                <div style={{ position: 'relative', fontStyle: 'italic' }}>need a human.</div>
              </div>
            </div>
          </div>
        ) : null}
      </PageCam>

      <AbsoluteFill
        style={{
          background: `radial-gradient(${poolRx}px ${poolRy}px at ${spotX}% ${spotY}%, rgba(255,255,255,0.40), rgba(255,255,255,0.08) 45%, rgba(19,27,46,${vignette * spotOn}) 100%)`,
          opacity: spotOn,
          pointerEvents: 'none',
        }}
      />
    </AbsoluteFill>
  );
};
