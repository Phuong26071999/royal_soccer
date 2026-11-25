import { useCallback, useState } from 'react';

export type ThemeId = 'night' | 'vice';

export interface ThemeOption {
  id: ThemeId;
  label: string;
  /** Swatch shown on the switch button. */
  swatch: string;
  /** Browser UI colour (mobile address bar). */
  color: string;
}

export const THEMES: ThemeOption[] = [
  { id: 'night', label: 'Sân đêm', swatch: 'linear-gradient(135deg, #17492f 0%, #c8f031 100%)', color: '#0b1912' },
  { id: 'vice', label: 'Vice City', swatch: 'linear-gradient(135deg, #ff4fb0 0%, #ff9a4d 55%, #19e3ff 100%)', color: '#12062b' },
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
