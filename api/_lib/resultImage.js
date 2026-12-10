'use strict';

/** The match-result picture the Zalo bot sends for "show kết quả trận": score, MVP and who scored. Pure SVG. */

const { LOGO, esc } = require('./lineupImage');

const W = 1080;
const clip = (v, n) => { const t = String(v || ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** teams: [{ name, logo }], score: [a, b] | null, scorers: [{ name, team, g, a }], mvp: { name, team } | null. */
function buildResultSvg({ when = '', place = '', teams, score = null, scorers = [], mvp = null, background = null }) {
  const win = score && score[0] !== score[1] ? (score[0] > score[1] ? 0 : 1) : -1;
  const side = (t, i) => {
    const x = 40 + i * 520;
    const on = win === i;
    return `<g transform="translate(${x} 300)">
    <rect width="480" height="330" rx="26" fill="rgba(6,18,12,.74)" stroke="${on ? '#c6f432' : 'rgba(255,255,255,.14)'}" stroke-width="${on ? 4 : 2}"/>
    ${t.logo ? `<image href="${t.logo}" x="${i === 0 ? 24 : 350}" y="22" width="106" height="106" preserveAspectRatio="xMidYMid meet"/>` : ''}
    <text x="${i === 0 ? 450 : 30}" y="76" text-anchor="${i === 0 ? 'end' : 'start'}" font-size="52" fill="#fff" letter-spacing="3">${esc(t.name.toUpperCase())}</text>
    <text x="240" y="270" text-anchor="middle" font-size="190" fill="${on ? '#c6f432' : '#fff'}">${score ? score[i] : '-'}</text>
    ${on ? '<text x="240" y="312" text-anchor="middle" font-size="34" fill="#ffd84a" letter-spacing="8">THẮNG</text>' : ''}</g>`;
  };
  const mvpY = 690;
  const listY = mvp ? 830 : 740;
  const rows = scorers.map((r, i) => `<g transform="translate(40 ${listY + 46 + i * 66})">
    <circle cx="26" cy="26" r="22" fill="#c6f432"/><text x="26" y="38" text-anchor="middle" font-size="30" fill="#0b1a14">${i + 1}</text>
    <text x="70" y="38" font-size="38" fill="#fff" letter-spacing="1">${esc(clip(r.name, 16).toUpperCase())}</text>
    <text x="440" y="38" font-size="28" fill="rgba(255,255,255,.55)">${r.team ? `ĐỘI ${r.team}` : ''}</text>
    <text x="1000" y="38" text-anchor="end" font-size="34" fill="#c6f432">${r.g} BÀN${r.a ? ` · ${r.a} KT` : ''}</text></g>`).join('');
  const H = Math.max(1000, listY + (scorers.length ? 46 + scorers.length * 66 : 0) + 190);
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
    <text y="156" fill="#c6f432" opacity=".55" filter="url(#soft)">KẾT QUẢ</text>
    <text y="156" stroke="rgba(0,0,0,.45)" stroke-width="3" paint-order="stroke"><tspan fill="url(#tg1)">KẾT </tspan><tspan fill="url(#tg2)">QUẢ</tspan></text>
  </g>
  <polygon points="${W / 2 - 150},186 ${W / 2 + 170},186 ${W / 2 + 150},194 ${W / 2 - 170},194" fill="#c6f432"/>
  <text x="${W / 2}" y="244" text-anchor="middle" font-size="30" fill="rgba(255,255,255,.8)" letter-spacing="6">${esc(clip([when, place].filter(Boolean).join(' · '), 56).toUpperCase())}</text>
  ${teams.map(side).join('\n  ')}
  <g transform="translate(${W / 2} 300)"><circle r="42" fill="#0b1a14" stroke="#c6f432" stroke-width="5"/><text y="16" text-anchor="middle" font-size="46" fill="#c6f432">VS</text></g>
  ${mvp ? `<g transform="translate(40 ${mvpY})"><rect width="1000" height="104" rx="22" fill="rgba(6,18,12,.74)" stroke="#ffd84a" stroke-width="3"/>
    <text x="34" y="46" font-size="28" fill="#ffd84a" letter-spacing="6">MVP CỦA TRẬN</text>
    <text x="34" y="88" font-size="46" fill="#fff" letter-spacing="2">${esc(clip(mvp.name, 20).toUpperCase())}${mvp.team ? ` <tspan font-size="30" fill="rgba(255,255,255,.6)">· ĐỘI ${mvp.team}</tspan>` : ''}</text></g>` : ''}
  ${scorers.length ? `<text x="40" y="${listY + 20}" font-size="30" fill="#c6f432" letter-spacing="6">GHI BÀN · KIẾN TẠO</text>` : ''}
  ${rows}
  <line x1="48" y1="${H - 110}" x2="${W - 48}" y2="${H - 110}" stroke="rgba(198,244,50,.5)" stroke-width="2"/>
  <text x="${W / 2}" y="${H - 48}" text-anchor="middle" font-size="40" fill="#c6f432" letter-spacing="6">GIẤC MƠ SÂN CỎ</text>
</svg>`;
}

module.exports = { buildResultSvg };
