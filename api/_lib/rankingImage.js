'use strict';

/**
 * The leaderboard picture ("ranking top goals" / "top assists") the Zalo bot sends, in the same look as the lineup sheet.
 * buildRankingSvg() is pure; rowsOf() adds up the career numbers (hand-entered base + every match).
 */

const { LOGO, esc } = require('./lineupImage');
const { careerOf } = require('./zaloData');

const W = 1080;
// the bar ends well before the widest value ('12 KIẾN TẠO', right-aligned at the card's edge)
const BAR_X = 560;
const BAR_W = 190;
const MEDAL = ['#ffd84a', '#d5dde6', '#d9a066'];
const KINDS = {
  goals: { title: 'TOP GOALS', tag: 'BẢNG XẾP HẠNG GHI BÀN', unit: 'bàn', pick: (c) => c.goals },
  assists: { title: 'TOP ASSISTS', tag: 'BẢNG XẾP HẠNG KIẾN TẠO', unit: 'kiến tạo', pick: (c) => c.assists },
};

/** Up to `limit` members with a positive count, best first: [{ name, number, value }]. */
function rowsOf(state, kind = 'goals', limit = 10) {
  const { pick } = KINDS[kind] || KINDS.goals;
  return (state.members || [])
    .map((m) => ({ name: m.name, number: m.number, value: pick(careerOf(state, m)) }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'vi'))
    .slice(0, limit);
}

function buildRankingSvg({ kind = 'goals', rows, background = null }) {
  const k = KINDS[kind] || KINDS.goals;
  const top = 290;
  const rowH = 96;
  const max = Math.max(...rows.map((r) => r.value), 1);
  const H = top + Math.max(rows.length, 1) * rowH + 150;
  const row = (r, i) => {
    const y = top + i * rowH;
    const first = i === 0;
    const medal = MEDAL[i];
    const bar = Math.round((r.value / max) * BAR_W);
    // the number follows the name in the same text, so it can never sit on it; a very long name is cut short of the bar
    const name = String(r.name).length > 18 ? `${String(r.name).slice(0, 17)}…` : String(r.name);
    return `<g transform="translate(48 ${y})">
    <rect width="${W - 96}" height="82" rx="18" fill="rgba(6,18,12,.72)" stroke="${first ? '#c6f432' : 'rgba(255,255,255,.12)'}" stroke-width="${first ? 3 : 2}"/>
    <circle cx="50" cy="41" r="30" fill="${medal || '#0b1a14'}" stroke="rgba(255,255,255,.25)" stroke-width="2"/>
    <text x="50" y="55" text-anchor="middle" font-size="40" fill="${medal ? '#0b1a14' : '#fff'}">${i + 1}</text>
    <text x="104" y="56" font-size="44" fill="#fff" letter-spacing="1">${esc(name.toUpperCase())}${r.number != null ? `<tspan dx="14" font-size="30" fill="rgba(255,255,255,.5)">#${esc(String(r.number))}</tspan>` : ''}</text>
    <rect x="${BAR_X}" y="31" width="${BAR_W}" height="20" rx="10" fill="rgba(255,255,255,.1)"/>
    <rect x="${BAR_X}" y="31" width="${bar}" height="20" rx="10" fill="${first ? '#c6f432' : '#7be0a3'}"/>
    <text x="${W - 96 - 28}" y="58" text-anchor="end" font-size="56" fill="#c6f432">${r.value}<tspan font-size="28" fill="rgba(255,255,255,.7)" dx="8">${k.unit.toUpperCase()}</tspan></text></g>`;
  };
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
    <text y="156" fill="#c6f432" opacity=".55" filter="url(#soft)">${esc(k.title)}</text>
    <text y="156" stroke="rgba(0,0,0,.45)" stroke-width="3" paint-order="stroke">${k.title.split(' ').map((w, i) => `<tspan fill="url(#${i ? 'tg2' : 'tg1'})">${esc(w)}${i ? '' : ' '}</tspan>`).join('')}</text>
  </g>
  <polygon points="${W / 2 - 150},186 ${W / 2 + 170},186 ${W / 2 + 150},194 ${W / 2 - 170},194" fill="#c6f432"/>
  <text x="${W / 2}" y="244" text-anchor="middle" font-size="30" fill="rgba(255,255,255,.8)" letter-spacing="10">${esc(k.tag)}</text>
  ${rows.length ? rows.map(row).join('\n') : `<text x="${W / 2}" y="${top + 80}" text-anchor="middle" font-size="44" fill="#fff">Chưa có số liệu</text>`}
  <line x1="48" y1="${H - 110}" x2="${W - 48}" y2="${H - 110}" stroke="rgba(198,244,50,.5)" stroke-width="2"/>
  <text x="${W / 2}" y="${H - 48}" text-anchor="middle" font-size="40" fill="#c6f432" letter-spacing="6">GIẤC MƠ SÂN CỎ</text>
</svg>`;
}

module.exports = { buildRankingSvg, rowsOf, KINDS };
