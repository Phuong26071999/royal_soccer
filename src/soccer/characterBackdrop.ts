/** Backgrounds of the 3D character preview, painted with the 2D canvas (no WebGL), cached as data URLs. */

export type BackdropId = 'stadium' | 'studio' | 'pitch' | 'night' | 'locker' | 'none';

export const BACKDROPS: Array<{ id: BackdropId; label: string }> = [
  { id: 'stadium', label: 'Sân vận động' },
  { id: 'studio', label: 'Studio tối' },
  { id: 'pitch', label: 'Sân cỏ mini' },
  { id: 'night', label: 'Sân đêm' },
  { id: 'locker', label: 'Phòng thay đồ' },
  { id: 'none', label: 'Trong suốt' },
];

function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

/** A cluster of stadium floodlights: a grid of bright lamps with a soft glow. */
function floodlight(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, tint: string) {
  const glow = ctx.createRadialGradient(x, y, 0, x, y, size * 5);
  glow.addColorStop(0, tint); glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(x - size * 5, y - size * 5, size * 10, size * 10);
  ctx.fillStyle = '#ffffff';
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) { ctx.beginPath(); ctx.arc(x + (c - 1.5) * size * 1.5, y + (r - 1) * size * 1.5, size * 0.55, 0, Math.PI * 2); ctx.fill(); }
}

function paint(ctx: CanvasRenderingContext2D, W: number, H: number, kind: BackdropId) {
  const r = rng(7);
  if (kind === 'studio') {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0c1b14'); g.addColorStop(1, '#030806');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, H * 0.6);
    glow.addColorStop(0, 'rgba(120,200,60,.22)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
    return;
  }
  if (kind === 'locker') {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#2c1e14'); g.addColorStop(1, '#120b07');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.filter = 'blur(2px)';
    for (let i = 0; i < 6; i++) {
      const x = i * (W / 5) - W * 0.05;
      ctx.fillStyle = i % 2 ? '#3b2a1c' : '#33241a'; ctx.fillRect(x, H * 0.06, W / 5 - 8, H * 0.62);
      ctx.fillStyle = 'rgba(0,0,0,.35)'; for (let k = 0; k < 5; k++) ctx.fillRect(x + 12, H * 0.1 + k * 22, W / 5 - 32, 3);
      ctx.fillStyle = '#d9b24c'; ctx.fillRect(x + W / 10 - 4, H * 0.4, 8, 22);
    }
    ctx.fillStyle = '#4a3322'; ctx.fillRect(0, H * 0.7, W, H * 0.05); // bench
    ctx.restore();
    const warm = ctx.createRadialGradient(W * 0.5, H * 0.1, 0, W * 0.5, H * 0.1, H * 0.7);
    warm.addColorStop(0, 'rgba(255,200,120,.35)'); warm.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = warm; ctx.fillRect(0, 0, W, H);
    return;
  }
  const night = kind === 'night';
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  if (night) { sky.addColorStop(0, '#040b22'); sky.addColorStop(0.55, '#0a1c4a'); sky.addColorStop(1, '#081a3a'); }
  else { sky.addColorStop(0, '#04100a'); sky.addColorStop(0.5, '#0b2618'); sky.addColorStop(1, '#0d3a20'); }
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  // blurred stands with tiny lights
  ctx.save(); ctx.filter = 'blur(3px)';
  ctx.fillStyle = night ? '#050f2a' : '#06150e';
  ctx.beginPath(); ctx.moveTo(0, H * 0.5); ctx.lineTo(0, H * 0.28); ctx.quadraticCurveTo(W / 2, H * 0.2, W, H * 0.28); ctx.lineTo(W, H * 0.5); ctx.closePath(); ctx.fill();
  for (let i = 0; i < 160; i++) { ctx.fillStyle = `rgba(255,255,255,${0.1 + r() * 0.25})`; ctx.fillRect(r() * W, H * 0.3 + r() * H * 0.18, 2, 2); }
  ctx.restore();
  // pitch with perspective stripes
  const horizon = H * 0.52;
  ctx.save(); ctx.filter = 'blur(2px)';
  for (let i = 0; i < 12; i++) {
    const y0 = horizon + Math.pow(i / 12, 1.6) * (H - horizon), y1 = horizon + Math.pow((i + 1) / 12, 1.6) * (H - horizon);
    ctx.fillStyle = i % 2 ? (night ? '#0c2f33' : '#14502a') : (night ? '#0a2a2c' : '#0e4326');
    ctx.fillRect(0, y0, W, y1 - y0 + 1);
  }
  ctx.restore();
  const centre = ctx.createRadialGradient(W / 2, H * 0.62, 0, W / 2, H * 0.62, W * 0.7);
  centre.addColorStop(0, kind === 'pitch' ? 'rgba(160,255,90,.30)' : 'rgba(150,255,80,.18)'); centre.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = centre; ctx.fillRect(0, 0, W, H);
  // floodlights
  const tint = night ? 'rgba(160,200,255,.55)' : 'rgba(255,255,235,.5)';
  floodlight(ctx, W * 0.14, H * 0.09, W * 0.022, tint);
  floodlight(ctx, W * 0.86, H * 0.13, W * 0.018, tint);
  if (kind !== 'pitch') floodlight(ctx, W * 0.55, H * 0.03, W * 0.012, tint);
  const vign = ctx.createRadialGradient(W / 2, H * 0.5, H * 0.3, W / 2, H * 0.5, H * 0.85);
  vign.addColorStop(0, 'rgba(0,0,0,0)'); vign.addColorStop(1, 'rgba(0,0,0,.45)');
  ctx.fillStyle = vign; ctx.fillRect(0, 0, W, H);
}

const cache = new Map<string, string>();

/** The background as a PNG data URL ('' for the transparent one). */
export function backdropUrl(kind: BackdropId, W = 480, H = 720): string {
  if (kind === 'none') return '';
  const key = `${kind}|${W}x${H}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  paint(ctx, W, H, kind);
  const url = c.toDataURL('image/jpeg', 0.9);
  cache.set(key, url);
  return url;
}
