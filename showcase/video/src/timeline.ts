// The voice-over drives the timeline: every shot is as long as its narration plus breathing
// room, and story beats (the typo, the fix, the wordmark) land on the words that name them.
// SHOTS stays the single source of truth; subtitles, cuts and SFX derive from it.
import type React from 'react';
import vo from '../public/vo/durations.json';
import { SceneProblemPile, PILE_LAST_LAND } from './scenes/SceneProblemPile';
import { SceneProblemTyping, TYPING_END } from './scenes/SceneProblemTyping';
import { SceneBrand } from './scenes/SceneBrand';
import { SceneDocuments } from './scenes/SceneDocuments';
import { SceneScan } from './scenes/SceneScan';
import { SceneFlag, flagDuration } from './scenes/SceneFlag';
import { SceneRules } from './scenes/SceneRules';
import { SceneSend, SEND_LAST_LAND } from './scenes/SceneSend';
import { SceneOutro, outroDuration } from './scenes/SceneOutro';

export const FPS = 30;
type LineId = keyof typeof vo;
const f = (id: LineId) => Math.ceil((vo as Record<string, number>)[id] * FPS);

export type ShotName =
  | 'pile'
  | 'typing'
  | 'brand'
  | 'documents'
  | 'scan'
  | 'flag'
  | 'rules'
  | 'send'
  | 'outro';

type Shot = {
  duration: number;
  Comp: React.FC<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  props?: Record<string, number>;
  lines: { id: LineId; at: number }[]; // voice lines, shot-relative start frames
};

// shot-relative beats
// the pile cuts as soon as it settles; line 01 carries over into the typing shot
const PILE_DUR = Math.max(PILE_LAST_LAND + 15, 150);
const vo02At = Math.max(8, 10 + f('01-problem') - PILE_DUR + 10);
const mismatchAt = Math.max(TYPING_END + 6, Math.round(vo02At + f('02-risk') * 0.55));
const vo07At = 6 + f('06-unsure') + 10;
const fixAt = vo07At + 6;
const stampAt = 6 + f('10-outcome') + 16;

const SHOT_LIST: [ShotName, Shot][] = [
  ['pile', { duration: PILE_DUR, Comp: SceneProblemPile, lines: [{ id: '01-problem', at: 10 }] }],
  ['typing', { duration: Math.max(vo02At + f('02-risk') + 30, mismatchAt + 50), Comp: SceneProblemTyping, props: { mismatchAt }, lines: [{ id: '02-risk', at: vo02At }] }],
  ['brand', { duration: Math.max(12 + f('03-meet') + 36, 84), Comp: SceneBrand, lines: [{ id: '03-meet', at: 12 }] }],
  ['documents', { duration: Math.max(6 + f('04-drop') + 20, 120), Comp: SceneDocuments, lines: [{ id: '04-drop', at: 6 }] }],
  ['scan', { duration: Math.max(10 + f('05-reads') + 20, 150), Comp: SceneScan, lines: [{ id: '05-reads', at: 10 }] }],
  [
    'flag',
    {
      duration: Math.max(flagDuration(fixAt), vo07At + f('07-fix') + 30),
      Comp: SceneFlag,
      props: { fixAt },
      lines: [
        { id: '06-unsure', at: 6 },
        { id: '07-fix', at: vo07At },
      ],
    },
  ],
  ['rules', { duration: Math.max(6 + f('08-catch') + 30, 150), Comp: SceneRules, lines: [{ id: '08-catch', at: 6 }] }],
  ['send', { duration: Math.max(6 + f('09-send') + 30, SEND_LAST_LAND + 40), Comp: SceneSend, lines: [{ id: '09-send', at: 6 }] }],
  [
    'outro',
    {
      duration: outroDuration(stampAt, f('11-brand')),
      Comp: SceneOutro,
      props: { stampAt, duration: outroDuration(stampAt, f('11-brand')) },
      lines: [
        { id: '10-outcome', at: 6 },
        { id: '11-brand', at: stampAt + 8 }, // after the stamp's impact, so the name isn't masked
      ],
    },
  ],
];

export const SHOTS = (() => {
  let from = 0;
  const out = {} as Record<ShotName, Shot & { from: number }>;
  for (const [name, shot] of SHOT_LIST) {
    out[name] = { ...shot, from };
    from += shot.duration;
  }
  return out;
})();

export const TOTAL_FRAMES = Object.values(SHOTS).reduce((n, s) => n + s.duration, 0);

// Voice lines on the absolute timeline
export const VO_LINES = Object.values(SHOTS).flatMap((s) =>
  s.lines.map((l) => ({ id: l.id, from: s.from + l.at, duration: f(l.id) })),
);

// Subtitles = the spoken words. Long lines are split at a sentence or comma break near the
// middle, each half timed by its share of characters.
import script from '../vo/script.json';
const TEXT = Object.fromEntries(script.lines.map((l) => [l.id, l.text])) as Record<string, string>;
const MAX = 46; // ~1,300 px at 56 px Inter: fits the frame with margins

function split(text: string): string[] {
  if (text.length <= MAX) return [text];
  const mid = text.length / 2;
  // prefer a sentence or comma break near the middle; fall back to the nearest space
  // never leave a part shorter than 14 characters (it would flash by)
  const ok = (i: number) => i >= 14 && text.length - i >= 14;
  const punct = [...text.matchAll(/[.,:] /g)].map((m) => (m.index ?? 0) + 1).filter(ok);
  const spaces = [...text.matchAll(/ /g)].map((m) => m.index ?? 0).filter(ok);
  const near = (list: number[]) =>
    list.reduce((best, b) => (Math.abs(b - mid) < Math.abs(best - mid) ? b : best), -1e9);
  let at = near(punct);
  if (!punct.length || Math.abs(at - mid) > text.length * 0.3) at = near(spaces);
  return [...split(text.slice(0, at).trim()), ...split(text.slice(at).trim())];
}

// One subtitle pill per spoken line: it fades in and out once, and its text swaps in place
// at each split (no blink mid-sentence). The closing line has no subtitle: the tagline is
// already on screen.
export const SUBTITLES = VO_LINES.filter((line) => line.id !== '11-brand').map((line) => {
  const texts = split(TEXT[line.id]);
  const total = texts.reduce((n, p) => n + p.length, 0);
  let at = 0;
  const parts = texts.map((text) => {
    const part = { text, at };
    at += Math.round((line.duration * text.length) / total);
    return part;
  });
  return { from: line.from, duration: line.duration + 8, parts };
});

// Cool-white flashes straddling hard cuts (Sequence from = cut − 5).
export const FLASH_CUTS: number[] = [SHOTS.brand.from, SHOTS.flag.from, SHOTS.outro.from];
