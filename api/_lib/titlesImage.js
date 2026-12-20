'use strict';

/** The fun-titles ranking poster the Zalo bot sends: a gold champion block, then ranked rows with vote bars. Pure SVG. */

const { LOGO, esc } = require('./lineupImage');

const W = 1080;
const GOLD = '#f6d77a';
const clip = (v, n) => { const t = String(v || ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

const crown = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})" fill="${GOLD}" stroke="rgba(0,0,0,.4)" stroke-width="3" paint-order="stroke">
    <polygon points="0,70 8,10 36,40 60,0 84,40 112,10 120,70"/><rect x="0" y="76" width="120" height="14" rx="5"/></g>`;

/** rows: [{ label, note, n }] sorted by votes, n = votes. */
function buildTitlesSvg({ kicker = 'DANH HIỆU', heading = '', sub = '', rows = [], flat = false, background = null, extra = null }) {
  const shown = rows.slice(0, flat ? 25 : 9);
  const [first, ...rest] = flat ? [undefined, ...shown] : shown;
  const max = Math.max(1, ...shown.map((r) => r.n));
  const champY = 340;
  const listY = flat ? champY : champY + 250;
  const step = flat ? 92 : 98;
  // optional panel under the rows: a title and names wrapped into lines
  const words = extra ? extra.names.map((n) => clip(n, 18)) : [];
  const xlines = [];
  words.forEach((w) => { const last = xlines[xlines.length - 1]; if (last && (last + ', ' + w).length <= 40) xlines[xlines.length - 1] = `${last}, ${w}`; else xlines.push(w); });
  const extraY = listY + rest.length * step + 10;
  const extraH = extra ? 96 + xlines.length * 48 : 0;
  const H = Math.max(900, extraY + extraH + 150);
  const champ = first ? `<g transform="translate(50 ${champY})">
    <rect width="980" height="214" rx="36" fill="url(#gold)"/>
    <rect x="8" y="8" width="964" height="198" rx="30" fill="url(#face)"/>
    ${first.held ? crown(40, 56, 1.1) : ''}
    <text x="210" y="102" font-size="${first.label.length > 18 ? 66 : 84}" fill="${GOLD}" stroke="rgba(0,0,0,.4)" stroke-width="3" paint-order="stroke" letter-spacing="2">${esc(clip(first.label, 24).toUpperCase())}</text>
    <text x="212" y="156" font-size="40" fill="rgba(255,255,255,.85)" letter-spacing="4">${esc(clip(first.note || sub, 24).toUpperCase())}</text>
    <g transform="translate(852 107)"><circle r="78" fill="rgba(0,0,0,.35)" stroke="${GOLD}" stroke-width="5"/>
    <text y="22" text-anchor="middle" font-size="84" fill="#fff">${first.n}</text>
    <text y="58" text-anchor="middle" font-size="26" fill="${GOLD}" letter-spacing="3">PHIẾU</text></g></g>` : '';
  const row = (r, i) => {
    const y = listY + i * step;
    const bar = Math.max(40, Math.round((flat ? Math.min(1, r.n / 10) : r.n / max) * 980));
    return `<g transform="translate(50 ${y})">
    <rect width="980" height="82" rx="24" fill="rgba(6,18,12,.72)" stroke="${flat && r.held ? GOLD : 'rgba(255,255,255,.14)'}" stroke-width="${flat && r.held ? 3 : 2}"/>
    <rect width="${bar}" height="82" rx="24" fill="${GOLD}" fill-opacity=".14"/>
    <circle cx="52" cy="41" r="28" fill="${r.held && flat ? GOLD : 'none'}" stroke="${GOLD}" stroke-width="3"/>
    <text x="52" y="53" text-anchor="middle" font-size="36" fill="${r.held && flat ? '#1a1400' : GOLD}">${i + (flat ? 1 : 2)}</text>
    <text x="104" y="${r.note ? 40 : 54}" font-size="44" fill="#fff" letter-spacing="2">${esc(clip(r.label, 24).toUpperCase())}</text>
    ${r.note ? `<text x="106" y="70" font-size="26" fill="rgba(255,255,255,.65)" letter-spacing="3">${esc(clip(r.note, 36).toUpperCase())}</text>` : ''}
    <text x="940" y="56" text-anchor="end" font-size="50" fill="${GOLD}">${r.n}<tspan font-size="24" fill="rgba(255,255,255,.7)" dx="8" letter-spacing="2">${r.unit ? (r.held ? 'NGƯỜI BẦU' : `${r.unit} NGƯỜI`) : 'PHIẾU'}</tspan></text></g>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Barlow Condensed, Arial, sans-serif" font-weight="700">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#123524"/><stop offset="1" stop-color="#07130d"/></linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#f8e7a8"/><stop offset=".45" stop-color="#c79d44"/><stop offset="1" stop-color="#f3dc92"/></linearGradient>
    <linearGradient id="face" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="#3d1410"/><stop offset=".55" stop-color="#220d0c"/><stop offset="1" stop-color="#0c0e1d"/></linearGradient>
    <clipPath id="lg"><rect x="36" y="36" width="104" height="104" rx="24"/></clipPath>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  ${background ? `<image href="${background.href}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/><rect width="${W}" height="${H}" fill="#000" fill-opacity="${background.dim}"/>` : ''}
  ${LOGO ? `<image href="${LOGO}" x="36" y="36" width="104" height="104" clip-path="url(#lg)"/>` : ''}
  <text x="${W / 2}" y="120" text-anchor="middle" font-size="38" fill="rgba(255,255,255,.85)" letter-spacing="18">${esc(kicker)}</text>
  <text x="${W / 2}" y="232" text-anchor="middle" font-size="${heading.length > 16 ? 88 : 116}" fill="${GOLD}" letter-spacing="4" stroke="rgba(0,0,0,.45)" stroke-width="3" paint-order="stroke">${esc(clip(heading, 24).toUpperCase())}</text>
  <line x1="300" y1="262" x2="780" y2="262" stroke="${GOLD}" stroke-opacity=".6" stroke-width="3"/>
  <text x="${W / 2}" y="308" text-anchor="middle" font-size="30" fill="rgba(255,255,255,.75)" letter-spacing="6">${esc(sub.toUpperCase())}</text>
  ${champ}
  ${rest.map(row).join('\n  ')}
  ${extra ? `<g transform="translate(50 ${extraY})"><rect width="980" height="${extraH - 20}" rx="24" fill="rgba(6,18,12,.72)" stroke="rgba(255,255,255,.14)" stroke-width="2"/>
    <text x="36" y="58" font-size="36" fill="${GOLD}" letter-spacing="4">${esc(extra.title.toUpperCase())}</text>
    ${xlines.map((l, i) => `<text x="36" y="${104 + i * 48}" font-size="34" fill="rgba(255,255,255,.85)" letter-spacing="1">${esc(l)}</text>`).join('')}</g>` : ''}
  <text x="${W / 2}" y="${H - 56}" text-anchor="middle" font-size="40" fill="#c6f432" letter-spacing="6">GIẤC MƠ SÂN CỎ</text>
</svg>`;
}

module.exports = { buildTitlesSvg };
