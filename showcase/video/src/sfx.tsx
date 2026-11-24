// SFX pin table (sound-design.md §4.1): one row per picture action, `from` always relative
// to SHOTS so a timeline shift moves the sound with it. Film vocabulary only (S1):
// whoosh = camera/cut, impact = landing, riser = build, sparkle (light/) = light effect;
// real-object foley (lens focus, marker, paper, camera click) where the picture shows it.
// Files are Mixkit SFX from the video-shotcraft library (free for commercial use;
// see public/audio/ATTRIBUTION.md).
import React from 'react';
import { Audio, Sequence, staticFile } from 'remotion';
import { SHOTS } from './timeline';
import { SCAN_LOCK_FRAMES } from './scenes/SceneScan';

// AAC priming makes the muxed audio ~1.28 f late (sound-design §4.6, measured for
// Remotion 4.x + AAC 48 kHz). Not re-measured on this machine: pull every cue 1 f earlier.
const OUTPUT_AUDIO_OFFSET_F = 1;
// Sample peak lag (frames from file start to the audible hit), from sound-design §4.6.
// Files not listed are short transients assumed to peak at the head (not measured here).
const PEAK_F: Record<string, number> = { 'paper-slide.mp3': 10, 'impact-deep-whoosh.mp3': 2 };

type Cue = { from: number; src: string; volume: number; dur?: number; note: string };

const S = SHOTS;
const SCAN_LOCKS = SCAN_LOCK_FRAMES;
const EXPORT_LANDS = [6, 16, 26, 36, 46, 56].map((c) => c + 22);

export const SFX: Cue[] = [
  // S1 open
  { from: S.open.from + 6, src: 'swoosh-quick.mp3', volume: 0.32, note: 'logo + title words slide in' },
  { from: S.open.from + 70, src: 'sparkle-touch.mp3', volume: 0.22, note: 'subtitle lands, brand line complete' },
  // S2 documents
  // row landings stay silent (row-embed card: the accent seam is the "visual foley")
  { from: S.documents.from, src: 'transition-soft.mp3', volume: 0.45, note: 'cut into the documents list' },
  // S3 scan
  { from: S.scan.from - 4, src: 'whoosh-fast.mp3', volume: 0.35, note: 'flash cut into the invoice' },
  { from: S.scan.from + 8, src: 'data-scan.mp3', volume: 0.32, dur: 84, note: 'scan line sweeps the invoice' },
  ...SCAN_LOCKS.map((f, k) => ({
    from: S.scan.from + f,
    src: k % 2 ? 'camera-lens-shutter.mp3' : 'camera-autofocus.mp3', // two samples, alternating
    volume: 0.4 - k * 0.04,
    dur: 10,
    note: `viewfinder ${k + 1} locks`,
  })),
  { from: S.scan.from + 104, src: 'swoosh-slow.mp3', volume: 0.3, dur: 30, note: 'pull back to the full review page' },
  // S4 title
  { from: S.title.from, src: 'swoosh-quick.mp3', volume: 0.35, note: 'title card enters' },
  { from: S.title.from + 32, src: 'marker-pen-line.mp3', volume: 0.5, dur: 14, note: 'marker under "unsure"' },
  // S5 flagged field
  { from: S.flag.from + 32, src: 'zoom-air-fast.mp3', volume: 0.3, note: 'spotlight locks, push-in' },
  { from: S.flag.from + 48, src: 'air-whoosh-powerful.mp3', volume: 0.4, note: 'field lifts off' },
  { from: S.flag.from + 60, src: 'sparkle-wand.mp3', volume: 0.3, note: 'amber beam lap 1' },
  { from: S.flag.from + 128, src: 'transition-snap.mp3', volume: 0.4, note: 'field reseats' },
  // S6 rules
  { from: S.rules.from - 4, src: 'whoosh-fast.mp3', volume: 0.35, note: 'flash cut to Acme' },
  { from: S.rules.from + 8, src: 'chalk-line.mp3', volume: 0.42, dur: 40, note: 'pen traces the issue card' },
  { from: S.rules.from + 48, src: 'switch-click-quick.mp3', volume: 0.45, note: 'outline closes' },
  // S7 exports
  { from: S.exports.from, src: 'transition-soft.mp3', volume: 0.45, note: 'cut to exports' },
  ...EXPORT_LANDS.map((f, k) => ({
    from: S.exports.from + f,
    src: k % 2 ? 'paper-slide.mp3' : 'paper-move-quick.mp3',
    volume: 0.32 - k * 0.025,
    dur: 12,
    note: `export row ${k + 1} lands on the stack`,
  })),
  { from: S.exports.from + 56 + 22 + 8, src: 'click-camera.mp3', volume: 0.55, note: 'counter settles on 6' },
  // S8 outro: riser -> impact -> sparkle
  { from: S.outro.from - 4, src: 'whoosh-swirl.mp3', volume: 0.32, note: 'flash cut, elements fly in' },
  { from: S.outro.from + 7, src: 'power-up-electronic.mp3', volume: 0.38, dur: 36, note: 'build into the wordmark (riser; cut at the impact)' },
  { from: S.outro.from + 42, src: 'impact-deep-whoosh.mp3', volume: 0.55, note: 'wordmark stamps (loudest)' },
  { from: S.outro.from + 58, src: 'shimmer-sparkle-sweep.mp3', volume: 0.3, note: 'rule draws' },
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
        <Audio src={staticFile(`audio/${c.src}`)} volume={c.volume} />
      </Sequence>
    ))}
  </>
);
