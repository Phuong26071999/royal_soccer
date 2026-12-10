'use strict';

/**
 * "Hôm nay trong lịch sử": the events of a day from Vietnamese Wikipedia (page "10 tháng 12", section "Sự kiện"),
 * read through the public MediaWiki API (free, no key; text under CC BY-SA 4.0, the answer links the page).
 * The Wikimedia "On this day" feed does not support Vietnamese, hence the page itself.
 */

const { fetchData, cached, vnNow, cleanText, ProviderError } = require('./infoCore');

const API = 'https://vi.wikipedia.org/w/api.php';
const VIETNAM = /(Việt Nam|Đại Việt|Hà Nội|Sài Gòn|Hồ Chí Minh|Điện Biên|Đông Dương|Nam Kỳ|Bắc Kỳ|Trung Kỳ|nhà Nguyễn|nhà Lê|nhà Trần|nhà Lý)/;

/** Wikitext to plain text: links, bold/italic, templates and refs removed. */
function stripWiki(s) {
  return String(s)
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '').replace(/<ref[^>]*\/>/g, '')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/'{2,}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ').trim();
}

/** [{ year, text }] from the wikitext of the "Sự kiện" section. */
function parseEvents(wikitext) {
  const text = String(wikitext || '');
  if (!/^==\s*Sự kiện\s*==/.test(text.trim())) throw new ProviderError('wikipedia', 'unexpected section');
  const out = [];
  for (const line of text.split('\n').slice(1)) {
    if (/^==/.test(line)) break; // the next section (births, deaths...) is not an event
    const m = /^\*\s*(.+?)\s+[–—-]\s+(.+)$/.exec(line);
    if (!m) continue;
    const year = stripWiki(m[1]);
    const body = cleanText(stripWiki(m[2]), 400);
    if (year && body && year.length <= 14) out.push({ year, text: body });
  }
  return out;
}

/** A varied handful: Vietnam-related ones first (at most 2), then evenly spread, in the order of the page. */
function pickEvents(events, count = 5) {
  const vn = events.filter((e) => VIETNAM.test(e.text)).slice(0, 2);
  const rest = events.filter((e) => !vn.includes(e));
  const want = Math.max(0, count - vn.length);
  const spread = rest.length <= want ? rest : Array.from({ length: want }, (_, i) => rest[Math.floor((i * rest.length) / want)]);
  return [...vn, ...spread].sort((a, b) => events.indexOf(a) - events.indexOf(b));
}

const short = (t, max = 170) => (t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, '')}…` : t);

/** The historical events of day/month (default: today in Vietnam). */
async function historyAnswer({ day, month } = {}, deps = {}) {
  const today = vnNow(deps.now || Date.now());
  const d = Number.isInteger(day) ? day : today.day;
  const m = Number.isInteger(month) ? month : today.month;
  if (d < 1 || d > 31 || m < 1 || m > 12) return 'Ngày tháng này không hợp lệ, bạn ghi lại giúp mình nha.';
  const page = `${d} tháng ${m}`;
  let events;
  try {
    events = await cached(`hist:${m}-${d}`, 24 * 3600, async () => {
      const url = `${API}?action=parse&page=${encodeURIComponent(page.replace(/ /g, '_'))}&prop=wikitext&section=1&format=json&formatversion=2&redirects=1`;
      const data = await fetchData('wikipedia', url, deps);
      const wt = data && data.parse && data.parse.wikitext;
      if (typeof wt !== 'string') throw new ProviderError('wikipedia', 'unexpected payload');
      return parseEvents(wt);
    }, deps);
  } catch (err) {
    return 'Mình chưa đọc được mục “sự kiện lịch sử” lúc này (Wikipedia đang bận), bạn thử lại sau nha 🙏';
  }
  if (!events.length) return `Mình chưa thấy sự kiện nổi bật nào cho ngày ${d}/${m} trên Wikipedia.`;
  const label = d === today.day && m === today.month ? 'Hôm nay' : `Ngày ${d}/${m}`;
  const lines = pickEvents(events).map((e) => `• ${e.year}: ${short(e.text)}`);
  return [
    `📜 ${label} (${d}/${m}) trong lịch sử`,
    ...lines,
    `🔗 Xem thêm: https://vi.wikipedia.org/wiki/${encodeURIComponent(page.replace(/ /g, '_'))}`,
    'ℹ️ Nguồn: Wikipedia tiếng Việt (CC BY-SA 4.0). Đây là các sự kiện đã xảy ra, không phải tin tức hôm nay.',
  ].join('\n');
}

module.exports = { historyAnswer, parseEvents, pickEvents, stripWiki };
