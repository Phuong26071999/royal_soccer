'use strict';

/**
 * "@Bot giá vàng hôm nay": today's gold price from a free public source (vang.today, no key needed).
 * goldIntent() decides if the message asks for it, fetchGold() downloads, goldReply() builds the answer.
 * A short in-memory cache keeps repeated questions from hitting the source.
 */

const SOURCE = 'https://www.vang.today/api/prices';
const CACHE_MS = 60 * 1000;
const TIMEOUT_MS = 8000;

// key in the source -> label shown in the reply (VND per lượng)
const SHOWN = [
  ['SJL1L10', 'SJC'],
  ['DOHCML', 'DOJI'],
  ['PQHNVM', 'PNJ'],
  ['BT9999NTT', 'Bảo Tín 9999'],
];

const plain = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();

/** "giá vàng hôm nay", "vàng SJC bao nhiêu", "giá vàng". Not a request to create/pay anything. */
function goldIntent(body) {
  const t = plain(body);
  return /\b(gia\s+vang|vang\s+(hom\s+nay|sjc|doji|pnj|9999|the\s+gioi)|gia\s+(sjc|doji|pnj))\b/.test(t);
}

let cache = null;

async function fetchGold(fetchImpl = globalThis.fetch, now = Date.now()) {
  if (cache && now - cache.at < CACHE_MS) return cache.data;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(SOURCE, { signal: ctl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`gold source ${res.status}`);
    const data = await res.json();
    if (!data || !data.success || !data.prices) throw new Error('gold source: bad payload');
    cache = { at: now, data };
    return data;
  } finally {
    clearTimeout(timer);
  }
}

const vnd = (n) => `${(Number(n) / 1e6).toFixed(2).replace('.', ',')} tr`;
const usd = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const arrow = (c) => (c > 0 ? ` ▲${vnd(c)}` : c < 0 ? ` ▼${vnd(-c)}` : '');

/** The answer text for a payload from the source. */
function goldReply(data) {
  const p = data.prices || {};
  const lines = SHOWN.filter(([k]) => p[k] && p[k].sell).map(([k, label]) => {
    const x = p[k];
    return `• ${label}: mua ${vnd(x.buy)} – bán ${vnd(x.sell)}${arrow(x.change_sell)}`;
  });
  if (p.XAUUSD && p.XAUUSD.sell) lines.push(`🌍 Vàng thế giới: ${usd(p.XAUUSD.sell)} USD/oz`);
  if (!lines.length) return 'Mình chưa đọc được giá vàng lúc này, bạn thử lại sau nha.';
  const when = data.date && data.time ? ` (${String(data.date).split('-').reverse().join('/')} ${data.time})` : '';
  return [`🥇 GIÁ VÀNG HÔM NAY${when}`, ...lines, 'Đơn vị: triệu đồng/lượng, ▲▼ là thay đổi giá bán.', 'Nguồn: vang.today'].join('\n');
}

/** Full flow used by the webhook: never throws, always returns text. */
async function goldAnswer(deps = {}) {
  try {
    return goldReply(await fetchGold(deps.fetchImpl, deps.now));
  } catch (err) {
    console.error('[zalo-gold] could not read the price');
    return 'Mình chưa lấy được giá vàng lúc này, bạn thử lại sau chút nha.';
  }
}

module.exports = { goldIntent, fetchGold, goldReply, goldAnswer };
