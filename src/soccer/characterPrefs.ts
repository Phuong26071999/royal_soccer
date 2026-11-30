import { useCallback, useEffect, useState } from 'react';

/** Viewer preference shared by the 3D preview and the customisation panel (remembered per browser). The base and background are saved per member in their look. */
export interface StudioPrefs {
  pose: string;
}

const KEY = 'sc-char-studio';
const EVENT = 'sc-char-studio-change';
const DEFAULT: StudioPrefs = { pose: 'ballControl' };

function read(): StudioPrefs {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT, ...JSON.parse(raw) };
  } catch {
    // blocked storage: defaults
  }
  return DEFAULT;
}

let current = read();

export function useStudioPrefs(): [StudioPrefs, (patch: Partial<StudioPrefs>) => void] {
  const [prefs, setPrefs] = useState<StudioPrefs>(current);
  useEffect(() => {
    const on = () => setPrefs(current);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  const update = useCallback((patch: Partial<StudioPrefs>) => {
    current = { ...current, ...patch };
    try { window.localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* not remembered */ }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [prefs, update];
}
