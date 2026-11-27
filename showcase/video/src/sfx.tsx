// SFX pin table (sound-design.md §4.1): one row per picture action, `from` always relative
// to SHOTS so a timeline shift moves the sound with it. The voice-over leads, so every
// effect sits low (≈0.15–0.4). Film vocabulary (S1): whoosh = camera/cut, impact = landing,
// riser = build, sparkle (light/) = light; real-object foley (paper, lens, typing, switch)
// where the picture shows it. All files are Mixkit SFX with a recorded source URL
// (public/audio/ATTRIBUTION.md).
import React from 'react';
import { Audio, Sequence, staticFile } from 'remotion';
import { SHOTS } from './timeline';
import { SCAN_LOCK_FRAMES } from './scenes/SceneScan';
import { DROP, PILE_CUES } from './scenes/SceneProblemPile';
import { TYPING_END } from './scenes/SceneProblemTyping';

// AAC priming makes the muxed audio ~1.28 f late (sound-design §4.6, measured for
// Remotion 4.x + AAC 48 kHz). Not re-measured on this machine: pull every cue 1 f earlier.
const OUTPUT_AUDIO_OFFSET_F = 1;
// Sample peak lag (frames from file start to the audible hit), from sound-design §4.6.
const PEAK_F: Record<string, number> = { 'paper-slide.mp3': 10, 'impact-deep-whoosh.mp3': 2 };

type Cue = { from: number; src: string; volume: number; dur?: number; note: string };

const S = SHOTS;
const mismatchAt = S.typing.props?.mismatchAt ?? TYPING_END + 4;
const fixAt = S.flag.props?.fixAt ?? 0;
const stampAt = S.outro.props?.stampAt ?? 0;
const SEND_LANDS = [0, 1, 2, 3, 4, 5].map((i) => 8 + i * 10 + 22); // SceneSend cues + flight

export const SFX: Cue[] = [
  // pile: paper landing on paper, every other page, alternating samples, stepping down
  ...PILE_CUES.filter((_, i) => i % 2 === 0).map((cue, k) => ({
    from: S.pile.from + cue + DROP,
    src: k % 2 ? 'paper-slide.mp3' : 'paper-move-quick.mp3',
    volume: 0.32 - k * 0.03,
    dur: 14,
    note: `page ${k * 2 + 1} lands on the pile`,
  })),
  // typing
  { from: S.typing.from + 8, src: 'typewriter-digital.mp3', volume: 0.2, dur: TYPING_END - 8, note: 'row typed by hand' },
  { from: S.typing.from + mismatchAt, src: 'hit-weak.mp3', volume: 0.3, note: 'the typo lights up' },
  // brand
  { from: S.brand.from - 3, src: 'transition-soft.mp3', volume: 0.35, note: 'flash cut to the brand' },
  { from: S.brand.from + 30, src: 'shimmer-sparkle-sweep.mp3', volume: 0.18, note: 'wordmark settles' },
  // documents
  { from: S.documents.from, src: 'transition-soft.mp3', volume: 0.28, note: 'cut into the documents list' },
  // scan
  { from: S.scan.from + 8, src: 'data-scan.mp3', volume: 0.2, dur: 84, note: 'scan line reads the invoice' },
  ...SCAN_LOCK_FRAMES.map((f, k) => ({
    from: S.scan.from + f,
    src: k % 2 ? 'camera-lens-shutter.mp3' : 'camera-autofocus.mp3',
    volume: 0.26 - k * 0.025,
    dur: 10,
    note: `viewfinder ${k + 1} locks`,
  })),
  { from: S.scan.from + 104, src: 'swoosh-slow.mp3', volume: 0.2, dur: 30, note: 'pull back to the result' },
  // flag + fix
  { from: S.flag.from - 4, src: 'whoosh-fast.mp3', volume: 0.25, note: 'flash cut to the flagged invoice' },
  { from: S.flag.from + 56, src: 'air-whoosh-powerful.mp3', volume: 0.18, note: 'field lifts off' },
  { from: S.flag.from + 68, src: 'sparkle-wand.mp3', volume: 0.2, note: 'amber beam' },
  { from: S.flag.from + fixAt, src: 'typewriter-digital.mp3', volume: 0.22, dur: 14, note: 'correction typed' },
  { from: S.flag.from + fixAt + 40, src: 'transition-snap.mp3', volume: 0.3, note: 'field reseats' },
  // rules
  { from: S.rules.from + 8, src: 'chalk-line.mp3', volume: 0.26, dur: 40, note: 'pen traces the issue' },
  { from: S.rules.from + 48, src: 'switch-click-quick.mp3', volume: 0.28, note: 'outline closes' },
  // exports
  { from: S.send.from, src: 'transition-soft.mp3', volume: 0.28, note: 'cut to the spreadsheet' },
  ...SEND_LANDS.map((f, k) => ({
    from: S.send.from + f,
    src: k % 2 ? 'paper-slide.mp3' : 'paper-move-quick.mp3',
    volume: 0.22 - k * 0.018,
    dur: 12,
    note: `row ${k + 1} lands in the sheet`,
  })),
  { from: S.send.from + SEND_LANDS[5] + 8, src: 'click-camera.mp3', volume: 0.3, note: 'counter settles' },
  // outro: riser -> impact -> sparkle
  { from: S.outro.from - 4, src: 'whoosh-swirl.mp3', volume: 0.24, note: 'flash cut, elements fly in' },
  { from: S.outro.from + stampAt - 35, src: 'power-up-electronic.mp3', volume: 0.22, dur: 36, note: 'build into the wordmark' },
  { from: S.outro.from + stampAt, src: 'impact-deep-whoosh.mp3', volume: 0.3, note: 'wordmark stamps (loudest effect)' },
  { from: S.outro.from + stampAt + 16, src: 'shimmer-sparkle-sweep.mp3', volume: 0.2, note: 'rule draws' },
];

export const Sfx: React.FC = () => (
  <>
    {SFX.map((c, i) => (
      <Sequence
        key={i}
        name={`sfx ${c.src}`}
        from={Math.max(0, c.from - (PEAK_F[c.src] ?? 0) - OUTPUT_AUDIO_OFFSET_F)}
        durationInFrames={(c.dur ?? 90) + (PEAK_F[c.src] ?? 0)}
      >
        {/* 4-frame fade at the end of each window so truncated samples never click */}
        <Audio
          src={staticFile(`audio/${c.src}`)}
          volume={(f) => c.volume * Math.min(1, Math.max(0, ((c.dur ?? 90) + (PEAK_F[c.src] ?? 0) - f) / 4))}
        />
      </Sequence>
    ))}
  </>
);
