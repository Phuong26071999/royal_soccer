import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PlayerOpts, loadCharacter3d } from '../character3dClient';
import { backdropUrl } from '../characterBackdrop';
import { useStudioPrefs } from '../characterPrefs';
import { stageOf } from '../character';

interface Controller {
  update: (opts: PlayerOpts) => Promise<void>;
  setPose: (name: string) => void;
  setView: (v: string) => void;
  reset: () => void;
  zoom: (f: number) => void;
  setSpin: (on: boolean) => void;
  setPaused: (on: boolean) => void;
  turn: (delta: number) => void;
  setPlatform: (kind: string) => void;
  capture: () => string;
  dispose: () => void;
}

interface Props extends PlayerOpts {
  /** Shown inside the page (the member dialog) instead of a full-screen window. */
  inline?: boolean;
  onClose?: () => void;
}

const VIEWS: Array<[string, string]> = [['front', 'Trước'], ['right', 'Phải'], ['back', 'Sau'], ['left', 'Trái']];
const reducedMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Saves a data URL as a file. */
function download(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}

/**
 * 3D player on a stadium background: turn (drag / one finger), zoom (wheel / pinch / buttons), front-back-sides, reset, pause, PNG export.
 * The scene is created once; changing the look, pose, background or platform only updates it in place.
 */
