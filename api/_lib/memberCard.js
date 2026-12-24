'use strict';

/**
 * The picture of one member ("thẻ cầu thủ") the Zalo bot sends for "thông tin <tên>": photo, name, number, tier and the career numbers,
 * in the same look as the lineup sheet. buildMemberSvg() is pure; avatarHref() reads the stored photo.
 */

const { LOGO, esc } = require('./lineupImage');
const { tallyOf } = require('./soccerStore');

const W = 1080;
const H = 1420;
const TIER = { 5: ['S', 'XUẤT SẮC', '#ffd84a'], 4: ['A', 'KHÁ', '#7be0a3'], 3: ['B', 'TRUNG BÌNH', '#e8ede9'], 2: ['C', 'ĐANG LÊN', '#d9a066'], 1: ['D', 'MỚI CHƠI', '#9aa6a0'] };

// same order and short names as the list under the web card (utils RANK_CRITERIA)
const CRITERIA = [['stamina', 'Thể lực'], ['iq', 'Tư duy'], ['shoot', 'Sút'], ['pass', 'Chuyền'], ['defend', 'Thủ'], ['build', 'Tổ chức'], ['skill', 'Skill'], ['gk', 'GK']];

/** The voted rank per criterion in two columns under the shield ('–' below 3 votes); '' when nothing has enough votes. */
function rankGrid(member, top) {
  const avgs = CRITERIA.map(([key]) => tallyOf(member, key).avg);
  if (!avgs.some(Boolean)) return '';
  return CRITERIA.map(([, label], i) => {
    const [letter, , color] = avgs[i] ? TIER[Math.round(avgs[i])] : ['–', '', '#9aa6a0'];
    const x = 40 + (i % 2) * 446;
    const y = top + Math.floor(i / 2) * 98;
    return `<rect x="${x}" y="${y}" width="434" height="86" rx="18" fill="#000" fill-opacity=".62"/><text x="${x + 30}" y="${y + 59}" font-size="46" fill="#e8ede9">${esc(label)}</text><text x="${x + 404}" y="${y + 64}" text-anchor="end" font-size="62" fill="${color}">${letter}</text>`;
  }).join('');
}

const initials = (name) => String(name || '?').trim().split(/\s+/).slice(-2).map((w) => w[0]).join('').toUpperCase();

const GOLD = '#f6d77a';
const SHIELD = (i) => `M${60 + i},${i} H${820 - i} L${880 - i},${60 + i} V${980 - i} C${880 - i},${1090 - i} 700,${1180 - i} 440,${1240 - 2 * i} C180,${1180 - i} ${i},${1090 - i} ${i},${980 - i} V${60 + i} Z`;
/** hex colour darkened by f (0..1 = share of the colour kept, the rest is black) */
const shade = (hex, f) => `#${[1, 3, 5].map((k) => Math.round(parseInt(hex.slice(k, k + 2), 16) * f).toString(16).padStart(2, '0')).join('')}`;

/**
 * The same look as the web player card: gold shield, club colour, tier and crest on the left, photo on the right,
 * name, the member's current fun title, and BÀN / KIẾN TẠO / TRẬN.
 * avatar / crest = data: URIs or ''. color = club colour (#rrggbb).
 */
