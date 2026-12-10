'use strict';

/**
 * The picture of one member ("thẻ cầu thủ") the Zalo bot sends for "thông tin <tên>": photo, name, number, tier and the career numbers,
 * in the same look as the lineup sheet. buildMemberSvg() is pure; avatarHref() reads the stored photo.
 */

const { LOGO, esc } = require('./lineupImage');

const W = 1080;
const H = 1420;
const TIER = { 5: ['S', 'XUẤT SẮC', '#ffd84a'], 4: ['A', 'KHÁ', '#7be0a3'], 3: ['B', 'TRUNG BÌNH', '#e8ede9'], 2: ['C', 'ĐANG LÊN', '#d9a066'], 1: ['D', 'MỚI CHƠI', '#9aa6a0'] };

const initials = (name) => String(name || '?').trim().split(/\s+/).slice(-2).map((w) => w[0]).join('').toUpperCase();

/** avatar / crest = data: URIs or ''. */
function buildMemberSvg({ member, goals = 0, assists = 0, mvps = 0, played = 0, avatar = '', crest = '', background = null }) {
  const [letter, label, color] = TIER[member.tier] || TIER[3];
  const name = String(member.name || '').toUpperCase();
  const top = (member.titles || []).reduce((a, t) => (t.votes.length > (a ? a.votes.length : 0) ? t : a), null);
  const title = top ? top.text.replace(/(^|\s)\S/g, (c) => c.toUpperCase()).toUpperCase() : '';
  const stat = (x, value, caption) => `<g transform="translate(${x} 950)">
    <rect width="216" height="210" rx="22" fill="rgba(6,18,12,.72)" stroke="rgba(255,255,255,.14)" stroke-width="2"/>
    <text x="108" y="124" text-anchor="middle" font-size="108" fill="#c6f432">${value}</text>
    <text x="108" y="176" text-anchor="middle" font-size="30" fill="rgba(255,255,255,.75)" letter-spacing="4">${caption}</text></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Barlow Condensed, Arial, sans-serif" font-weight="700">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#123524"/><stop offset="1" stop-color="#07130d"/></linearGradient>
    <radialGradient id="glow"><stop offset="0" stop-color="#5cc8ff" stop-opacity=".5"/><stop offset="1" stop-color="#5cc8ff" stop-opacity="0"/></radialGradient>
    <radialGradient id="halo"><stop offset="0" stop-color="#c6f432" stop-opacity=".45"/><stop offset="1" stop-color="#c6f432" stop-opacity="0"/></radialGradient>
    <linearGradient id="tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#8fb4cf"/></linearGradient>
    <clipPath id="av"><circle cx="540" cy="400" r="176"/></clipPath>
    <clipPath id="lg"><rect x="36" y="36" width="104" height="104" rx="24"/></clipPath>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  ${background ? `<image href="${background.href}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/><rect width="${W}" height="${H}" fill="#000" fill-opacity="${background.dim}"/>` : ''}
  ${LOGO ? `<circle cx="88" cy="88" r="190" fill="url(#glow)"/><image href="${LOGO}" x="36" y="36" width="104" height="104" clip-path="url(#lg)"/>` : ''}
  <text x="${W / 2}" y="120" text-anchor="middle" font-size="40" fill="rgba(255,255,255,.85)" letter-spacing="16">THẺ CẦU THỦ</text>
  <polygon points="${W / 2 - 110},142 ${W / 2 + 130},142 ${W / 2 + 110},150 ${W / 2 - 130},150" fill="#c6f432"/>
  ${member.number != null ? `<text x="${W / 2}" y="780" text-anchor="middle" font-size="640" fill="#fff" fill-opacity=".07">${esc(String(member.number))}</text>` : ''}
  <circle cx="540" cy="400" r="260" fill="url(#halo)"/>
  <circle cx="540" cy="400" r="188" fill="#0b1a14" stroke="#c6f432" stroke-width="8"/>
  ${avatar ? `<image href="${avatar}" x="364" y="224" width="352" height="352" preserveAspectRatio="xMidYMid slice" clip-path="url(#av)"/>`
    : `<text x="540" y="445" text-anchor="middle" font-size="140" fill="#fff">${esc(initials(member.name))}</text>`}
  ${member.number != null ? `<g transform="translate(700 560)"><circle r="58" fill="#c6f432"/><text y="22" text-anchor="middle" font-size="64" fill="#0b1a14">${esc(String(member.number))}</text></g>` : ''}
  ${crest ? `<image href="${crest}" x="${W - 190}" y="40" width="130" height="130" preserveAspectRatio="xMidYMid meet"/>` : ''}
  <text transform="translate(${W / 2 + 28} 780) skewX(-10)" text-anchor="middle" font-size="${name.length > 14 ? 96 : 120}" letter-spacing="4" fill="url(#tg)" stroke="rgba(0,0,0,.45)" stroke-width="3" paint-order="stroke">${esc(name)}</text>
  ${title ? `<text x="${W / 2}" y="666" text-anchor="middle" font-size="${title.length > 22 ? 36 : 44}" letter-spacing="4" fill="#f5c542" stroke="rgba(0,0,0,.5)" stroke-width="2" paint-order="stroke">${esc(title)}</text>` : ''}
  <g transform="translate(${W / 2} 868)"><rect x="-170" y="-48" width="340" height="68" rx="34" fill="rgba(6,18,12,.72)" stroke="${color}" stroke-width="3"/>
    <text x="-110" y="2" text-anchor="middle" font-size="54" fill="${color}">${letter}</text>
    <text x="20" y="0" text-anchor="middle" font-size="32" fill="#fff" letter-spacing="4">${label}</text></g>
  ${stat(48, goals, 'BÀN THẮNG')}${stat(300, assists, 'KIẾN TẠO')}${stat(552, mvps, 'MVP')}${stat(804, played, 'TRẬN')}
  <line x1="48" y1="1230" x2="${W - 48}" y2="1230" stroke="rgba(198,244,50,.5)" stroke-width="2"/>
  <text x="${W / 2}" y="1308" text-anchor="middle" font-size="40" fill="#c6f432" letter-spacing="6">GIẤC MƠ SÂN CỎ</text>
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
