import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PlayerOpts, loadCharacter3d } from '../character3dClient';

interface Props extends PlayerOpts {
  onClose: () => void;
}

/** Big 3D preview of a player: spins by itself, drag to turn it, scroll to zoom. */
const CharacterViewer = ({ onClose, ...opts }: Props) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [spinning, setSpinning] = useState(true);
  const controller = useRef<{ setSpin: (on: boolean) => void } | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    let alive = true;
    let handle: { dispose: () => void; setSpin: (on: boolean) => void } | null = null;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    loadCharacter3d()
      .then((lib) => lib.createViewer(canvas, optsRef.current))
      .then((v: { dispose: () => void; setSpin: (on: boolean) => void }) => {
        if (!alive) { v.dispose(); return; }
        handle = v;
        controller.current = v;
        if (process.env.NODE_ENV !== 'production') (window as unknown as { __sc3d?: unknown }).__sc3d = v; // handy for manual checks in dev
        setStatus('ready');
      })
      .catch(() => alive && setStatus('error'));
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      alive = false;
      controller.current = null;
      if (handle) handle.dispose();
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, []);

  const toggle = () => { const next = !spinning; setSpinning(next); if (controller.current) controller.current.setSpin(next); };

  return createPortal(
    <div className="sc-cv-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sc-cv" role="dialog" aria-modal="true" aria-label={`Nhân vật 3D ${opts.name || ''}`}>
        <button type="button" className="sc-cv-close" onClick={onClose} aria-label="Đóng"><i className="bx bx-x"></i></button>
        <div className="sc-cv-title"><i className="bx bx-cube-alt" aria-hidden="true"></i>{opts.name || 'Nhân vật'}</div>
        <div className="sc-cv-stage" style={{ '--kit': opts.color } as React.CSSProperties}>
          <canvas ref={canvasRef} className="sc-cv-canvas" aria-label="Nhân vật 3D, kéo để xoay" />
          {status === 'loading' && <div className="sc-cv-msg"><i className="bx bx-loader-alt bx-spin" aria-hidden="true"></i>Đang dựng nhân vật…</div>}
          {status === 'error' && <div className="sc-cv-msg">Thiết bị hoặc trình duyệt này không hiển thị được 3D.</div>}
        </div>
        <div className="sc-cv-bar">
          <button type="button" className="sc-btn small" onClick={toggle} disabled={status !== 'ready'}>
            <i className={`bx ${spinning ? 'bx-pause' : 'bx-play'}`} aria-hidden="true"></i>{spinning ? 'Dừng xoay' : 'Xoay tiếp'}
          </button>
          <span className="sc-muted"><i className="bx bx-move-horizontal" aria-hidden="true"></i> Kéo để xoay · cuộn để phóng to</span>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default CharacterViewer;
