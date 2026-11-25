import { useCallback, useState } from 'react';
import viceScene from './vice-bg.svg';
import neonScene from './images/neon-sport-bg.jpg';
import goldScene from './images/royal-gold-bg.jpg';

/** To add a theme: add its id here and to THEMES, then declare its tokens on :root[data-sc-theme="<id>"] (see theme-sport.scss). */
export type ThemeId = 'night' | 'vice' | 'neon' | 'gold';

export interface ThemeOption {
  id: ThemeId;
  label: string;
  /** Swatch shown on the switch button. */
  swatch: string;
  /** Browser UI colour (mobile address bar). */
  color: string;
  /** One-line description shown on the theme card. */
  desc: string;
  /** Colours shown as chips on the card: [background, surface, accent, text]. */
  palette: [string, string, string, string];
  /** Fixed colours for the miniature preview, so it looks the same whichever theme is active. */
  preview: { bg: string; veil: string; surface: string; accent: string; ink: string; scene?: string; hero: string };
}

export const THEMES: ThemeOption[] = [
  { id: 'night', label: 'Sân đêm', swatch: 'linear-gradient(135deg, #17492f 0%, #c8f031 100%)', color: '#0b1912',
    desc: 'Mặc định: xanh sân cỏ về đêm, điểm nhấn vàng chanh.', palette: ['#0b1912', '#11241a', '#c8f031', '#ecf6ee'],
    preview: { bg: '#0b1912', veil: 'rgba(11,25,18,.1)', surface: 'rgba(17,36,26,.92)', accent: '#c8f031', ink: '#142006', hero: 'linear-gradient(120deg,#1b4430,#14412a)' } },
  { id: 'vice', label: 'Vice City', swatch: 'linear-gradient(135deg, #ff4fb0 0%, #ff9a4d 55%, #19e3ff 100%)', color: '#12062b',
    desc: 'Hoàng hôn neon hồng cam, cọ và mặt trời kẻ sọc.', palette: ['#12062b', '#1f0a47', '#ff4fb0', '#fff1fb'],
    preview: { bg: '#12062b', veil: 'rgba(12,3,32,.1)', surface: 'rgba(31,10,71,.92)', accent: '#ff4fb0', ink: '#2b0420', scene: viceScene, hero: 'linear-gradient(120deg,#5a1a86,#ff4fb0)' } },
  { id: 'neon', label: 'Neon Sport', swatch: 'linear-gradient(135deg, #15181d 0%, #15181d 45%, #c6ff00 46%)', color: '#0d0f12',
    desc: 'Thể thao đường phố: sân đêm, đèn pha và lime neon.', palette: ['#0d0f12', '#1b1e24', '#c6ff00', '#ffffff'],
    preview: { bg: '#0d0f12', veil: 'rgba(10,12,15,.1)', surface: 'rgba(27,30,36,.9)', accent: '#c6ff00', ink: '#0d0f12', scene: neonScene, hero: 'linear-gradient(120deg,#1d2410,#2b3a0a)' } },
  { id: 'gold', label: 'Royal Gold', swatch: 'linear-gradient(135deg, #0a0a0a 0%, #2a2312 40%, #ffd700 100%)', color: '#0a0a0a',
    desc: 'Đen và vàng kim loại, phong cách câu lạc bộ và thẻ cầu thủ.', palette: ['#0a0a0a', '#1c1c1c', '#d4af37', '#ffffff'],
    preview: { bg: '#0a0a0a', veil: 'rgba(8,7,4,.1)', surface: 'rgba(28,28,28,.92)', accent: '#d4af37', ink: '#1a1405', scene: goldScene, hero: 'linear-gradient(120deg,#2a2312,#a8841f)' } },
];

const KEY = 'soccer-theme';
const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);

function stored(): ThemeId {
  try {
    const v = window.localStorage.getItem(KEY);
    if (isTheme(v)) return v;
  } catch {
    // private mode or blocked storage: fall back to the default
  }
  return 'night';
}

/** Sets <html data-sc-theme> (the CSS variables switch on it) and the browser UI colour. */
export function applyTheme(id: ThemeId) {
  document.documentElement.setAttribute('data-sc-theme', id);
  const color = THEMES.find((t) => t.id === id)!.color;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = color;
}

// Apply before the first paint so the page never flashes the wrong theme.
if (typeof document !== 'undefined') applyTheme(stored());

export function useTheme(): [ThemeId, (id: ThemeId) => void] {
  const [theme, setThemeState] = useState<ThemeId>(stored);
  const setTheme = useCallback((id: ThemeId) => {
    setThemeState(id);
    applyTheme(id);
    try {
      window.localStorage.setItem(KEY, id);
    } catch {
      // not persisted, still applied for this visit
    }
  }, []);
  return [theme, setTheme];
}
