import { bgById, bgUrl } from './posterBg';

/** One team of the lineup sheet; the first TEAM_SIZE members are starters, the rest are subs. */
export interface SheetTeam { name: string; logo?: string; members: { name: string; number: number | null; tier: number }[] }
export interface SheetData { title?: string; tag?: string; subtitle?: string; teams: SheetTeam[]; bg?: string }

const TEAM_SIZE = 5;
const byTier = (a: { tier: number }, b: { tier: number }) => (b.tier || 0) - (a.tier || 0);
const GK_INDEX = 4;   // the 5th starter stands in goal (same slot as the pitch)
const W = 1080;
const FONT = '"Barlow Condensed", "Arial Narrow", system-ui, sans-serif';
const TIER = ['', 'D', 'C', 'B', 'A', 'S'];
const TIER_COLOR = ['', '#9aa6a0', '#d9a066', '#e8ede9', '#7be0a3', '#ffd84a'];
const ACCENT = ['#c6f432', '#f2f5f2'];

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';   // a crest without CORS headers just fails to load (no logo) instead of tainting the canvas
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Both teams on ONE picture, the same sheet the Zalo bot sends (api/_lib/lineupImage.js): title, match line,
 * two columns of starters, then each team's subs. Returns a JPEG (light to share); the clipboard needs PNG.
 */
export async function renderLineupSheet({ title = 'GAME DAY', tag = 'ĐỘI HÌNH', subtitle = '', teams, bg }: SheetData, type: 'image/png' | 'image/jpeg' = 'image/jpeg'): Promise<Blob> {
  await document.fonts.load(`700 40px "Barlow Condensed"`).catch(() => []);
  const photo = bgById(bg);
  const bgImg = photo ? await loadImage(bgUrl(photo.id)) : null;

  const brand = await loadImage('/bg/xsofts.png');
  const logos = await Promise.all(teams.map((t) => (t.logo ? loadImage(t.logo) : Promise.resolve(null))));
  const starterRows = Math.max(...teams.map((t) => Math.min(TEAM_SIZE, t.members.length)), 1);
  const subRows = Math.max(...teams.map((t) => Math.max(0, t.members.length - TEAM_SIZE)), 0);
  const top = 330;
  const rowH = 84;
  const H = top + 90 + starterRows * rowH + (subRows ? 22 + subRows * 66 : 0) + 70;
  const colW = 480;
  const xs = [48, W - 48 - colW];

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không vẽ được ảnh.');
  const spaced = (px: number) => { if ('letterSpacing' in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${px}px`; };
  const text = (t: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', spacing = 0, maxWidth?: number) => {
    let s = size;
    ctx.font = `700 ${s}px ${FONT}`;
    spaced(spacing);
    while (maxWidth && ctx.measureText(t).width > maxWidth && s > 16) { s -= 2; ctx.font = `700 ${s}px ${FONT}`; }
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(t, x, y);
  };

  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#123524');
  g.addColorStop(1, '#07130d');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  if (bgImg && photo) {
    const k = Math.max(W / bgImg.width, H / bgImg.height);
    ctx.drawImage(bgImg, (W - bgImg.width * k) / 2, (H - bgImg.height * k) / 2, bgImg.width * k, bgImg.height * k);
    ctx.fillStyle = `rgba(0,0,0,${photo.dim})`;
    ctx.fillRect(0, 0, W, H);
  }

  if (brand) {
    ctx.save();
    roundRect(ctx, 36, 36, 104, 104, 24);
    ctx.clip();
    ctx.drawImage(brand, 36, 36, 104, 104);
    ctx.restore();
  }
  // big slanted title: first word white, the rest in the accent colour
  const words = title.split(' ');
  ctx.save();
  ctx.transform(1, 0, Math.tan((-10 * Math.PI) / 180), 1, 0, 0);
  ctx.font = `700 170px ${FONT}`;
  spaced(6);
  const widths = words.map((w, i) => ctx.measureText(i < words.length - 1 ? `${w} ` : w).width);
  let tx = W / 2 + 40 - widths.reduce((a, b) => a + b, 0) / 2;
  ctx.textAlign = 'left';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,.4)';
  words.forEach((w, i) => {
    const t = i < words.length - 1 ? `${w} ` : w;
    ctx.strokeText(t, tx, 170);
    ctx.fillStyle = i ? '#c6f432' : '#fff';
    ctx.fillText(t, tx, 170);
    tx += widths[i];
  });
  ctx.restore();
  // accent bar under the title, then the tag + match line
  ctx.fillStyle = '#c6f432';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 150, 222);
  ctx.lineTo(W / 2 + 170, 222);
  ctx.lineTo(W / 2 + 150, 232);
  ctx.lineTo(W / 2 - 170, 232);
  ctx.closePath();
  ctx.fill();
  text([tag, subtitle].filter(Boolean).join('  ·  '), W / 2, 288, 38, '#fff', 'center', 4, W - 96);
  ctx.strokeStyle = 'rgba(255,255,255,.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(W / 2, top + 6);
  ctx.lineTo(W / 2, H - 50);
  ctx.stroke();

  const row = (m: SheetTeam['members'][number], x: number, y: number, small: boolean, gk = false) => {
    const h = small ? 54 : 70;
    const r = small ? 22 : 30;
    const base = y + h / 2 + (small ? 10 : 13);
    ctx.fillStyle = 'rgba(6,18,12,.72)';
    roundRect(ctx, x, y, colW, h, 14);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + 18 + r, y + h / 2, r, 0, Math.PI * 2);
    ctx.fillStyle = '#0b1a14';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.25)';
    ctx.lineWidth = 2;
    ctx.stroke();
    text(m.number == null ? '–' : String(m.number), x + 18 + r, base, small ? 26 : 34, '#fff', 'center');
    const nameX = x + 18 + r * 2 + 16;
    text(m.name.toUpperCase(), nameX, base, small ? 30 : 38, '#fff', 'left', 1, colW - (nameX - x) - 70);
    if (gk) {
      ctx.fillStyle = '#c6f432';
      roundRect(ctx, x + colW - 122, y + 17, 62, 36, 9);
      ctx.fill();
      text('GK', x + colW - 91, y + 44, 28, '#0b1a14', 'center', 1);
    }
    if (TIER[m.tier]) text(TIER[m.tier], x + colW - 22, base, small ? 30 : 38, TIER_COLOR[m.tier], 'right');
  };

  teams.forEach((t, i) => {
    const x = xs[i];
    text(t.name.toUpperCase(), x, top + 38, 64, ACCENT[i], 'left', 2);
    const logo = logos[i];
    if (logo) {
      const k = Math.min(72 / logo.width, 72 / logo.height);
      ctx.drawImage(logo, x + colW - logo.width * k, top + 38 - 60 + (72 - logo.height * k) / 2, logo.width * k, logo.height * k);
    }
    let y = top + 70;
    const first = t.members.slice(0, TEAM_SIZE);
    const gk = first[GK_INDEX];
    const starters = gk ? [gk, ...first.filter((m) => m !== gk).sort(byTier)] : first;
    starters.forEach((m, k) => { row(m, x, y, false, k === 0 && !!gk); y += rowH; });
    const subs = t.members.slice(TEAM_SIZE).sort(byTier);
    if (subs.length) {
      y += 22;
      subs.forEach((m) => { row(m, x, y, true); y += 66; });
    }
  });

  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Không tạo được ảnh.'))), type, 0.9));
}
