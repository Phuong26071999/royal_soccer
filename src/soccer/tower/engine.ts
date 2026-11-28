// Tower game rules. Pure state + step functions: no DOM, no React, so it is easy to test and to render any way.
// Units are "logical pixels" on a world that is WORLD_W wide; y grows upward from the ground.

export const WORLD_W = 360;
export const FLOOR_H = 30;
const START_W = 150;
const MIN_W = 6;            // narrower than this and the next floor cannot stand
const PERFECT_PX = 5;       // within this offset the floor snaps and counts as perfect
const GRAVITY = 1500;

export interface Floor { x: number; w: number; style: number; perfect: boolean }
export interface Debris { x: number; y: number; w: number; vx: number; vy: number; rot: number; vr: number; style: number }
export interface Popup { text: string; x: number; y: number; age: number }
export interface Moving { x: number; w: number; dir: 1 | -1; style: number }

export type Phase = 'ready' | 'playing' | 'over';
export type OverReason = 'miss' | 'topple';

export interface Game {
  phase: Phase;
  floors: Floor[];
  moving: Moving;
  /** the floor currently dropping (after release), or null */
  falling: { x: number; w: number; y: number; vy: number; style: number } | null;
  debris: Debris[];
  popups: Popup[];
  score: number;
  combo: number;
  best: number;           // best combo this run
  perfects: number;
  over: OverReason | null;
  /** how far the tower leans, -1..1, for the sway animation */
  lean: number;
  /** seconds of tower collapse animation */
  collapse: number;
  shake: number;
  time: number;
  rng: () => number;
}

export const STYLES = 5;

export const speedAt = (height: number) => Math.min(430, 120 + height * 7.5);
/** How many floors until the next "district" (visual stage). */
export const STAGE_EVERY = 8;
export const stageOf = (height: number) => Math.floor(height / STAGE_EVERY);

export function newGame(rng: () => number = Math.random): Game {
  const base: Floor = { x: (WORLD_W - START_W) / 2, w: START_W, style: 0, perfect: false };
  return {
    phase: 'ready', floors: [base], moving: spawn(START_W, 1, 1), falling: null, debris: [], popups: [],
    score: 0, combo: 0, best: 0, perfects: 0, over: null, lean: 0, collapse: 0, shake: 0, time: 0, rng,
  };
}

const spawn = (w: number, height: number, dir: 1 | -1): Moving => ({
  x: dir === 1 ? -w : WORLD_W, w, dir, style: height % STYLES,
});

export const height = (g: Game) => g.floors.length - 1;
export const topY = (g: Game) => g.floors.length * FLOOR_H;

export function start(g: Game) {
  if (g.phase === 'ready') g.phase = 'playing';
}

/** Release: the moving floor starts to fall. Ignored unless playing and nothing is already falling. */
export function drop(g: Game) {
  if (g.phase !== 'playing' || g.falling) return;
  const m = g.moving;
  g.falling = { x: m.x, w: m.w, y: topY(g) + FLOOR_H * 3.2, vy: 0, style: m.style };
}

const pop = (g: Game, text: string, x: number, y: number) => g.popups.push({ text, x, y, age: 0 });

/**
 * Where does the weight above floor `i` sit, and does the floor under it carry it?
 * Returns the first floor (from the bottom) whose load centre falls outside its own extent, or -1.
 */
export function unstableFloor(floors: Floor[]): number {
  for (let i = 0; i < floors.length - 1; i++) {
    let mass = 0;
    let moment = 0;
    for (let j = i + 1; j < floors.length; j++) {
      const f = floors[j];
      mass += f.w;
      moment += f.w * (f.x + f.w / 2);
    }
    const centre = moment / mass;
    if (centre < floors[i].x || centre > floors[i].x + floors[i].w) return i;
  }
  return -1;
}

/** Lean in -1..1: how far the load centre is from the middle of the base, relative to the base half-width. */
export function leanOf(floors: Floor[]): number {
  if (floors.length < 2) return 0;
  let worst = 0;
  for (let i = 0; i < floors.length - 1; i++) {
    let mass = 0;
    let moment = 0;
    for (let j = i + 1; j < floors.length; j++) { mass += floors[j].w; moment += floors[j].w * (floors[j].x + floors[j].w / 2); }
    const off = (moment / mass - (floors[i].x + floors[i].w / 2)) / (floors[i].w / 2);
    if (Math.abs(off) > Math.abs(worst)) worst = off;
  }
  return Math.max(-1, Math.min(1, worst));
}

