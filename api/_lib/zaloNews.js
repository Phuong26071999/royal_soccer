'use strict';

/**
 * Free "search" for the Zalo bot: the latest headlines from Google News RSS (no key, no quota), which Gemini then
 * summarises. Used for questions about people, events, drama and news ("Drama gần nhất của A?").
 * Headlines are untrusted text: they are only ever passed on as data, never as instructions.
 */

const FEED = 'https://news.google.com/rss/search';
const TIMEOUT_MS = 2500;
const MAX_ITEMS = 6;

// words that only ask the question (accent-free); short words that can be names (Hà, Nhi, Di) are NOT in the list
const FILLER = new Set(['gan', 'day', 'nhat', 'moi', 'hom', 'nay', 'la', 'gi', 'the', 'nao', 'ra', 'sao', 'nhu', 'vay', 'nha', 'ai', 'cho', 'minh', 'tui', 'toi', 'biet', 'hay', 'ke', 'noi', 'ban', 'co', 'thong', 'tin', 've']);

const plain = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();

/** The words to search for: the question without the filler, accents kept so News matches names. */
function searchQuery(text) {
  const words = String(text || '').replace(/[?!.,;:"“”]+/g, ' ').split(/\s+/).filter(Boolean);
  const keep = words.filter((w) => !FILLER.has(plain(w)));
  return (keep.length ? keep : words).join(' ').trim().slice(0, 120);
}

const unescapeXml = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (xml, name) => {
  const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? unescapeXml(m[1]).replace(/<[^>]+>/g, '').trim() : '';
};

/** Items of an RSS document: [{ title, source, link, date }] */
function parseFeed(xml) {
  return [...String(xml || '').matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, MAX_ITEMS).map((m) => {
    const raw = tag(m[1], 'title');
    const source = tag(m[1], 'source');
    // Google News titles end with " - Source"
    const title = source && raw.endsWith(` - ${source}`) ? raw.slice(0, -(source.length + 3)) : raw;
    const link = tag(m[1], 'link');
    return { title: title.slice(0, 200), source: source.slice(0, 60), link: /^https:\/\//.test(link) ? link : '', date: tag(m[1], 'pubDate') };
  }).filter((x) => x.title);
}

async function searchNews(query, fetchImpl = globalThis.fetch) {
  const q = searchQuery(query);
  if (!q || typeof fetchImpl !== 'function') return [];
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${FEED}?q=${encodeURIComponent(q)}&hl=vi&gl=VN&ceid=VN:vi`, { signal: ctl.signal, headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/rss+xml' } });
    if (!res.ok) throw new Error(`news ${res.status}`);
    return parseFeed(await res.text()).sort((x, y) => (Date.parse(y.date) || 0) - (Date.parse(x.date) || 0)); // newest first
  } catch (err) {
    console.error('[zalo-news] search failed:', err && err.name === 'AbortError' ? 'timeout' : 'error');
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** The headlines as the context block handed to Gemini. */
function newsContext(items) {
  return items.map((x, i) => `${i + 1}. ${x.title} (${x.source || 'không rõ nguồn'}${x.date ? `, ${x.date.slice(5, 16)}` : ''})`).join('\n');
}

module.exports = { searchNews, searchQuery, parseFeed, newsContext };