const CharacterViewer = ({ inline = false, onClose, ...opts }: Props) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctl = useRef<Controller | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [spinning, setSpinning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [prefs] = useStudioPrefs();
  const st = stageOf(opts.look);
  const stageRef = useRef(st);
  stageRef.current = st;
  const optsRef = useRef<PlayerOpts>(opts);
  optsRef.current = opts;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // create the viewer once
  useEffect(() => {
    let alive = true;
    let handle: Controller | null = null;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const reduced = reducedMotion();
    loadCharacter3d()
      .then((lib) => lib.createViewer(canvas, optsRef.current, { pose: prefsRef.current.pose, spin: !inline, reducedMotion: reduced }))
      .then((v: Controller) => {
        if (!alive) { v.dispose(); return; }
        handle = v;
        ctl.current = v;
        v.setPlatform(stageRef.current.platform);
        if (process.env.NODE_ENV !== 'production') (window as unknown as { __sc3d?: unknown }).__sc3d = v; // dev-only hook for manual checks
        setSpinning(!inline && !reduced);
        setPaused(reduced);
        setStatus('ready');
      })
      .catch(() => alive && setStatus('error'));
    let onKey: ((e: KeyboardEvent) => void) | null = null;
    let prevOverflow = '';
    if (!inline) {
      onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current && closeRef.current();
      document.addEventListener('keydown', onKey);
      prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    return () => {
      alive = false;
      ctl.current = null;
      if (handle) handle.dispose();
      if (onKey) document.removeEventListener('keydown', onKey);
      if (!inline) document.body.style.overflow = prevOverflow;
    };
  }, [inline]);

  // live preview: re-apply the look / kit to the existing figure
  const key = JSON.stringify([opts.look, opts.color, opts.crestSrc || '', opts.number, opts.name || '']);
  useEffect(() => {
    if (ctl.current) ctl.current.update(optsRef.current).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, status]);

  // pose and platform come from the shared studio preferences
  useEffect(() => { if (ctl.current) ctl.current.setPose(prefs.pose); }, [prefs.pose, status]);
  useEffect(() => { if (ctl.current) ctl.current.setPlatform(st.platform); }, [st.platform, status]);

  const act = (fn: (c: Controller) => void) => () => { if (ctl.current) fn(ctl.current); };
  const toggleSpin = () => { const next = !spinning; setSpinning(next); if (ctl.current) ctl.current.setSpin(next); };
  const togglePause = () => { const next = !paused; setPaused(next); if (ctl.current) ctl.current.setPaused(next); };
  const ready = status === 'ready';
  const fileName = `${(opts.name || 'cau-thu').trim().replace(/\s+/g, '-').toLowerCase()}-3d.png`;

  /** Exports the current view; with a background it is composited behind the (transparent) 3D canvas. */
  const exportPng = (transparent: boolean) => {
    const c = ctl.current;
    const canvas = canvasRef.current;
    if (!c || !canvas) return;
    const shot = c.capture();
    const bg = transparent ? '' : backdropUrl(st.env, 480, 720);
    if (!bg) { download(shot, fileName); return; }
    const out = document.createElement('canvas');
    out.width = canvas.width; out.height = canvas.height;
    const ctx = out.getContext('2d');
    const imgBg = new Image(), imgFg = new Image();
    imgFg.onload = () => {
      imgBg.onload = () => {
        if (!ctx) { download(shot, fileName); return; }
        const k = Math.max(out.width / imgBg.width, out.height / imgBg.height); // cover
        ctx.drawImage(imgBg, (out.width - imgBg.width * k) / 2, (out.height - imgBg.height * k) / 2, imgBg.width * k, imgBg.height * k);
        ctx.drawImage(imgFg, 0, 0);
        download(out.toDataURL('image/png'), fileName);
      };
      imgBg.src = bg;
    };
    imgFg.src = shot;
  };

  const bgUrl = backdropUrl(st.env, 480, 720);
  const stage = (
    <>
      <div className={`sc-cv-stage${st.env === 'none' ? ' none' : ''}`} style={{ '--kit': opts.color, backgroundImage: bgUrl ? `url(${bgUrl})` : undefined } as React.CSSProperties}>
        <canvas ref={canvasRef} className="sc-cv-canvas" aria-label="Nhân vật 3D, kéo để xoay" />
        {status === 'loading' && <div className="sc-cv-msg"><i className="bx bx-loader-alt bx-spin" aria-hidden="true"></i>Đang dựng nhân vật…</div>}
        {status === 'error' && <div className="sc-cv-msg">Thiết bị hoặc trình duyệt này không hiển thị được 3D.</div>}
        <div className="sc-cv-tools" aria-label="Điều khiển camera">
          <button type="button" onClick={act((c) => c.zoom(0.8))} disabled={!ready} aria-label="Phóng to" title="Phóng to"><i className="bx bx-zoom-in"></i></button>
          <button type="button" onClick={act((c) => c.zoom(1.25))} disabled={!ready} aria-label="Thu nhỏ" title="Thu nhỏ"><i className="bx bx-zoom-out"></i></button>
          <button type="button" onClick={act((c) => c.turn(-Math.PI / 4))} disabled={!ready} aria-label="Xoay trái" title="Xoay trái"><i className="bx bx-rotate-left"></i></button>
          <button type="button" onClick={act((c) => c.turn(Math.PI / 4))} disabled={!ready} aria-label="Xoay phải" title="Xoay phải"><i className="bx bx-rotate-right"></i></button>
          <button type="button" onClick={() => exportPng(false)} disabled={!ready} aria-label="Chụp ảnh PNG" title="Chụp ảnh PNG"><i className="bx bx-camera"></i></button>
        </div>
      </div>
      <div className="sc-cv-row" role="group" aria-label="Góc nhìn và điều khiển">
        {VIEWS.map(([id, label]) => <button key={id} type="button" className="sc-cv-chip" disabled={!ready} onClick={act((c) => { setSpinning(false); c.setView(id); })}>{label}</button>)}
        <button type="button" className="sc-cv-chip" disabled={!ready} onClick={act((c) => c.reset())}><i className="bx bx-reset" aria-hidden="true"></i>Đặt lại</button>
        <button type="button" className={'sc-cv-chip' + (spinning ? ' on' : '')} disabled={!ready} onClick={toggleSpin} aria-pressed={spinning}><i className="bx bx-revision" aria-hidden="true"></i>Tự xoay</button>
        <button type="button" className={'sc-cv-chip' + (paused ? ' on' : '')} disabled={!ready} onClick={togglePause} aria-pressed={paused}><i className={'bx ' + (paused ? 'bx-play' : 'bx-pause')} aria-hidden="true"></i>{paused ? 'Chạy tiếp' : 'Tạm dừng'}</button>
        <button type="button" className="sc-cv-chip" disabled={!ready} onClick={() => exportPng(true)} title="Ảnh PNG nền trong suốt"><i className="bx bx-download" aria-hidden="true"></i>PNG trong</button>
      </div>
    </>
  );

  if (inline) return <div className="sc-cv-inline">{stage}</div>;

  return createPortal(
    <div className="sc-cv-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose && onClose()}>
      <div className="sc-cv" role="dialog" aria-modal="true" aria-label={`Nhân vật 3D ${opts.name || ''}`}>
        <button type="button" className="sc-cv-close" onClick={onClose} aria-label="Đóng"><i className="bx bx-x"></i></button>
        <div className="sc-cv-title"><i className="bx bx-cube-alt" aria-hidden="true"></i>{opts.name || 'Nhân vật'}</div>
        {stage}
        <div className="sc-cv-bar"><span className="sc-muted"><i className="bx bx-move-horizontal" aria-hidden="true"></i> Kéo để xoay · cuộn hoặc chụm hai ngón để phóng to</span></div>
      </div>
    </div>,
    document.body,
  );
};

export default CharacterViewer;
