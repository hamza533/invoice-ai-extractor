// Design tokens taken from ui/tailwind.config.ts and ui/app/layout.tsx.
import React, { useEffect, useState } from 'react';
import { continueRender, delayRender } from 'remotion';

export const C = {
  bg: '#faf8ff',
  surfaceLow: '#f2f3ff',
  surface: '#eaedff',
  card: '#ffffff',
  ink: '#131b2e',
  muted: '#434655',
  outline: '#c3c6d7',
  primary: '#2563eb',
  primaryDeep: '#004ac6',
  primarySoft: '#dbe1ff',
  amber: '#f59e0b',
  amberSoft: '#fde68a',
  rose: '#e11d48',
  emerald: '#10b981',
  slate900: '#0f172a',
};

export const INTER = 'Inter, system-ui, sans-serif';
export const MONO = '"JetBrains Mono", ui-monospace, monospace';
export const ICONS = '"Material Symbols Outlined"';

const FONT_CSS =
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;600&family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0..1,0&display=block';

/** Loads the product's fonts before the first frame renders. */
export const useFonts = () => {
  const [handle] = useState(() => delayRender('Loading fonts'));
  useEffect(() => {
    const done = () => continueRender(handle);
    if (document.querySelector('link[data-showcase-fonts]')) {
      document.fonts.ready.then(done);
      return;
    }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = FONT_CSS;
    link.dataset.showcaseFonts = '1';
    link.onload = () => {
      Promise.all([
        document.fonts.load(`600 40px Inter`),
        document.fonts.load(`700 40px Inter`),
        document.fonts.load(`800 40px Inter`),
        document.fonts.load(`500 40px "JetBrains Mono"`),
        document.fonts.load(`600 40px "JetBrains Mono"`),
        document.fonts.load(`40px ${ICONS}`, 'receipt_long'),
      ])
        .then(done)
        .catch(done);
    };
    link.onerror = done;
    document.head.appendChild(link);
  }, [handle]);
};

/** The product logo: blue rounded square with the receipt icon (app-shell.tsx Logo). */
export const LogoMark: React.FC<{ size: number }> = ({ size }) => (
  <span
    style={{
      width: size,
      height: size,
      borderRadius: size * 0.25,
      background: C.primary,
      color: '#fff',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      boxShadow: `0 ${size * 0.06}px ${size * 0.18}px rgba(37,99,235,0.28)`,
      flexShrink: 0,
    }}
  >
    <span
      style={{
        fontFamily: ICONS,
        fontSize: size * 0.62,
        lineHeight: 1,
        fontVariationSettings: '"FILL" 0, "wght" 400, "GRAD" 0, "opsz" 24',
      }}
    >
      receipt_long
    </span>
  </span>
);
