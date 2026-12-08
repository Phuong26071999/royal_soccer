'use strict';

/** The scouting picture ("soi kèo") the Zalo bot sends for "đánh giá sức mạnh 2 đội": two team cards, who shines, a verdict. Pure SVG. */

const { LOGO, esc } = require('./lineupImage');

const W = 1080;
const clip = (v, n) => { const t = String(v || ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
/** Keeps letters, digits and plain punctuation (the bundled font has no emoji). */
const plain = (v) => String(v || '').replace(/[^\p{L}\p{N}\s.,()%/:;!?-]/gu, '').replace(/\s+/g, ' ').trim();

/**
 * teams: [{ name, power, label, count, goals, star, logo, lead }], hot: [{ name, team, g, a }], named: [{ name, team, text }].
 */
function buildMatchupSvg({ when = '', place = '', teams, verdict = '', hot = [], named = [], background = null }) {
  const card = (t, i) => {
    const x = 40 + i * 520;
    const bar = Math.round((t.power / 5) * 420);
    return `<g transform="translate(${x} 330)">
    <rect width="480" height="470" rx="26" fill="rgba(6,18,12,.74)" stroke="${t.lead ? '#c6f432' : 'rgba(255,255,255,.14)'}" stroke-width="${t.lead ? 4 : 2}"/>
    ${t.logo ? `<image href="${t.logo}" x="352" y="22" width="106" height="106" preserveAspectRatio="xMidYMid meet"/>` : ''}
    <text x="30" y="68" font-size="52" fill="#fff" letter-spacing="3">${esc(t.name.toUpperCase())}</text>
    <text x="30" y="108" font-size="28" fill="rgba(255,255,255,.65)" letter-spacing="3">${t.count} NGƯỜI</text>
    <text x="30" y="250" font-size="150" fill="${t.lead ? '#c6f432' : '#fff'}">${t.power.toFixed(1)}<tspan font-size="44" fill="rgba(255,255,255,.6)" dx="8">/5</tspan></text>
    <text x="30" y="296" font-size="34" fill="#7be0a3" letter-spacing="4">${esc(String(t.label).toUpperCase())}</text>
    <rect x="30" y="322" width="420" height="16" rx="8" fill="rgba(255,255,255,.12)"/>
    <rect x="30" y="322" width="${bar}" height="16" rx="8" fill="${t.lead ? '#c6f432' : '#7be0a3'}"/>
    <text x="30" y="394" font-size="30" fill="rgba(255,255,255,.7)" letter-spacing="3">NGÔI SAO</text>
    <text x="30" y="440" font-size="44" fill="#ffd84a">${esc(clip(t.star, 16).toUpperCase())}</text>
    <text x="450" y="440" text-anchor="end" font-size="34" fill="rgba(255,255,255,.7)">${t.goals} BÀN</text></g>`;
  };
  const hotRows = hot.map((r, i) => `<g transform="translate(40 ${925 + i * 70})">
    <circle cx="30" cy="30" r="24" fill="#c6f432"/><text x="30" y="42" text-anchor="middle" font-size="34" fill="#0b1a14">${i + 1}</text>
    <text x="74" y="43" font-size="40" fill="#fff" letter-spacing="1">${esc(clip(r.name, 16).toUpperCase())}</text>
    <text x="440" y="43" font-size="28" fill="rgba(255,255,255,.55)">${esc(r.team.toUpperCase())}</text>
    <text x="1000" y="43" text-anchor="end" font-size="36" fill="#c6f432">${r.g} BÀN · ${r.a} KT</text></g>`).join('');
  const nameY = 925 + Math.max(hot.length, 1) * 70 + 34;
  const H = Math.max(1180, nameY + named.length * 48 + 170);
  const teaseRows = named.map((r, i) => `<text x="40" y="${nameY + i * 48}" font-size="30" fill="#fff">${esc(clip(r.name, 16))} (${esc(r.team)}): <tspan fill="rgba(255,255,255,.75)">${esc(clip(plain(r.text), 64))}</tspan></text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Barlow Condensed, Arial, sans-serif" font-weight="700">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#123524"/><stop offset="1" stop-color="#07130d"/></linearGradient>
    <linearGradient id="tg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#8fb4cf"/></linearGradient>
    <linearGradient id="tg2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eaff7a"/><stop offset="1" stop-color="#8ccf12"/></linearGradient>
    <radialGradient id="glow"><stop offset="0" stop-color="#5cc8ff" stop-opacity=".5"/><stop offset="1" stop-color="#5cc8ff" stop-opacity="0"/></radialGradient>
    <clipPath id="lg"><rect x="36" y="36" width="104" height="104" rx="24"/></clipPath>
    <filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="14"/></filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  ${background ? `<image href="${background.href}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/><rect width="${W}" height="${H}" fill="#000" fill-opacity="${background.dim}"/>` : ''}
  ${LOGO ? `<circle cx="88" cy="88" r="190" fill="url(#glow)"/><image href="${LOGO}" x="36" y="36" width="104" height="104" clip-path="url(#lg)"/>` : ''}
  <g transform="skewX(-10) translate(${W / 2 + 26} 0)" font-size="124" letter-spacing="10" text-anchor="middle">
    <text y="156" fill="#c6f432" opacity=".55" filter="url(#soft)">SOI KÈO</text>
    <text y="156" stroke="rgba(0,0,0,.45)" stroke-width="3" paint-order="stroke"><tspan fill="url(#tg1)">SOI </tspan><tspan fill="url(#tg2)">KÈO</tspan></text>
  </g>
  <polygon points="${W / 2 - 150},186 ${W / 2 + 170},186 ${W / 2 + 150},194 ${W / 2 - 170},194" fill="#c6f432"/>
  <text x="${W / 2}" y="244" text-anchor="middle" font-size="30" fill="rgba(255,255,255,.8)" letter-spacing="6">${esc(clip([when, place].filter(Boolean).join(' · '), 56).toUpperCase())}</text>
  ${teams.map(card).join('\n  ')}
  <g transform="translate(${W / 2} 330)"><circle r="42" fill="#0b1a14" stroke="#c6f432" stroke-width="5"/><text y="16" text-anchor="middle" font-size="46" fill="#c6f432">VS</text></g>
  <text x="${W / 2}" y="850" text-anchor="middle" font-size="32" fill="rgba(255,255,255,.9)">${esc(clip(plain(verdict), 80))}</text>
  ${hot.length ? `<text x="40" y="910" font-size="30" fill="#c6f432" letter-spacing="6">DỄ TOẢ SÁNG</text>` : ''}
  ${hotRows}
  ${teaseRows}
  <line x1="48" y1="${H - 110}" x2="${W - 48}" y2="${H - 110}" stroke="rgba(198,244,50,.5)" stroke-width="2"/>
  <text x="${W / 2}" y="${H - 48}" text-anchor="middle" font-size="40" fill="#c6f432" letter-spacing="6">GIẤC MƠ SÂN CỎ</text>
</svg>`;
}

module.exports = { buildMatchupSvg };
