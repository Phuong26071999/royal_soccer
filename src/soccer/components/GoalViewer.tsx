import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HighlightSheet } from '../types';

// Same sync rules as goal-tracker's review page: the master angle plays, the others chase it when they drift more
// than DRIFT seconds, and get SEEK_COOLDOWN ms to buffer after each seek before being corrected again.
const DRIFT = 0.4;
const TICK = 200;
const SEEK_COOLDOWN = 1500;
// A play request that has not started after this long was blocked by the browser (sound without a tap): play muted.
const BLOCKED_AFTER = 2000;

/** The bits of the YouTube IFrame API player used here. */
interface YTPlayer {
  getCurrentTime(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  playVideo(): void;
  pauseVideo(): void;
  getPlayerState(): number;
  mute(): void;
  unMute(): void;
  destroy(): void;
}
declare global {
  interface Window { YT?: any; onYouTubeIframeAPIReady?: () => void }
}

let youtubeApi: Promise<void> | null = null;
function loadYouTubeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  if (!youtubeApi) {
    youtubeApi = new Promise((resolve, reject) => {
      const before = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { before?.(); resolve(); };
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.onerror = () => { youtubeApi = null; script.remove(); reject(new Error('youtube')); };
      document.head.appendChild(script);
    });
  }
  return youtubeApi;
}

/** Clock time: 5:03 under an hour, 1:57:05 from an hour on. */
const fmt = (t: number) => {
  const s = Math.max(0, Math.round(t));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};
const isPlaying = (p: YTPlayer) => [1, 3].includes(p.getPlayerState()); // PLAYING, BUFFERING

interface Props {
  sheet: HighlightSheet;
  title: string;
  onClose: () => void;
}

