// SHOTS is the single source of truth for timing; captions, cuts and SFX derive from it.
import type React from 'react';
import { SceneOpen, OPEN_DURATION } from './scenes/SceneOpen';
import { SceneDocuments, DOCUMENTS_DURATION } from './scenes/SceneDocuments';
import { SceneScan, SCAN_DURATION } from './scenes/SceneScan';
import { SceneTitle, TITLE_DURATION } from './scenes/SceneTitle';
import { SceneFlag, FLAG_DURATION } from './scenes/SceneFlag';
import { SceneRules, RULES_DURATION } from './scenes/SceneRules';
import { SceneExports, EXPORTS_DURATION } from './scenes/SceneExports';
import { SceneOutro, OUTRO_DURATION } from './scenes/SceneOutro';

const order = [
  ['open', SceneOpen, OPEN_DURATION],
  ['documents', SceneDocuments, DOCUMENTS_DURATION],
  ['scan', SceneScan, SCAN_DURATION],
  ['title', SceneTitle, TITLE_DURATION],
  ['flag', SceneFlag, FLAG_DURATION],
  ['rules', SceneRules, RULES_DURATION],
  ['exports', SceneExports, EXPORTS_DURATION],
  ['outro', SceneOutro, OUTRO_DURATION],
] as const;

export type ShotName = (typeof order)[number][0];

export const SHOTS = (() => {
  let from = 0;
  const out = {} as Record<ShotName, { from: number; duration: number; Comp: React.FC }>;
  for (const [name, Comp, duration] of order) {
    out[name] = { from, duration, Comp };
    from += duration;
  }
  return out;
})();

export const TOTAL_FRAMES = Object.values(SHOTS).reduce((n, s) => n + s.duration, 0);

// Narration (screen space, >= 56 px). `at` is relative to the shot start.
export const CAPTIONS: { shot: ShotName; at: number; duration: number; text: string }[] = [
  { shot: 'documents', at: 18, duration: 138, text: 'Drop in PDFs, scans and photos.' },
  { shot: 'scan', at: 120, duration: 58, text: '14 fields extracted, each with a confidence score.' },
  { shot: 'flag', at: 132, duration: 46, text: 'Low-confidence fields are flagged for you.' },
  { shot: 'rules', at: 60, duration: 88, text: 'Business rules catch totals that don’t add up.' },
  { shot: 'exports', at: 30, duration: 108, text: 'Approve, then export to CSV or send by webhook.' },
];

// Cool-white flashes straddling three hard cuts (Sequence from = cut − 5).
export const FLASH_CUTS: number[] = [SHOTS.scan.from, SHOTS.rules.from, SHOTS.outro.from];
