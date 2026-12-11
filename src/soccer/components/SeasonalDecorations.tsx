import React from 'react';
import { useActiveTheme } from '../theme';

/** Purely decorative seasonal extras (Giáng Sinh / Tết). Nothing here carries data or is interactive:
 *  everything is aria-hidden with pointer-events none (see theme-seasonal.scss), and it renders nothing for other themes. */

const BASE = process.env.PUBLIC_URL || '';
export const seasonalAsset = (name: string) => `${BASE}/seasonal/${name}`;

// Fixed, hand-picked spreads so the fall looks natural and stays identical between renders.
const SNOW = [4, 11, 17, 24, 31, 38, 45, 52, 59, 66, 73, 80, 87, 94];
const PETALS = [6, 15, 26, 37, 48, 58, 68, 78, 88, 95];

const Particle = ({ i, x, kind }: { i: number; x: number; kind: string }) => (
  <span
    className={`sc-fall sc-fall-${kind}`}
    style={{ '--x': `${x}%`, '--d': `${(kind === 'snow' ? 11 : 15) + (i % 5) * 2}s`, '--delay': `${-(i * 1.9) % 14}s`, '--s': `${1.4 + (i % 3) * 0.5}rem`, '--sway': `${i % 2 ? 3 : -3}rem` } as React.CSSProperties}
  />
);

/** Falling snow (Giáng Sinh) or plum / peach blossom (Tết) behind the content; CSS transforms only. */
export const SeasonalDecorations = () => {
  const theme = useActiveTheme();
  if (theme !== 'christmas' && theme !== 'tet') return null;
  const snow = theme === 'christmas';
  return (
    <div className="sc-season-fx" aria-hidden="true">
      {(snow ? SNOW : PETALS).map((x, i) => (
        <Particle key={x} i={i} x={x} kind={snow ? 'snow' : i % 2 ? 'dao' : 'mai'} />
      ))}
    </div>
  );
};

/** Small ornaments on the team photo banner: swaying lanterns (Tết); holly/gold corner frames (Giáng Sinh). */
export const SeasonalHeroAccent = () => {
  const theme = useActiveTheme();
  if (theme === 'christmas') {
    return (
      <span className="sc-season-hero" aria-hidden="true">
        <img className="sc-hero-frame tl" src={seasonalAsset('christmas/frame-tl.png')} alt="" draggable={false} />
        <img className="sc-hero-frame br" src={seasonalAsset('christmas/frame-br.webp')} alt="" draggable={false} />
      </span>
    );
  }
  if (theme === 'tet') {
    return (
      <span className="sc-season-hero" aria-hidden="true">
        <img className="sc-hero-lantern l1" src={seasonalAsset('tet/lantern.svg')} alt="" draggable={false} />
        <img className="sc-hero-lantern l2" src={seasonalAsset('tet/lantern.svg')} alt="" draggable={false} />
      </span>
    );
  }
  return null;
};

/** Headline shown on the team photo in a seasonal theme; the default theme keeps its own caption. */
export const useSeasonalHeadline = (fallback: string): string => {
  const theme = useActiveTheme();
  if (theme === 'christmas') return 'Giáng Sinh Sân Cỏ';
  if (theme === 'tet') return 'Xuân Trên Sân Cỏ';
  return fallback;
};

/** Subtitle line under the headline, only in seasonal themes. */
export const useSeasonalSubtitle = (): string => {
  const theme = useActiveTheme();
  if (theme === 'christmas') return 'Cùng nhau cháy hết mình mùa lễ hội';
  if (theme === 'tet') return 'Khai xuân rực lửa • Thi đấu đoàn kết • Một năm mới bứt phá';
  return '';
};