const GoalViewer = ({ sheet, title, onClose }: Props) => {
  const { videos, goals, teams, duration } = sheet;
  const boxes = useRef<(HTMLDivElement | null)[]>([]);
  const players = useRef<YTPlayer[]>([]);
  const master = useRef(0);
  const lastSeek = useRef<number[]>([]);
  const lastT = useRef<number | null>(null);
  const current = useRef<number | null>(null); // goal being played (index), null = free play
  const playAll = useRef(false);
  const wantPlay = useRef(0); // when play was asked for and has not started yet

  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [t, setT] = useState(goals.length ? goals[0].start : 0);
  const [playing, setPlaying] = useState(false);
  const [goal, setGoal] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const [muted, setMuted] = useState(false);
  const [out, setOut] = useState<boolean[]>(videos.map(() => false));
  // Full screen: the browser's own where it can (desktop, Android), else the viewer just fills the window (iPhone).
  const [full, setFull] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);

  const angleTime = useCallback((k: number, at: number) => at + videos[k].offset, [videos]);
  const covers = useCallback((k: number, at: number) => {
    const v = angleTime(k, at);
    return v >= 0 && v <= videos[k].duration;
  }, [angleTime, videos]);

  /** The angle with sound plays; the others are muted and follow it. */
  const setMaster = useCallback((k: number) => {
    master.current = k;
    players.current.forEach((p, i) => (i === k && !muted ? p.unMute() : p.mute()));
  }, [muted]);

  const seekAll = useCallback((to: number) => {
    const at = Math.max(0, Math.min(duration, to));
    if (!covers(master.current, at)) {
      const k = videos.findIndex((_, i) => covers(i, at));
      if (k >= 0) setMaster(k);
    }
    players.current.forEach((p, k) => {
      if (!covers(k, at)) return;
      p.seekTo(angleTime(k, at), true);
      lastSeek.current[k] = Date.now();
    });
    lastT.current = null;
    setT(at);
  }, [angleTime, covers, duration, setMaster, videos]);

  const play = useCallback(() => {
    const p = players.current[master.current];
    if (!p) return;
    wantPlay.current = Date.now();
    p.playVideo();
  }, []);
  const pause = useCallback(() => {
    wantPlay.current = 0;
    players.current.forEach((p) => p.pauseVideo());
  }, []);

  const playGoal = useCallback((i: number, inAll: boolean) => {
    current.current = i;
    playAll.current = inAll;
    setGoal(i);
    setAll(inAll);
    seekAll(goals[i].start);
    play();
  }, [goals, play, seekAll]);

  const stopAll = useCallback(() => {
    playAll.current = false;
    setAll(false);
  }, []);

  // Players: one YouTube iframe per angle, without its own controls (the timeline below drives them).
  useEffect(() => {
    let cancelled = false;
    const made: YTPlayer[] = [];
    loadYouTubeApi().then(() => Promise.all(videos.map((v, k) => new Promise<YTPlayer>((resolve) => {
      const host = boxes.current[k];
      if (!host || cancelled) return;
      const el = document.createElement('div');
      host.appendChild(el);
      const p: YTPlayer = new window.YT.Player(el, {
        videoId: v.youtubeId,
        playerVars: { controls: 0, disablekb: 1, rel: 0, playsinline: 1, iv_load_policy: 3, fs: 0 },
        events: { onReady: () => resolve(p) },
      });
      made.push(p);
    })))).then((ready) => {
      if (cancelled) return;
      players.current = ready;
      ready.forEach((p, k) => (k === 0 ? p.unMute() : p.mute()));
      const first = goals.length ? goals[0].start : 0;
      ready.forEach((p, k) => { if (covers(k, first)) p.seekTo(angleTime(k, first), true); });
      ready.forEach((p) => p.pauseVideo());
      setReady(true);
    }).catch(() => { if (!cancelled) setFailed(true); });
    const hosts = boxes.current.slice();
    return () => {
      cancelled = true;
      made.forEach((p) => { try { p.destroy(); } catch { /* already gone */ } });
      players.current = [];
      hosts.forEach((h) => { if (h) h.innerHTML = ''; });
    };
  }, [videos]); // eslint-disable-line react-hooks/exhaustive-deps

  // Followers chase the master; a goal clip stops at its end, or hands over to the next goal in "watch all".
  useEffect(() => {
    if (!ready) return undefined;
    const timer = window.setInterval(() => {
      const ps = players.current;
      const m = ps[master.current];
      if (!m) return;
      const now = m.getCurrentTime() - videos[master.current].offset;
      const on = isPlaying(m);
      if (on) wantPlay.current = 0;
      else if (wantPlay.current && Date.now() - wantPlay.current > BLOCKED_AFTER) {
        // Sound needs a tap on some phones: start muted and offer "Bật tiếng".
        wantPlay.current = 0;
        setMuted(true);
        m.mute();
        m.playVideo();
      }
      ps.forEach((p, k) => {
        if (k === master.current) return;
        if (!covers(k, now)) { if (isPlaying(p)) p.pauseVideo(); return; }
        if (Date.now() - (lastSeek.current[k] || 0) > SEEK_COOLDOWN && Math.abs(p.getCurrentTime() - angleTime(k, now)) > DRIFT) {
          p.seekTo(angleTime(k, now), true);
          lastSeek.current[k] = Date.now();
        }
        if (on && !isPlaying(p)) p.playVideo();
        if (!on && isPlaying(p)) p.pauseVideo();
      });
      const g = current.current === null ? null : goals[current.current];
      if (g && on && lastT.current !== null && lastT.current < g.end && now >= g.end) {
        const next = (current.current as number) + 1;
        if (playAll.current && next < goals.length) playGoal(next, true);
        else { pause(); stopAll(); }
        return;
      }
      lastT.current = now;
      setT(now);
      setPlaying(on);
      setOut((was) => {
        const next = videos.map((_, k) => !covers(k, now));
        return next.every((x, k) => x === was[k]) ? was : next;
      });
    }, TICK);
    return () => window.clearInterval(timer);
  }, [ready, videos, goals, covers, angleTime, playGoal, pause, stopAll]);

  useEffect(() => {
    // Escape leaves the window-filling mode first; the browser's own full screen handles Escape itself.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (full && !document.fullscreenElement) setFull(false);
      else if (!document.fullscreenElement) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, full]);

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === dialog.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, []);

  const toggleFull = () => {
    const el = dialog.current;
    if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
    if (full) { setFull(false); return; }
    if (el && el.requestFullscreen) el.requestFullscreen().catch(() => setFull(true));
    else setFull(true);
  };

  const toggle = () => {
    if (!ready) return;
    if (playing) { pause(); return; }
    // Paused at the end of a goal: replay it rather than run on into open play.
    if (current.current !== null && t >= goals[current.current].end - 0.5) playGoal(current.current, false);
    else play();
  };
  const watchAll = () => {
    if (!ready || !goals.length) return;
    if (all) { stopAll(); pause(); return; }
    playGoal(0, true);
  };
  const seekTimeline = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!ready) return;
    const box = e.currentTarget.getBoundingClientRect();
    const at = ((e.clientX - box.left) / box.width) * duration;
    const inside = goals.findIndex((g) => at >= g.start && at <= g.end);
    current.current = inside >= 0 ? inside : null;
    setGoal(current.current);
    stopAll();
    seekAll(at);
  };
  const unmute = () => {
    setMuted(false);
    players.current[master.current]?.unMute();
  };

  const pct = (x: number) => `${(Math.max(0, Math.min(duration, x)) / duration) * 100}%`;
  const label = (i: number) => {
    const g = goals[i];
    return `${fmt(g.start)} · bàn ${teams[g.team]} · ${g.score.replace('-', '–')}`;
  };

  return (
    <div className={`sc-overlay${full ? ' sc-gv-full-layer' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialog} className={`sc-dialog sc-gv${full ? ' full' : ''}`} role="dialog" aria-modal="true" aria-labelledby="sc-gv-title">
        <button type="button" className="sc-close sc-gv-close" onClick={onClose}><i className="bx bx-x" aria-hidden="true"></i>Đóng</button>
        <header className="sc-gv-head">
          <div>
            <h2 id="sc-gv-title">Bàn thắng</h2>
            <p className="sc-muted">{title}</p>
          </div>
          <p className="sc-gv-score" aria-label={`${teams.A} ${sheet.score.A}, ${teams.B} ${sheet.score.B}`}>
            <span>{teams.A}</span><b>{sheet.score.A}<i>–</i>{sheet.score.B}</b><span>{teams.B}</span>
          </p>
        </header>

        <div className={`sc-gv-players n${Math.min(videos.length, 2)}`}>
          {videos.map((v, k) => (
            <div key={v.youtubeId} className={`sc-gv-player${out[k] ? ' out' : ''}`}>
              <div className="sc-gv-frame" ref={(el) => { boxes.current[k] = el; }} />
              {out[k] && <p className="sc-gv-off">Góc này chưa / đã hết quay</p>}
              <span className="sc-gv-tag">Góc {k + 1}</span>
            </div>
          ))}
          {!ready && <p className="sc-gv-wait">{failed ? 'Không tải được YouTube. Kiểm tra mạng rồi mở lại.' : 'Đang tải video…'}</p>}
        </div>

        <div className="sc-gv-bar">
          <button type="button" className="sc-gv-play" onClick={toggle} disabled={!ready} aria-label={playing ? 'Tạm dừng' : 'Phát'}>
            <i className={`bx ${playing ? 'bx-pause' : 'bx-play'}`} aria-hidden="true"></i>
          </button>
          <span className="sc-gv-clock">{fmt(t)} / {fmt(duration)}</span>
          <button type="button" className="sc-gv-full-btn" onClick={toggleFull} aria-label={full ? 'Thu nhỏ' : 'Phóng to'} title={full ? 'Thu nhỏ' : 'Phóng to'}>
            <i className={`bx ${full ? 'bx-exit-fullscreen' : 'bx-fullscreen'}`} aria-hidden="true"></i>
          </button>
          {muted && <button type="button" className="sc-btn ghost small" onClick={unmute}><i className="bx bx-volume-full" aria-hidden="true"></i>Bật tiếng</button>}
          <button type="button" className="sc-btn small sc-gv-all" onClick={watchAll} disabled={!ready || !goals.length}>
            <i className={`bx ${all ? 'bx-stop' : 'bx-play-circle'}`} aria-hidden="true"></i>{all ? 'Dừng xem tất cả' : 'Xem tất cả bàn thắng'}
          </button>
        </div>

        <div className="sc-gv-timeline">
          <div className="sc-gv-track" onClick={seekTimeline}>
            {goals.map((g, i) => (
              <button key={g.n} type="button" className={`sc-gv-dot ${g.team === 'A' ? 'a' : 'b'}${goal === i ? ' on' : ''}`}
                style={{ left: pct(g.start) }} data-tip={label(i)} aria-label={label(i)} disabled={!ready}
                onClick={(e) => { e.stopPropagation(); playGoal(i, false); }} />
            ))}
            <span className="sc-gv-fill" style={{ width: pct(t) }} aria-hidden="true" />
            <span className="sc-gv-head-line" style={{ left: pct(t) }} aria-hidden="true" />
          </div>
        </div>

        <div className="sc-gv-lists">
          {(['A', 'B'] as const).map((side) => (
            <div key={side} className={`sc-gv-col ${side === 'A' ? 'a' : 'b'}`}>
              <h3>{teams[side]}<span>{sheet.score[side]} bàn thắng</span></h3>
              <ol className="sc-gv-list">
                {goals.map((g, i) => g.team !== side ? null : (
                  <li key={g.n}>
                    <button type="button" className={`${side === 'A' ? 'a' : 'b'}${goal === i ? ' on' : ''}`} disabled={!ready} onClick={() => playGoal(i, false)}>
                      <span className="n">{goals.slice(0, i).filter((x) => x.team === side).length + 1}</span>
                      <span className="when">{fmt(g.start)}</span>
                      <span className="who">{teams[g.team]}</span>
                      <b>{g.score.replace('-', '–')}</b>
                    </button>
                  </li>
                ))}
                {!goals.some((g) => g.team === side) && <li className="sc-muted sc-gv-none">Chưa có bàn thắng</li>}
              </ol>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default GoalViewer;
