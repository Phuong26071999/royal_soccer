import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Game, drop, height, newGame, start, step, stageOf } from '../tower/engine';
import { Cam, draw } from '../tower/render';

type Screen = 'menu' | 'play' | 'pause' | 'over';
const KEY = 'sc-tower-best';

const readBest = () => {
  try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; }
};

interface Hud { score: number; height: number; combo: number }
interface Result { score: number; height: number; perfects: number; bestCombo: number; reason: string; record: boolean }

/** Tower-stacking mini game. The loop runs on refs and a canvas; React state only changes when a number on screen does. */
const TowerTab = () => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const game = useRef<Game>(newGame());
  const cam = useRef<Cam>({ y: 0 });
  const screenRef = useRef<Screen>('menu');
  const held = useRef(false);
  const [screen, setScreenState] = useState<Screen>('menu');
  const [hud, setHud] = useState<Hud>({ score: 0, height: 0, combo: 0 });
  const [best, setBest] = useState(readBest);
  const [result, setResult] = useState<Result | null>(null);
  const bestRef = useRef(best);

  const setScreen = (s: Screen) => { screenRef.current = s; setScreenState(s); };

  const finish = useCallback(() => {
    const g = game.current;
    const record = g.score > bestRef.current;
    if (record) {
      bestRef.current = g.score;
      setBest(g.score);
      try { localStorage.setItem(KEY, String(g.score)); } catch { /* private mode: best is just not remembered */ }
    }
    setResult({ score: g.score, height: height(g), perfects: g.perfects, bestCombo: g.best, reason: g.over === 'topple' ? 'Tháp mất cân bằng và đổ' : 'Tầng rơi trượt khỏi tòa nhà', record });
    setScreen('over');
  }, []);

  const begin = useCallback(() => {
    game.current = newGame();
    cam.current = { y: 0 };
    held.current = false;
    start(game.current);
    setHud({ score: 0, height: 0, combo: 0 });
    setResult(null);
    setScreen('play');
  }, []);

  // game loop: step + draw every frame, resize canvas to its box, push HUD numbers only when they change
  useEffect(() => {
    const cv = canvas.current!;
    const ctx = cv.getContext('2d')!;
    let raf = 0;
    let last = performance.now();
    let shown: Hud = { score: -1, height: -1, combo: -1 };
    let overAt = 0;
    const fit = () => {
      const b = box.current!.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(b.width * dpr));
      const h = Math.max(1, Math.round(b.height * dpr));
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      fit();
      const g = game.current;
      const s = screenRef.current;
      if (s === 'play' || s === 'menu' || s === 'over') {
        // menu: floor keeps swinging as an attract mode on top of an empty plot
        if (s === 'menu' && g.phase === 'ready') start(g);
        step(g, dt);
        if (s === 'menu' && g.falling === null && Math.random() < 0.012) drop(g);
      }
      draw(ctx, g, cv.width, cv.height, cam.current, dt);
      if (s === 'play') {
        const h = height(g);
        if (g.score !== shown.score || h !== shown.height || g.combo !== shown.combo) {
          shown = { score: g.score, height: h, combo: g.combo };
          setHud(shown);
        }
        if (g.phase === 'over') {
          if (!overAt) overAt = now;
          if (now - overAt > (g.over === 'topple' ? 1500 : 700)) { overAt = 0; finish(); }
        }
      } else overAt = 0;
      if (s === 'menu' && (g.phase === 'over' || height(g) > 5)) { game.current = newGame(); cam.current = { y: 0 }; }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [finish]);

  // input: hold anywhere on the board, release to drop (touch, mouse, pen); Space does the same
  const release = useCallback(() => {
    if (!held.current) return;
    held.current = false;
    if (screenRef.current === 'play') drop(game.current);
  }, []);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && screenRef.current === 'play') { e.preventDefault(); held.current = true; }
      if (e.code === 'Escape' && screenRef.current === 'play') setScreen('pause');
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') { e.preventDefault(); release(); } };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    const auto = () => { if (document.hidden && screenRef.current === 'play') setScreen('pause'); };
    document.addEventListener('visibilitychange', auto);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); document.removeEventListener('visibilitychange', auto); };
  }, [release]);

  const stage = stageOf(hud.height) + 1;

  return (
    <div className="sc-tower">
      <div className="sc-tower-hud" aria-live="off">
        <div><small>Điểm</small><b>{hud.score}</b></div>
        <div><small>Cao</small><b>{hud.height}<em> tầng</em></b></div>
        <div><small>Kỷ lục</small><b>{Math.max(best, screen === 'play' ? hud.score : 0)}</b></div>
        <button type="button" className="sc-tower-pause" aria-label="Tạm dừng" disabled={screen !== 'play'} onClick={() => setScreen('pause')}>
          <i className="bx bx-pause" aria-hidden="true"></i>
        </button>
      </div>
      <div
        ref={box}
        className={`sc-tower-board${screen === 'play' ? ' live' : ''}`}
        onPointerDown={(e) => { if (screen === 'play') { held.current = true; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer: nothing to capture */ } } }}
        onPointerUp={release}
        onPointerCancel={() => { held.current = false; }}
      >
        <canvas ref={canvas} aria-label="Sân xây tháp" />
        {screen === 'play' && (
          <>
            <span className="sc-tower-stage">Khu phố {stage}</span>
            {hud.combo > 1 && <span className="sc-tower-combo" key={hud.combo}>x{hud.combo}</span>}
            {hud.height === 0 && <span className="sc-tower-tip">Giữ và thả để xếp tầng</span>}
          </>
        )}
        {screen === 'menu' && (
          <div className="sc-tower-card">
            <h2>Xây Tháp<br /><span>Thành Phố</span></h2>
            <p className="sc-tower-best">Kỷ lục: <b>{best}</b></p>
            <ol>
              <li>Nhấn giữ trên màn hình (hoặc phím Space), thả để rơi tầng.</li>
              <li>Xếp càng thẳng càng nhiều điểm. Phần thừa bị cắt bỏ.</li>
              <li>Thả chuẩn liên tiếp để nhân combo. Tháp lệch quá sẽ đổ.</li>
            </ol>
            <button type="button" className="sc-btn sc-tower-play" onClick={begin}><i className="bx bx-play" aria-hidden="true"></i> Chơi</button>
          </div>
        )}
        {screen === 'pause' && (
          <div className="sc-tower-card compact">
            <h2><span>Tạm dừng</span></h2>
            <button type="button" className="sc-btn sc-tower-play" onClick={() => setScreen('play')}><i className="bx bx-play" aria-hidden="true"></i> Tiếp tục</button>
            <button type="button" className="sc-btn ghost" onClick={begin}>Chơi lại</button>
            <button type="button" className="sc-btn ghost" onClick={() => { game.current = newGame(); cam.current = { y: 0 }; setScreen('menu'); }}>Về menu</button>
          </div>
        )}
        {screen === 'over' && result && (
          <div className="sc-tower-card">
            <h2><span>{result.record ? 'Kỷ lục mới!' : 'Kết thúc'}</span></h2>
            <p className="sc-tower-why">{result.reason}</p>
            <dl className="sc-tower-result">
              <div><dt>Điểm</dt><dd>{result.score}</dd></div>
              <div><dt>Cao nhất</dt><dd>{result.height} tầng</dd></div>
              <div><dt>Kỷ lục</dt><dd>{best}</dd></div>
              <div><dt>Hoàn hảo</dt><dd>{result.perfects} (x{result.bestCombo})</dd></div>
            </dl>
            <button type="button" className="sc-btn sc-tower-play" onClick={begin}><i className="bx bx-refresh" aria-hidden="true"></i> Chơi lại</button>
            <button type="button" className="sc-btn ghost" onClick={() => { game.current = newGame(); cam.current = { y: 0 }; setScreen('menu'); }}>Về menu</button>
          </div>
        )}
      </div>
    </div>
  );
};

export default TowerTab;
