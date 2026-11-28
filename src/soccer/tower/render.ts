import { Game, WORLD_W, FLOOR_H, STAGE_EVERY, stageOf, topY } from './engine';

// No building art ships with the app, so floors are drawn procedurally (5 styles) and the sky/skyline follow the
// player's height: day -> sunset -> night -> space, with a bigger city in the distance each district.

const SKIES: [string, string][] = [
  ['#6cc7ff', '#d6f2ff'], // day
  ['#ff9a62', '#ffe2a8'], // sunset
  ['#1d2a6b', '#6a58a8'], // dusk
  ['#070b24', '#1b2358'], // night
  ['#02030f', '#0a1236'], // space
];
const mix = (a: string, b: string, t: number) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`;
};

const PALETTE = [
  { wall: '#c8553d', trim: '#7a2e1f', win: '#ffe9a8' },   // brick
  { wall: '#3f7fbf', trim: '#1f4a7a', win: '#bfe9ff' },   // glass
  { wall: '#d9c9a3', trim: '#8c7a52', win: '#5b6b8a' },   // stone
  { wall: '#5fae6a', trim: '#2f6a3a', win: '#f4ffd0' },   // pitch-green
  { wall: '#e0a93b', trim: '#8f6410', win: '#fff6d8' },   // sand
];

function drawFloor(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, style: number, perfect: boolean, lit: number) {
  const p = PALETTE[style % PALETTE.length];
  const h = FLOOR_H;
  ctx.fillStyle = p.wall;
  ctx.fillRect(x, y - h, w, h);
  // light edge + shade for depth
  ctx.fillStyle = 'rgba(255,255,255,.18)';
  ctx.fillRect(x, y - h, w, 3);
  ctx.fillStyle = 'rgba(0,0,0,.22)';
  ctx.fillRect(x, y - 4, w, 4);
  ctx.fillStyle = p.trim;
  ctx.fillRect(x, y - h, 3, h);
  ctx.fillRect(x + w - 3, y - h, 3, h);
  // windows: spaced to fit the (possibly narrow) floor
  const cols = Math.max(1, Math.floor((w - 10) / 22));
  const gap = (w - 6) / cols;
  for (let i = 0; i < cols; i++) {
    const wx = x + 3 + gap * i + gap / 2 - 6;
    ctx.fillStyle = lit > 0.4 ? p.win : 'rgba(30,40,60,.75)';
    if (style === 1) ctx.fillRect(wx - 3, y - h + 7, 18, h - 15);          // glass: wide panes
    else if (style === 2) { ctx.fillRect(wx, y - h + 7, 12, h - 15); ctx.fillStyle = p.trim; ctx.fillRect(wx + 5, y - h + 7, 2, h - 15); }
    else ctx.fillRect(wx, y - h + 8, 12, h - 16);
    if (lit > 0.4) { ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(wx, y - h + 8, 12, 2); }
  }
  if (perfect) {
    ctx.strokeStyle = 'rgba(255,226,122,.9)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + .75, y - h + .75, w - 1.5, h - 1.5);
  }
}

function skyline(ctx: CanvasRenderingContext2D, W: number, groundY: number, stage: number, camY: number, night: number) {
  // two parallax layers of distant towers; more of them (and taller) as districts are unlocked
  for (let layer = 0; layer < 2; layer++) {
    const par = layer === 0 ? 0.18 : 0.35;
    const count = 6 + Math.min(stage, 10) * 2;
    ctx.fillStyle = layer === 0 ? `rgba(40,60,100,${0.35 + night * 0.3})` : `rgba(25,40,80,${0.5 + night * 0.3})`;
    for (let i = 0; i < count; i++) {
      const seed = (i * 9301 + layer * 49297) % 233280;
      const bw = 18 + (seed % 34);
      const bh = 30 + ((seed >> 3) % (60 + stage * 14));
      const bx = (i / count) * (W + 80) - 40;
      const by = groundY + camY * par;
      ctx.fillRect(bx, by - bh, bw, bh);
      if (night > 0.3) {
        ctx.fillStyle = 'rgba(255,230,150,.55)';
        for (let r = 0; r < bh - 8; r += 10) if (((seed >> 2) + r) % 3 === 0) ctx.fillRect(bx + 4, by - bh + 5 + r, 4, 4);
        ctx.fillStyle = layer === 0 ? `rgba(40,60,100,${0.35 + night * 0.3})` : `rgba(25,40,80,${0.5 + night * 0.3})`;
      }
    }
  }
}

/** Camera state kept between frames by the caller. */
export interface Cam { y: number }

export function draw(ctx: CanvasRenderingContext2D, g: Game, cw: number, ch: number, cam: Cam, dt: number) {
  const scale = cw / WORLD_W;
  const viewH = ch / scale;
  const h = g.floors.length - 1;
  // follow the top of the tower, keeping the working area ~38% from the top
  const want = Math.max(0, topY(g) + FLOOR_H * 4.5 - viewH * 0.62);
  cam.y += (want - cam.y) * Math.min(1, dt * 3.5);

  // sky: blend between stages
  const sf = Math.min(SKIES.length - 1, h / STAGE_EVERY);
  const s0 = Math.floor(sf);
  const s1 = Math.min(SKIES.length - 1, s0 + 1);
  const t = sf - s0;
  const night = Math.max(0, Math.min(1, (sf - 1.5) / 1.5));
  const grad = ctx.createLinearGradient(0, 0, 0, ch);
  grad.addColorStop(0, mix(SKIES[s0][0], SKIES[s1][0], t));
  grad.addColorStop(1, mix(SKIES[s0][1], SKIES[s1][1], t));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, cw, ch);

  // world transform: y up, ground at world y=0
  const shakeX = g.shake > 0 ? (Math.random() - 0.5) * g.shake * 30 : 0;
  const shakeY = g.shake > 0 ? (Math.random() - 0.5) * g.shake * 30 : 0;
  const groundScreen = ch + cam.y * scale - 40 * scale;   // screen y of world y=0 (ground strip sits below)
  ctx.setTransform(scale, 0, 0, scale, shakeX, shakeY);
  const gY = groundScreen / scale;                          // ground in world-scaled units
  const W = WORLD_W;

  // stars and sun/moon
  if (night > 0) {
    ctx.fillStyle = `rgba(255,255,255,${night * 0.9})`;
    for (let i = 0; i < 40; i++) {
      const sx = (i * 97) % W;
      const sy = ((i * 53) % (viewH * 0.8));
      ctx.fillRect(sx, sy, 1.4, 1.4);
    }
  }
  // clouds drift with time and parallax
  ctx.fillStyle = `rgba(255,255,255,${0.75 - night * 0.6})`;
  for (let i = 0; i < 5; i++) {
    const cx = ((i * 140 + g.time * (6 + i * 2)) % (W + 120)) - 60;
    const cyy = (((50 + i * 90 + cam.y * 0.08) % (viewH + 60)) + viewH + 60) % (viewH + 60) - 30;
    ctx.beginPath();
    ctx.ellipse(cx, cyy, 26, 9, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 16, cyy - 5, 18, 8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  skyline(ctx, W, gY, stageOf(h), cam.y, night);

  // ground: grass strip with pitch stripes
  ctx.fillStyle = '#1f7a4a';
  ctx.fillRect(-20, gY, W + 40, 200);
  ctx.fillStyle = '#2a8e57';
  for (let i = -1; i < 12; i++) ctx.fillRect(i * 40, gY, 20, 200);
  ctx.fillStyle = 'rgba(255,255,255,.5)';
  ctx.fillRect(-20, gY, W + 40, 2);

  // tower, with a lean around the foundation that grows with the height of the tower
  const toY = (wy: number) => gY - wy;
  const lit = night;
  ctx.save();
  const sway = g.phase === 'over' && g.over === 'topple'
    ? Math.min(1.6, g.collapse * g.collapse * 1.4) * (g.lean >= 0 ? 1 : -1)
    : g.lean * 0.05 + Math.sin(g.time * (1.2 + Math.abs(g.lean) * 2.5)) * 0.012 * Math.abs(g.lean) * Math.min(1, h / 8);
  ctx.translate(W / 2, toY(FLOOR_H));
  ctx.rotate(sway);
  ctx.translate(-W / 2, -toY(FLOOR_H));
  g.floors.forEach((f, i) => {
    if (i === 0) return;
    drawFloor(ctx, f.x, toY(i * FLOOR_H), f.w, f.style, f.perfect, lit);
  });
  ctx.restore();
  // foundation never sways
  const base = g.floors[0];
  ctx.fillStyle = '#4a4f5a';
  ctx.fillRect(base.x - 6, toY(0) - FLOOR_H, base.w + 12, FLOOR_H);
  ctx.fillStyle = '#ffd34d';
  for (let i = 0; i < base.w + 12; i += 16) ctx.fillRect(base.x - 6 + i, toY(0) - 6, 8, 6);

  // moving + falling floor
  if (g.phase !== 'over' || g.over === 'miss') {
    if (g.falling) {
      const f = g.falling;
      drawFloor(ctx, f.x, toY(f.y), f.w, f.style, false, lit);
    } else if (g.phase !== 'over') {
      const m = g.moving;
      const my = topY(g) + FLOOR_H * 3.2;
      // crane cable + guide line down to the tower
      ctx.strokeStyle = 'rgba(255,255,255,.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(m.x + m.w / 2, toY(my + FLOOR_H) - 400);
      ctx.lineTo(m.x + m.w / 2, toY(my + FLOOR_H));
      ctx.stroke();
      ctx.setLineDash([3, 5]);
      ctx.strokeStyle = 'rgba(255,255,255,.28)';
      ctx.beginPath();
      ctx.moveTo(m.x + m.w / 2, toY(my));
      ctx.lineTo(m.x + m.w / 2, toY(topY(g)));
      ctx.stroke();
      ctx.setLineDash([]);
      drawFloor(ctx, m.x, toY(my), m.w, m.style, false, lit);
    }
  }

  // debris
  for (const d of g.debris) {
    ctx.save();
    ctx.translate(d.x + d.w / 2, toY(d.y));
    ctx.rotate(d.rot);
    drawFloor(ctx, -d.w / 2, FLOOR_H / 2, d.w, d.style, false, lit);
    ctx.restore();
  }

  // score pop-ups
  ctx.textAlign = 'center';
  for (const p of g.popups) {
    const a = 1 - p.age / 1.2;
    ctx.globalAlpha = Math.max(0, a);
    ctx.font = '800 15px "Barlow Condensed", system-ui, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = 'rgba(0,0,0,.55)';
    ctx.lineWidth = 3;
    const px = Math.max(60, Math.min(W - 60, p.x));
    const py = toY(p.y) - 14 - p.age * 34;
    ctx.strokeText(p.text, px, py);
    ctx.fillText(p.text, px, py);
  }
  ctx.globalAlpha = 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
