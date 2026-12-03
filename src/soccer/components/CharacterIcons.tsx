import React from 'react';

/** Small line icons for the accessory option cards (glasses, tattoos, bands, gloves). They mirror the 3D options. */

const base = { width: 56, height: 36, viewBox: '0 0 56 36', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };

export const NoneIcon = () => <svg {...base}><circle cx="28" cy="18" r="11" /><path d="M20 26 36 10" /></svg>;

export const GlassesIcon = ({ kind }: { kind: number }) => {
  if (kind === 1) return <svg {...base}><circle cx="16" cy="19" r="9" /><circle cx="40" cy="19" r="9" /><path d="M25 17q3-3 6 0M7 17 2 13M49 17l5-4" /></svg>;
  if (kind === 2) return <svg {...base}><rect x="6" y="11" width="18" height="14" rx="3" /><rect x="32" y="11" width="18" height="14" rx="3" /><path d="M24 15q4-3 8 0M6 14 2 11M50 14l4-3" /></svg>;
  if (kind === 3) return <svg {...base} fill="currentColor"><path d="M5 12h19l-2 10q-1 4-5 4H11q-4 0-5-4zM32 12h19l-1 10q-1 4-5 4H39q-4 0-5-4z" /><path d="M24 15q4-3 8 0" fill="none" /></svg>;
  return <NoneIcon />;
};

export const TattooIcon = ({ kind }: { kind: number }) => {
  if (kind === 1) return <svg {...base}><path d="M14 8c6 3 22 3 28 0M13 16c7 3 23 3 30 0M14 24c6 3 22 3 28 0" /></svg>;
  if (kind === 2) return <svg {...base}><path d="M10 8l8 4-8 4 8 4-8 4 8 4M24 8l8 4-8 4 8 4-8 4 8 4M38 8l8 4-8 4 8 4-8 4 8 4" strokeWidth="2" /></svg>;
  if (kind === 3) return <svg {...base}><path d="M12 6c4 8 4 16 0 24M24 6c4 8 4 16 0 24M36 6c4 8 4 16 0 24" /></svg>;
  if (kind === 4) return <svg {...base}><path d="M14 12 28 24 42 12M18 8l10 10 10-10" /></svg>;
  if (kind === 5) return <svg {...base}><path d="M28 6c6 8 8 12 0 20-8-8-6-12 0-20z" /><path d="M36 12l8-3M36 18l8 0" /></svg>;
  return <NoneIcon />;
};

/** Captain's armband: a coloured band with a black "C". */
export const ArmbandIcon = ({ color }: { color: string }) => (
  <svg {...base} stroke="none">
    <rect x="4" y="7" width="48" height="22" rx="8" fill={color} />
    <rect x="4" y="7" width="48" height="4" fill="#16181d" opacity=".8" />
    <rect x="4" y="25" width="48" height="4" fill="#16181d" opacity=".8" />
    <text x="28" y="24" textAnchor="middle" fontSize="15" fontWeight="800" fill="#16181d" fontFamily="Impact, sans-serif">C</text>
  </svg>
);

export const WristbandIcon = ({ color }: { color: string }) => (
  <svg {...base} stroke="none"><ellipse cx="28" cy="18" rx="17" ry="11" fill={color} /><ellipse cx="28" cy="18" rx="9" ry="5" fill="#0c1a13" opacity=".55" /></svg>
);

export const GloveIcon = ({ kind }: { kind: number }) => {
  if (!kind) return <NoneIcon />;
  const c = kind === 1 ? '#b6ff3b' : '#f4f4f4';
  return (
    <svg {...base} stroke="none">
      <path d="M17 30V15q0-3 3-3t3 3V8q0-3 3-3t3 3v-1q0-3 3-3t3 3V9q0-3 3-3t3 3v13q0 8-7 8z" fill={c} />
      <rect x="17" y="29" width="22" height="5" rx="2" fill="#16181d" />
    </svg>
  );
};
