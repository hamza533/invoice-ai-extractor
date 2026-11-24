import React from 'react';
import { AbsoluteFill, Sequence } from 'remotion';
import { Caption, FlashCut } from './lib/Overlays';
import { Sfx } from './sfx';
import { C, useFonts } from './theme';
import { CAPTIONS, FLASH_CUTS, SHOTS } from './timeline';

export { TOTAL_FRAMES } from './timeline';

export const Main: React.FC<{ sfx?: boolean }> = ({ sfx = true }) => {
  useFonts();
  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      {Object.entries(SHOTS).map(([name, s]) => (
        <Sequence key={name} name={name} from={s.from} durationInFrames={s.duration}>
          <s.Comp />
        </Sequence>
      ))}
      {CAPTIONS.map((c, i) => (
        <Sequence
          key={`cap-${i}`}
          name={`caption-${c.shot}`}
          from={SHOTS[c.shot].from + c.at}
          durationInFrames={c.duration}
        >
          <Caption text={c.text} duration={c.duration} />
        </Sequence>
      ))}
      {FLASH_CUTS.map((cut, i) => (
        <Sequence key={`flash-${i}`} name="flash" from={cut - 5} durationInFrames={10}>
          <FlashCut duration={10} />
        </Sequence>
      ))}
      {sfx ? <Sfx /> : null}
    </AbsoluteFill>
  );
};
