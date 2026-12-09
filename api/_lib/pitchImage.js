'use strict';

/** The coin-toss picture ("áo pitch"): 7 coins, the score and the team that wears the bibs. Pure SVG. */

const { LOGO } = require('./lineupImage');

const W = 1080;
const H = 1080;

/** flips: string of 7 chars, '1' = heads (Đội 1), '0' = tails (Đội 2). */
function buildPitchSvg({ flips, background = null }) {
  const heads = [...flips].filter((c) => c === '1').length;
  const tails = flips.length - heads;
  const win = heads > tails ? 1 : 2;
  const coin = (c, i) => {
    const h = c === '1';
    const x = 100 + i * 147;
    return `<g transform="translate(${x} 470)">
    <circle r="62" fill="${h ? '#ffd84a' : '#d5dde3'}" stroke="${h ? '#b88a00' : '#8493a0'}" stroke-width="6"/>
    <circle r="48" fill="none" stroke="${h ? '#b88a00' : '#8493a0'}" stroke-width="3" opacity=".6"/>
    <text y="18" text-anchor="middle" font-size="54" fill="#1a2a20">${h ? 'N' : 'S'}</text>
    <text y="110" text-anchor="middle" font-size="30" fill="rgba(255,255,255,.7)">${i + 1}</text></g>`;
  };
  const score = (n, label, count, on) => `<g transform="translate(${n === 1 ? 40 : 560} 620)">
    <rect width="480" height="190" rx="26" fill="rgba(6,18,12,.74)" stroke="${on ? '#c6f432' : 'rgba(255,255,255,.14)'}" stroke-width="${on ? 4 : 2}"/>
    <text x="30" y="62" font-size="44" fill="#fff" letter-spacing="3">ĐỘI ${n}</text>
    <text x="30" y="104" font-size="28" fill="rgba(255,255,255,.65)" letter-spacing="3">${label}</text>
    <text x="450" y="150" text-anchor="end" font-size="130" fill="${on ? '#c6f432' : '#fff'}">${count}</text></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Barlow Condensed, Arial, sans-serif" font-weight="700">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#123524"/><stop offset="1" stop-color="#07130d"/></linearGradient>
    <clipPath id="lg"><rect x="36" y="36" width="104" height="104" rx="24"/></clipPath>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  ${background ? `<image href="${background.href}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/><rect width="${W}" height="${H}" fill="#000" fill-opacity="${background.dim}"/>` : ''}
  ${LOGO ? `<image href="${LOGO}" x="36" y="36" width="104" height="104" clip-path="url(#lg)"/>` : ''}
  <text x="${W / 2}" y="170" text-anchor="middle" font-size="120" fill="#c6f432" letter-spacing="10">TUNG ĐỒNG XU</text>
  <text x="${W / 2}" y="240" text-anchor="middle" font-size="34" fill="rgba(255,255,255,.8)" letter-spacing="6">AI MẶC ÁO PITCH · 7 LẦN TUNG</text>
  <text x="${W / 2}" y="330" text-anchor="middle" font-size="30" fill="rgba(255,255,255,.7)" letter-spacing="4">N = NGỬA (ĐỘI 1)   ·   S = SẤP (ĐỘI 2)</text>
  ${[...flips].map(coin).join('\n  ')}
  ${score(1, 'NGỬA', heads, win === 1)}
  ${score(2, 'SẤP', tails, win === 2)}
  <text x="${W / 2}" y="950" text-anchor="middle" font-size="96" fill="#ffd84a" letter-spacing="4">ĐỘI ${win} MẶC ÁO PITCH</text>
  <text x="${W / 2}" y="1030" text-anchor="middle" font-size="40" fill="#c6f432" letter-spacing="6">GIẤC MƠ SÂN CỎ</text>
</svg>`;
}

module.exports = { buildPitchSvg };