function buildMemberSvg({ member, goals = 0, assists = 0, played = 0, avatar = '', crest = '', color = '#1f7a4a', clubName = '', background = null }) {
  const [letter] = TIER[member.tier] || TIER[3];
  const name = String(member.name || '').toUpperCase();
  // the member gets a title only once 10 different people voted for them; then the one with most votes (same rule as the web card)
  const voters = (member.titles || []).reduce((n, t) => n + t.votes.length, 0);
  const top = voters >= 10 ? (member.titles || []).reduce((a, t) => (t.votes.length > (a ? a.votes.length : 0) ? t : a), null) : null;
  const title = top ? top.text.replace(/(^|\s)\S/g, (c) => c.toUpperCase()).toUpperCase() : '';
  const mark = (clubName || String(member.name || '').trim().split(/\s+/).pop() || '').toUpperCase().slice(0, 8);
  const stat = (x, value, caption) => `<text x="${x}" y="1085" text-anchor="middle" font-size="96" fill="#fff">${value}<tspan font-size="34" fill="${GOLD}" dx="10" letter-spacing="2">${caption}</tspan></text>`;
  const watermark = Array.from({ length: 12 }, (_, r) => `<text x="${-200 + (r % 2) * 110}" y="${r * 130}" font-size="130" letter-spacing="8">${esc(`${mark} `.repeat(6))}</text>`).join('');
  const W2 = 960;
  const grid = rankGrid(member, 1310);
  const H2 = grid ? 1730 : 1320;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W2}" height="${H2}" viewBox="0 0 ${W2} ${H2}" font-family="Barlow Condensed, Arial, sans-serif" font-weight="700">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#123524"/><stop offset="1" stop-color="#07130d"/></linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#f8e7a8"/><stop offset=".45" stop-color="#c79d44"/><stop offset="1" stop-color="#f3dc92"/></linearGradient>
    <linearGradient id="face" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="${shade(color, 0.8)}"/><stop offset=".52" stop-color="${shade(color, 0.48)}"/><stop offset="1" stop-color="#0c0e1d"/></linearGradient>
    <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></linearGradient>
    <clipPath id="in"><path d="${SHIELD(12)}"/></clipPath>
    <clipPath id="ph"><rect x="330" y="40" width="500" height="640" rx="30"/></clipPath>
  </defs>
  <rect width="${W2}" height="${H2}" fill="url(#bg)"/>
  ${background ? `<image href="${background.href}" x="0" y="0" width="${W2}" height="${H2}" preserveAspectRatio="xMidYMid slice"/><rect width="${W2}" height="${H2}" fill="#000" fill-opacity="${background.dim}"/>` : ''}
  <g transform="translate(40 40)">
    <path d="${SHIELD(0)}" fill="url(#gold)"/>
    <path d="${SHIELD(12)}" fill="url(#face)"/>
    <g clip-path="url(#in)">
      <g transform="rotate(-9 440 300)" fill="#fff" fill-opacity=".055">${watermark}</g>
      <text x="52" y="230" font-size="230" fill="${GOLD}" stroke="rgba(0,0,0,.5)" stroke-width="4" paint-order="stroke">${letter}</text>
      ${member.number != null ? `<text x="58" y="330" font-size="96" fill="${GOLD}" stroke="rgba(0,0,0,.45)" stroke-width="3" paint-order="stroke">${esc(String(member.number))}</text>` : ''}
      ${crest ? `<image href="${crest}" x="40" y="470" width="270" height="270" preserveAspectRatio="xMidYMid meet"/>` : ''}
      ${avatar ? `<image href="${avatar}" x="330" y="40" width="500" height="640" preserveAspectRatio="xMidYMid slice" clip-path="url(#ph)"/>`
        : `<rect x="330" y="40" width="500" height="640" rx="30" fill="#0b1a14"/><text x="580" y="410" text-anchor="middle" font-size="200" fill="#fff">${esc(initials(member.name))}</text>`}
      <rect x="330" y="440" width="500" height="240" fill="url(#shade)" clip-path="url(#ph)"/>
      <rect x="331" y="41" width="498" height="638" rx="30" fill="none" stroke="${GOLD}" stroke-opacity=".55" stroke-width="4"/>
      <text x="440" y="${name.length > 14 ? 815 : 825}" text-anchor="middle" font-size="${name.length > 14 ? 84 : 108}" letter-spacing="2" fill="${GOLD}" stroke="rgba(0,0,0,.4)" stroke-width="3" paint-order="stroke">${esc(name)}</text>
      <line x1="110" y1="855" x2="770" y2="855" stroke="${GOLD}" stroke-opacity=".5" stroke-width="3"/>
      ${title ? `<text x="440" y="930" text-anchor="middle" font-size="${title.length > 22 ? 44 : 54}" letter-spacing="6" fill="${GOLD}" fill-opacity=".85">${esc(title)}</text>` : ''}
      ${stat(190, goals, 'BÀN')}${stat(450, assists, 'KIẾN TẠO')}${stat(700, played, 'TRẬN')}
    </g>
  </g>
  ${grid}
</svg>`;
}

/** data: URI of the member's photo (uploaded or https), or '' when none / unreadable. */
async function avatarHref(member, { loadAvatar, fetchImpl = globalThis.fetch } = {}) {
  const a = String(member.avatar || '');
  try {
    if (a.startsWith('/api/soccer-avatar')) {
      const photo = await loadAvatar(member.id);
      return photo ? `data:${photo.type};base64,${photo.data}` : '';
    }
    if (/^https:\/\//.test(a)) {
      const res = await fetchImpl(a, { signal: AbortSignal.timeout(5000) });
      const type = (res.headers.get('content-type') || '').split(';')[0];
      if (!res.ok || !/^image\/(png|jpeg|webp|gif)$/.test(type)) return '';
      const bytes = Buffer.from(await res.arrayBuffer());
      return bytes.length <= 2 * 1024 * 1024 ? `data:${type};base64,${bytes.toString('base64')}` : '';
    }
  } catch (err) {
    return '';
  }
  return '';
}

module.exports = { buildMemberSvg, avatarHref };
