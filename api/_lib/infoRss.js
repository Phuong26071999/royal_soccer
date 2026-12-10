'use strict';

/**
 * Latest news from Vietnamese RSS feeds (VnExpress to start with; add a source by adding an entry to SOURCES).
 * Feed text is untrusted: titles are cleaned, only https links on the source's own domain are kept, and every answer
 * shows the source, the original article link and the publication time.
 */

const { fetchData, cached, vnNow, cleanText } = require('./infoCore');

const SOURCES = {
  vnexpress: {
    name: 'VnExpress',
    host: 'vnexpress.net',
    feed: (slug) => `https://vnexpress.net/rss/${slug}.rss`,
  },
};

// category (accent-free words) -> [feed slug, label]
const CATEGORIES = [
  [/\b(cong nghe|so hoa|ai|dien thoai|may tinh)\b/, 'so-hoa', '💻 Công nghệ'],
  [/\b(the thao|bong da|world cup|v league|champions league)\b/, 'the-thao', '⚽ Thể thao'],
  [/\b(kinh doanh|kinh te|tai chinh|chung khoan|doanh nghiep)\b/, 'kinh-doanh', '💼 Kinh doanh'],
  [/\b(giai tri|showbiz|sao viet|phim|ca nhac)\b/, 'giai-tri', '🎬 Giải trí'],
  [/\b(the gioi|quoc te)\b/, 'the-gioi', '🌍 Thế giới'],
  [/\b(phap luat|an ninh|toa an)\b/, 'phap-luat', '⚖️ Pháp luật'],
  [/\b(suc khoe|y te)\b/, 'suc-khoe', '🩺 Sức khỏe'],
  [/\b(giao duc|thi cu|tuyen sinh)\b/, 'giao-duc', '🎓 Giáo dục'],
];

/** { slug, label } for the category named in accent-free text; the general feed otherwise. */
function categoryOf(plain) {
  const hit = CATEGORIES.find(([re]) => re.test(plain));
  return hit ? { slug: hit[1], label: hit[2] } : { slug: 'tin-moi-nhat', label: '📰 Tin mới nhất' };
}

const tag = (xml, name) => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1') : '';
};
const unescapeXml = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');

/** Items of an RSS document: [{ title, link, at }] (at = ms of the publication time, or 0). */
function parseItems(xml, host, max = 5) {
  return [...String(xml || '').matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => {
    const link = unescapeXml(tag(m[1], 'link')).trim();
    const okLink = new RegExp(`^https://([a-z0-9-]+\\.)*${host.replace(/\./g, '\\.')}/`).test(link);
    return { title: cleanText(unescapeXml(tag(m[1], 'title')), 160), link: okLink ? link.split('#')[0].slice(0, 300) : '', at: Date.parse(tag(m[1], 'pubDate')) || 0 };
  }).filter((x) => x.title && x.link).slice(0, max);
}

async function newsAnswer({ category = '', count = 5 } = {}, deps = {}) {
  const src = SOURCES.vnexpress;
  const cat = categoryOf(category);
  let items;
  let fetchedAt;
  try {
    const got = await cached(`rss:${src.host}:${cat.slug}`, 5 * 60, async () => ({
      items: parseItems(await fetchData('vnexpress', src.feed(cat.slug), { ...deps, as: 'text' }), src.host, 8),
      fetchedAt: Date.now(),
    }), deps);
    items = got.items.slice(0, count); fetchedAt = got.fetchedAt;
  } catch (err) {
    return `Mình chưa đọc được tin từ ${src.name} lúc này, bạn thử lại sau ít phút nha 🙏`;
  }
  if (!items.length) return `Hiện mình chưa thấy tin nào trong mục này của ${src.name}.`;
  const lines = items.map((x, i) => `${i + 1}. ${x.title}\n   🕒 ${x.at ? vnNow(x.at).label : 'chưa rõ giờ'} · ${src.name}\n   🔗 ${x.link}`);
  return [`${cat.label} · ${src.name}`, ...lines, `📡 Lấy lúc ${vnNow(fetchedAt).label} (giờ VN)`].join('\n');
}

module.exports = { newsAnswer, parseItems, categoryOf, SOURCES };
