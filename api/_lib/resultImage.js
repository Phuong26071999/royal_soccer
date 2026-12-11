'use strict';

/** The match-result poster the Zalo bot sends for "show kết quả trận": huge score digits, crests, scorers (with a ball per goal) on each side. Pure SVG. */

const { LOGO, esc } = require('./lineupImage');

const W = 1080;
const clip = (v, n) => { const t = String(v || ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** "Player of the Match" strip, one line: POTM tag, name, what they did in this match. */
function potm(m, y) {
  const cy = y + 38;
  const facts = [m.team ? `ĐỘI ${m.team}` : '', m.g ? `${m.g} BÀN` : '', m.a ? `${m.a} KT` : ''].filter(Boolean).join(' · ');
  return `<g>
    <rect x="130" y="${y}" width="820" height="76" rx="38" fill="rgba(0,0,0,.6)" stroke="#ffd84a" stroke-width="2.5"/>
    <rect x="160" y="${cy - 17}" width="84" height="34" rx="17" fill="#ffd84a"/>
    <text x="202" y="${cy + 9}" text-anchor="middle" font-size="26" fill="#1a1400" letter-spacing="3">POTM</text>
    <text x="264" y="${cy + 13}" font-size="40" fill="#fff" letter-spacing="2">${esc(clip(m.name, 16).toUpperCase())}</text>
    <text x="926" y="${cy + 9}" text-anchor="end" font-size="26" fill="rgba(255,255,255,.75)" letter-spacing="2">${esc(facts)}</text></g>`;
}

/** teams: [{ name, logo }], score: [a, b] | null, scorers: [{ name, team, g, a }], mvp: { name, team } | null. */
function buildResultSvg({ when = '', place = '', teams, score = null, scorers = [], mvp = null, background = null, goal = null }) {
  // goal poster of a match without teams: no score to show, so it shows the scorer's goals and a centred list
  const solo = !!goal && !score;
  const win = score && score[0] !== score[1] ? (score[0] > score[1] ? 0 : 1) : -1;
  const per = solo ? [scorers.slice(0, 10), []] : [1, 2].map((n) => scorers.filter((r) => r.team === n).slice(0, 10));
  const rows = Math.max(per[0].length, per[1].length);
  const digits = score ? Math.max(String(score[0]).length, String(score[1]).length) : 1;
  const size = digits > 1 ? 330 : 420;
  const baseY = 520;
  const listY = 820;
  const rowH = 54;
  const footY = listY + Math.max(rows, 1) * rowH + 30;
  const H = Math.max(1140, footY + (mvp ? 120 : 40) + 140);
  const color = (i) => (win === i ? '#c6f432' : '#fff');

  // one list per team, one ball per goal (up to 4, then one ball and "×n"), the name hugging the centre line
  const soloList = () => per[0].map((r, k) => `<text x="540" y="${listY + k * rowH}" text-anchor="middle" font-size="38" fill="${goal && goal.id === r.id ? '#c6f432' : '#fff'}" letter-spacing="1">${esc(clip(r.name, 16).toUpperCase())}  ·  ${r.g} BÀN${r.a ? `  ·  ${r.a} KT` : ''}</text>`).join('');
  const list = (i) => per[i].map((r, k) => {
    const y = listY + k * rowH;
    const left = i === 0;
    const dir = left ? -1 : 1;
    const ox = left ? -26 : 0;   // a ball is 26 wide: on the left side it grows leftwards
    const from = left ? 500 : 580;
    const n = Math.min(r.g, 4);
    const balls = r.g > 4
      ? `<use href="#ball" transform="translate(${from + ox} ${y - 26})"/><text x="${from + dir * 34}" y="${y}" text-anchor="${left ? 'end' : 'start'}" font-size="32" fill="#c6f432">×${r.g}</text>`
      : Array.from({ length: n }, (_, j) => `<use href="#ball" transform="translate(${from + dir * j * 30 + ox} ${y - 26})"/>`).join('');
    return `<text x="${left ? 366 : 714}" y="${y}" text-anchor="${left ? 'end' : 'start'}" font-size="38" fill="${goal && goal.id === r.id ? '#c6f432' : '#fff'}" letter-spacing="1">${esc(clip(r.name, 12).toUpperCase())}${r.a ? `<tspan dx="8" dy="-5" fill="rgba(255,255,255,.55)" font-size="26">${r.a} KT</tspan>` : ''}</text>${balls}`;
  }).join('');

  const crest = (t, i) => {
    const cx = i === 0 ? 270 : 810;
    return t.logo
      ? `<image href="${t.logo}" x="${cx - 55}" y="590" width="110" height="110" preserveAspectRatio="xMidYMid meet"/>`
      : `<circle cx="${cx}" cy="645" r="52" fill="rgba(0,0,0,.45)" stroke="${color(i)}" stroke-width="4"/><text x="${cx}" y="668" text-anchor="middle" font-size="64" fill="${color(i)}">${i + 1}</text>`;
  };

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Barlow Condensed, Arial, sans-serif" font-weight="700">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#123524"/><stop offset="1" stop-color="#07130d"/></linearGradient>
    <linearGradient id="top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".7"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>
    <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset=".35" stop-color="#000" stop-opacity=".75"/><stop offset="1" stop-color="#000" stop-opacity=".94"/></linearGradient>
    <g id="ball"><circle cx="13" cy="13" r="12" fill="#fff" stroke="#111" stroke-width="1.6"/><polygon points="13,7.2 18.5,11.2 16.4,17.6 9.6,17.6 7.5,11.2" fill="#111"/><path d="M13 7.2V1.5M18.5 11.2l5.6-1.8M16.4 17.6l3.4 4.8M9.6 17.6l-3.4 4.8M7.5 11.2L1.9 9.4" stroke="#111" stroke-width="1.6" fill="none"/></g>
    <clipPath id="lg"><circle cx="540" cy="62" r="37"/></clipPath>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  ${background ? `<image href="${background.href}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/><rect width="${W}" height="${H}" fill="#000" fill-opacity="${Math.min(background.dim, 0.35)}"/>` : ''}
  <rect width="${W}" height="260" fill="url(#top)"/>
  <rect x="0" y="${listY - 330}" width="${W}" height="${H - listY + 330}" fill="url(#fade)"/>
    ${solo ? `<text x="540" y="${baseY + 50}" text-anchor="middle" font-size="${size}" fill="#c6f432">${goal.count || 1}</text><text x="540" y="${baseY + 140}" text-anchor="middle" font-size="46" fill="rgba(255,255,255,.85)" letter-spacing="8">BÀN TRONG TRẬN</text>` : `<text x="495" y="${baseY}" text-anchor="end" font-size="${size}" fill="${color(0)}" letter-spacing="-6">${score ? score[0] : '-'}</text>
  <text x="585" y="${baseY}" text-anchor="start" font-size="${size}" fill="${color(1)}" letter-spacing="-6">${score ? score[1] : '-'}</text>
  <text x="540" y="${Math.round(baseY - size * 0.35 + 16)}" text-anchor="middle" font-size="48" fill="rgba(255,255,255,.85)" letter-spacing="2">VS</text>`}
  <circle cx="540" cy="62" r="40" fill="rgba(255,255,255,.95)"/>
  ${LOGO ? `<image href="${LOGO}" x="505" y="27" width="70" height="70" clip-path="url(#lg)"/>` : ''}
  <text x="540" y="156" text-anchor="middle" font-size="52" fill="#fff" letter-spacing="10">${goal ? 'GOAL!' : 'FULL TIME'}</text>
  <rect x="500" y="172" width="80" height="6" fill="#c6f432"/>
  ${goal ? `<text x="540" y="222" text-anchor="middle" font-size="40" fill="#fff" letter-spacing="3">${esc(clip(`${goal.scorer.name}${goal.scorer.number != null ? ` (${goal.scorer.number})` : ''}${goal.assist ? ` · KT ${goal.assist.name}${goal.assist.number != null ? ` (${goal.assist.number})` : ''}` : ''}`, 40).toUpperCase())}</text>` : ''}
  ${solo ? '' : teams.map(crest).join('\n  ')}
  ${solo ? '' : `<text x="270" y="750" text-anchor="middle" font-size="36" fill="${color(0)}" letter-spacing="8">${esc(teams[0].name.toUpperCase())}</text>
  <text x="810" y="750" text-anchor="middle" font-size="36" fill="${color(1)}" letter-spacing="8">${esc(teams[1].name.toUpperCase())}</text>`}
  ${solo ? '' : `<line x1="540" y1="${listY - 34}" x2="540" y2="${footY - 40}" stroke="rgba(255,255,255,.25)" stroke-width="2"/>`}
  ${solo ? soloList() : `${list(0)}
  ${list(1)}`}
  ${mvp ? potm(mvp, footY + 30) : ''}
  <text x="${W / 2}" y="${H - 60}" text-anchor="middle" font-size="32" fill="rgba(255,255,255,.85)" letter-spacing="6">${esc(clip([when, place].filter(Boolean).join(' · '), 60).toUpperCase())}</text>
</svg>`;
}

module.exports = { buildResultSvg };