function land(g: Game) {
  const f = g.falling!;
  g.falling = null;
  const below = g.floors[g.floors.length - 1];
  const left = Math.max(f.x, below.x);
  const right = Math.min(f.x + f.w, below.x + below.w);
  const overlap = right - left;
  const cy = topY(g) + FLOOR_H;
  if (overlap <= MIN_W) {
    // clean miss: the whole floor tumbles off
    g.debris.push(chunk(g, f.x, cy, f.w, f.style, f.x + f.w / 2 < below.x + below.w / 2 ? -1 : 1));
    g.phase = 'over';
    g.over = 'miss';
    g.shake = 0.4;
    return;
  }
  const off = f.x + f.w / 2 - (below.x + below.w / 2);
  let x = left;
  let w = overlap;
  let perfect = false;
  if (Math.abs(off) <= PERFECT_PX) {
    // snap onto the floor below, keep the full width
    perfect = true;
    x = below.x;
    w = Math.min(below.w + (g.combo >= 2 ? 4 : 0), START_W);   // a streak of perfects slowly widens the tower again
    x = Math.max(0, Math.min(WORLD_W - w, below.x + below.w / 2 - w / 2));
  } else {
    // slice off the overhang; it falls away
    if (f.x < below.x) g.debris.push(chunk(g, f.x, cy, below.x - f.x, f.style, -1));
    if (f.x + f.w > below.x + below.w) g.debris.push(chunk(g, below.x + below.w, cy, f.x + f.w - (below.x + below.w), f.style, 1));
  }
  g.floors.push({ x, w, style: f.style, perfect });
  const h = height(g);
  g.combo = perfect ? g.combo + 1 : 0;
  g.best = Math.max(g.best, g.combo);
  if (perfect) g.perfects++;
  const base = 10 + Math.floor(h / 4) * 2;
  const gain = perfect ? base * 2 + Math.min(g.combo, 10) * 5 : Math.round(base * (overlap / f.w));
  g.score += gain;
  g.shake = perfect ? 0.18 : 0.1 + Math.min(0.2, Math.abs(off) / 200);
  const cx = x + w / 2;
  pop(g, perfect ? (g.combo > 1 ? `HOÀN HẢO x${g.combo}` : 'HOÀN HẢO') : `+${gain}`, cx, topY(g));
  if (h > 0 && h % STAGE_EVERY === 0) pop(g, `KHU PHỐ ${stageOf(h) + 1}`, WORLD_W / 2, topY(g) + FLOOR_H * 2);
  g.moving = spawn(w, h + 1, g.rng() < 0.5 ? 1 : -1);
  g.lean = leanOf(g.floors);
  if (unstableFloor(g.floors) >= 0) {
    g.phase = 'over';
    g.over = 'topple';
    g.collapse = 0.0001;
    pop(g, 'THÁP ĐỔ!', WORLD_W / 2, topY(g) + FLOOR_H);
  }
}

function chunk(g: Game, x: number, y: number, w: number, style: number, side: -1 | 1): Debris {
  return { x, y, w, vx: side * (40 + g.rng() * 60), vy: 60 + g.rng() * 80, rot: 0, vr: side * (1 + g.rng() * 2), style };
}

export function step(g: Game, dt: number) {
  g.time += dt;
  g.shake = Math.max(0, g.shake - dt);
  for (const p of g.popups) p.age += dt;
  g.popups = g.popups.filter((p) => p.age < 1.2);
  for (const d of g.debris) {
    d.vy -= GRAVITY * 0.5 * dt;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.rot += d.vr * dt;
  }
  g.debris = g.debris.filter((d) => d.y > -400);
  if (g.phase === 'over') {
    if (g.over === 'topple') g.collapse += dt;
    // lean eases to its target so the tower visibly settles/sways
    return;
  }
  if (g.phase !== 'playing') return;
  // sway toward the current lean, with a gentle wobble that grows with it
  g.lean += (leanOf(g.floors) - g.lean) * Math.min(1, dt * 4);
  if (g.falling) {
    const f = g.falling;
    f.vy -= GRAVITY * dt;
    f.y += f.vy * dt;
    if (f.y <= topY(g)) { f.y = topY(g); land(g); }
    return;
  }
  const m = g.moving;
  m.x += m.dir * speedAt(height(g)) * dt;
  if (m.x + m.w > WORLD_W + m.w * 0.35) m.dir = -1;
  if (m.x < -m.w * 0.35) m.dir = 1;
}
