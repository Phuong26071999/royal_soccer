import React, { useCallback, useEffect, useRef, useState } from 'react';
import { THEME_MUSIC, useActiveTheme } from '../theme';

const KEY = 'soccer-music-off';
const BASE = process.env.PUBLIC_URL || '';

const savedOff = () => {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

/** Plays the active theme's song (THEME_MUSIC) once the page has finished loading, and nothing for a theme without one.
 *  Browsers refuse sound before the visitor touches the page, so when the first try is blocked it starts on the first tap / key press.
 *  The round button pauses or resumes it; that choice is remembered. */
export const ThemeMusic = ({ ready }: { ready: boolean }) => {
  const theme = useActiveTheme();
  const track = THEME_MUSIC[theme];
  const audio = useRef<HTMLAudioElement | null>(null);
  const [off, setOff] = useState(savedOff);
  const [playing, setPlaying] = useState(false);
  const src = track ? `${BASE}/${track.src}` : '';

  // one <audio> per song; switching themes swaps it and stops the old one
  useEffect(() => {
    if (!src) return undefined;
    const el = new Audio(src);
    el.loop = true;
    el.preload = 'auto';
    el.volume = 0.6;
    const sync = () => setPlaying(!el.paused);
    el.addEventListener('play', sync);
    el.addEventListener('pause', sync);
    audio.current = el;
    return () => {
      el.pause();
      el.removeEventListener('play', sync);
      el.removeEventListener('pause', sync);
      audio.current = null;
      setPlaying(false);
    };
  }, [src]);

  // start after loading; if the browser blocks it, retry on the first interaction
  useEffect(() => {
    const el = audio.current;
    if (!el || !ready || off) {
      if (el && off) el.pause();
      return undefined;
    }
    let cancelled = false;
    const events = ['pointerdown', 'keydown', 'touchend'] as const;
    const stop = () => events.forEach((e) => window.removeEventListener(e, kick));
    function kick() {
      if (cancelled) return;
      el!.play().then(stop, () => undefined);
    }
    el.play().catch(() => {
      if (!cancelled) events.forEach((e) => window.addEventListener(e, kick));
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [src, ready, off]);

  const toggle = useCallback(() => {
    const el = audio.current;
    if (!el) return;
    const next = !el.paused;
    if (next) el.pause();
    else el.play().catch(() => undefined);
    setOff(next);
    try {
      window.localStorage.setItem(KEY, next ? '1' : '0');
    } catch {
      // not remembered
    }
  }, []);

  if (!track || !ready) return null;
  return (
    <button
      type="button"
      className={`sc-music${playing ? ' on' : ''}`}
      onClick={toggle}
      aria-pressed={playing}
      aria-label={playing ? 'Tắt nhạc nền' : 'Bật nhạc nền'}
      title={`${playing ? 'Tắt' : 'Bật'} nhạc: ${track.title}`}
    >
      <i className={`bx ${playing ? 'bx-volume-full' : 'bx-volume-mute'}`} aria-hidden="true" />
    </button>
  );
};
