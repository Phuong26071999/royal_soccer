'use strict';

/**
 * "@Bot img con mèo": searches Unsplash (free API) and answers with one random photo from the results.
 * Env: UNSPLASH_ACCESS_KEY (the "Access Key" of an Unsplash app, https://unsplash.com/developers).
 * The caption is only the keyword (no author or link, by request). The photo's
 * download_location is pinged when a photo is used. The demo plan allows 50 requests an hour, so the webhook also
 * rate limits this command.
 */

const API = 'https://api.unsplash.com';
const TIMEOUT_MS = 3000;
const PER_PAGE = 30;
const UTM = 'utm_source=giac_mo_san_co&utm_medium=referral';

/** The keyword after "img": "img con mèo" -> "con mèo", bare "img" -> '' (asks for a keyword), else null. */
function imageKeyword(body) {
  const m = /^\s*(?:img|image)\b[\s:,-]*(.*)$/i.exec(String(body || '').trim());
  if (!m) return null;
  return m[1].replace(/[\r\n]+/g, ' ').trim().slice(0, 60);
}

async function call(url, key, fetchImpl) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { signal: ctl.signal, headers: { Authorization: `Client-ID ${key}`, 'Accept-Version': 'v1' } });
    if (!res.ok) throw new Error(`unsplash ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** One random photo for the keyword: { url, caption } | { none: true } | { error: true }. */
async function findImage(keyword, { key, fetchImpl = globalThis.fetch, random = Math.random } = {}) {
  try {
    const data = await call(`${API}/search/photos?query=${encodeURIComponent(keyword)}&per_page=${PER_PAGE}&content_filter=high`, key, fetchImpl);
    const list = (data && Array.isArray(data.results) ? data.results : []).filter((p) => p && p.urls && /^https:\/\//.test(p.urls.regular || ''));
    if (!list.length) return { none: true };
    const photo = list[Math.floor(random() * list.length)];
    // asked by the API guidelines: count the download when the photo is used (best effort, never blocks the answer)
    const track = photo.links && photo.links.download_location;
    if (track && /^https:\/\/api\.unsplash\.com\//.test(track)) call(track, key, fetchImpl).catch(() => {});
    return { url: photo.urls.regular, caption: `📷 ${keyword}` };
  } catch (err) {
    console.error('[zalo-image] search failed:', err && err.name === 'AbortError' ? 'timeout' : 'error');
    return { error: true };
  }
}

/** The webhook action for an image request: { text, photo? }. */
async function imageAnswer(keyword, deps = {}) {
  const key = (deps.key !== undefined ? deps.key : process.env.UNSPLASH_ACCESS_KEY || '').trim();
  if (!keyword) return { text: 'Bạn gõ kèm từ khóa nha, ví dụ: img con mèo 🖼️' };
  if (!key) return { text: 'Mình chưa được cấu hình tìm ảnh (thiếu UNSPLASH_ACCESS_KEY).' };
  const found = await findImage(keyword, { key, fetchImpl: deps.fetchImpl, random: deps.random });
  if (found.none) return { text: `Mình không tìm thấy ảnh nào cho “${keyword}”. Bạn thử từ khóa khác (tiếng Anh thường ra nhiều ảnh hơn) nha.` };
  if (found.error) return { text: 'Mình tìm ảnh chưa được lúc này, bạn thử lại sau chút nha.' };
  return { text: found.caption, photo: found.url };
}

module.exports = { imageKeyword, findImage, imageAnswer };
