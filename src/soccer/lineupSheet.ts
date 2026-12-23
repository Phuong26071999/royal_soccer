import { bgById, bgUrl } from './posterBg';

/** One team of the lineup sheet; the first TEAM_SIZE members are starters, the rest are subs. */
export interface SheetTeam { name: string; logo?: string; pitch?: boolean; members: { name: string; number: number | null; tier: number }[] }
export interface SheetData { title?: string; tag?: string; when?: string; place?: string; teams: SheetTeam[]; bg?: string }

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
export async function renderLineupSheet({ title = 'GAME DAY', tag = 'ĐỘI HÌNH', when = '', place = '', teams, bg }: SheetData, type: 'image/png' | 'image/jpeg' = 'image/jpeg'): Promise<Blob> {
  await document.fonts.load(`700 40px "Barlow Condensed"`).catch(() => []);
  const photo = bgById(bg);
  const bgImg = photo ? await loadImage(bgUrl(photo.id)) : null;

  const brand = await loadImage('/bg/xsofts.png');
  const logos = await Promise.all(teams.map((t) => (t.logo ? loadImage(t.logo) : Promise.resolve(null))));
  const rows = Math.max(...teams.map((t) => t.members.length), 1);
  const top = 290;
  const rowH = 84;
  const footerY = top + 70 + rows * rowH + 26;
  const H = footerY + 130;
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
    // soft light halo under the company logo
    const halo = ctx.createRadialGradient(88, 88, 0, 88, 88, 190);
    halo.addColorStop(0, 'rgba(92,200,255,.5)');
    halo.addColorStop(1, 'rgba(92,200,255,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, 280, 280);
    ctx.save();
    ctx.globalAlpha = 0.3;
    ctx.shadowColor = 'rgba(160,215,255,1)';
    ctx.shadowBlur = 40;
    roundRect(ctx, 36, 36, 104, 104, 24);
    ctx.fill();
    ctx.restore();
    ctx.save();
    roundRect(ctx, 36, 36, 104, 104, 24);
    ctx.clip();
    ctx.drawImage(brand, 36, 36, 104, 104);
    ctx.restore();
  }
  // slanted title: gradient fill, glow and an offset outline echo
  const words = title.split(' ');
  ctx.save();
  ctx.transform(1, 0, Math.tan((-10 * Math.PI) / 180), 1, 0, 0);
  ctx.font = `700 124px ${FONT}`;
  spaced(10);
  const widths = words.map((w, i) => ctx.measureText(i < words.length - 1 ? `${w} ` : w).width);
  const startX = W / 2 + 26 - widths.reduce((a, b) => a + b, 0) / 2;
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  const gradient = (c1: string, c2: string) => { const gr = ctx.createLinearGradient(0, 70, 0, 160); gr.addColorStop(0, c1); gr.addColorStop(1, c2); return gr; };
  let tx = startX;
  words.forEach((w, i) => {   // echo outline + glow
    const t = i < words.length - 1 ? `${w} ` : w;
    ctx.save();
    ctx.shadowColor = '#c6f432';
    ctx.shadowBlur = 28;
    ctx.fillStyle = 'rgba(198,244,50,.5)';
    ctx.fillText(t, tx, 156);
    ctx.restore();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(198,244,50,.55)';
    ctx.strokeText(t, tx + 7, 163);
    tx += widths[i];
  });
  tx = startX;
  words.forEach((w, i) => {
    const t = i < words.length - 1 ? `${w} ` : w;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,.45)';
    ctx.strokeText(t, tx, 156);
    ctx.fillStyle = i ? gradient('#eaff7a', '#8ccf12') : gradient('#ffffff', '#8fb4cf');
    ctx.fillText(t, tx, 156);
    tx += widths[i];
  });
  ctx.restore();
  ctx.fillStyle = '#c6f432';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 150, 186);
  ctx.lineTo(W / 2 + 170, 186);
  ctx.lineTo(W / 2 + 150, 194);
  ctx.lineTo(W / 2 - 170, 194);
  ctx.closePath();
  ctx.fill();
  text(tag, W / 2 + 7, 240, 30, 'rgba(255,255,255,.8)', 'center', 14);
  ctx.strokeStyle = 'rgba(255,255,255,.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(W / 2, top + 6);
  ctx.lineTo(W / 2, footerY - 12);
  ctx.stroke();
  // "VS" medallion between the two teams
  ctx.beginPath();
  ctx.arc(W / 2, top + 28, 36, 0, Math.PI * 2);
  ctx.fillStyle = '#0b1a14';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#c6f432';
  ctx.stroke();
  ctx.save();
  ctx.translate(W / 2, top + 42);
  ctx.transform(1, 0, Math.tan((-10 * Math.PI) / 180), 1, 0, 0);
  text('VS', 0, 0, 40, '#c6f432', 'center');
  ctx.restore();
  // footer: when and where
  ctx.strokeStyle = 'rgba(198,244,50,.5)';
  ctx.beginPath();
  ctx.moveTo(48, footerY);
  ctx.lineTo(W - 48, footerY);
  ctx.stroke();
  text(when, W / 2, footerY + 52, 44, '#c6f432', 'center', 3, W - 96);
  text(place, W / 2, footerY + 96, 34, '#fff', 'center', 2, W - 96);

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
    // outer edges: logo + name on the left for team 1, mirrored for team 2, so the middle is free for "VS"
    const left = i === 0;
    const logo = logos[i];
    const nx = left ? x + (logo ? 88 : 0) : x + colW - (logo ? 88 : 0);
    text(t.name.toUpperCase(), nx, top + 38, 64, ACCENT[i], left ? 'left' : 'right', 2);
    if (logo) {
      const k = Math.min(72 / logo.width, 72 / logo.height);
      ctx.drawImage(logo, (left ? x : x + colW - 72) + (72 - logo.width * k) / 2, top - 22 + (72 - logo.height * k) / 2, logo.width * k, logo.height * k);
    }
    if (t.pitch) {
      // the side that drew the pitch bibs: the same badge as on the bot's picture
      const px = left ? x + (logo ? 322 : 234) : x + colW - (logo ? 322 : 234);
      ctx.fillStyle = '#ff8a1f';
      roundRect(ctx, px - 92, top - 6, 184, 48, 24);
      ctx.fill();
      text('ÁO PITCH', px, top + 29, 32, '#1a0d00', 'center', 3);
    }
    let y = top + 70;
    // one list, no starters/subs split: the goalkeeper first, everyone else by tier
    const gk = t.members[GK_INDEX];
    const list = gk ? [gk, ...t.members.filter((m) => m !== gk).sort(byTier)] : [...t.members].sort(byTier);
    list.forEach((m, k) => { row(m, x, y, false, k === 0 && !!gk); y += rowH; });
  });

  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Không tạo được ảnh.'))), type, 0.9));
}
