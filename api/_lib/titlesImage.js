'use strict';

/** The fun-titles poster the Zalo bot sends for "danh hiệu ...": a heading and ranked rows with vote bars. Pure SVG. */

const { LOGO, esc } = require('./lineupImage');

const W = 1080;
const clip = (v, n) => { const t = String(v || ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** rows: [{ label, note, n }] already sorted, n = votes. */
function buildTitlesSvg({ heading = '', sub = '', rows = [], background = null }) {
  const shown = rows.slice(0, 10);
  const max = Math.max(1, ...shown.map((r) => r.n));
  const top = 330;
  const step = 104;
  const H = Math.max(900, top + shown.length * step + 190);
  const row = (r, i) => {
    const y = top + i * step;
    const bar = Math.max(24, Math.round((r.n / max) * 600));
    const lead = i === 0;
    return `<g transform="translate(60 ${y})">
    <rect width="960" height="88" rx="26" fill="rgba(6,18,12,.74)" stroke="${lead ? '#ffd84a' : 'rgba(255,255,255,.14)'}" stroke-width="${lead ? 4 : 2}"/>
    <rect x="18" y="62" width="${bar}" height="10" rx="5" fill="${lead ? '#ffd84a' : '#c6f432'}" opacity=".9"/>
    <text x="30" y="46" font-size="44" fill="${lead ? '#ffd84a' : '#fff'}" letter-spacing="2">${esc(clip(r.label, 22).toUpperCase())}</text>
    ${r.note ? `<text x="${930 - 150}" y="46" text-anchor="end" font-size="28" fill="rgba(255,255,255,.7)" letter-spacing="2">${esc(clip(r.note, 18).toUpperCase())}</text>` : ''}
    <text x="930" y="52" text-anchor="end" font-size="52" fill="${lead ? '#ffd84a' : '#c6f432'}">${r.n}<tspan font-size="26" fill="rgba(255,255,255,.7)" dx="8">PHIẾU</tspan></text></g>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Barlow Condensed, Arial, sans-serif" font-weight="700">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#123524"/><stop offset="1" stop-color="#07130d"/></linearGradient>
    <clipPath id="lg"><rect x="36" y="36" width="104" height="104" rx="24"/></clipPath>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  ${background ? `<image href="${background.href}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/><rect width="${W}" height="${H}" fill="#000" fill-opacity="${background.dim}"/>` : ''}
  ${LOGO ? `<image href="${LOGO}" x="36" y="36" width="104" height="104" clip-path="url(#lg)"/>` : ''}
  <text x="${W / 2}" y="130" text-anchor="middle" font-size="40" fill="rgba(255,255,255,.85)" letter-spacing="16">DANH HIỆU</text>
  <polygon points="${W / 2 - 110},152 ${W / 2 + 130},152 ${W / 2 + 110},160 ${W / 2 - 130},160" fill="#c6f432"/>
  <text x="${W / 2}" y="250" text-anchor="middle" font-size="${heading.length > 16 ? 84 : 110}" fill="#fff" letter-spacing="4" stroke="rgba(0,0,0,.45)" stroke-width="3" paint-order="stroke">${esc(clip(heading, 24).toUpperCase())}</text>
  <text x="${W / 2}" y="300" text-anchor="middle" font-size="32" fill="rgba(255,255,255,.75)" letter-spacing="5">${esc(sub.toUpperCase())}</text>
  ${shown.map(row).join('\n  ')}
  <text x="${W / 2}" y="${H - 60}" text-anchor="middle" font-size="40" fill="#c6f432" letter-spacing="6">GIẤC MƠ SÂN CỎ</text>
</svg>`;
}

module.exports = { buildTitlesSvg };
