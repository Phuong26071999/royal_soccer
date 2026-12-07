'use strict';

/**
 * "Tạo lịch hẹn sân Sports club vào ngày 9/12/2026 lúc 18 giờ đi": the admin asks the bot to create a match.
 * The pitch is found in the venue list (built-in pitches + the ones saved on the site), the date and time are read from
 * the text, and the match is added to the schedule. Pure functions: the webhook loads, saves and replies.
 *
 * Dates: 9/12/2026, 9-12-2026, 9/12 (this year, or next if already past), "ngày 9 tháng 12", hôm nay, ngày mai, ngày mốt,
 * thứ 7 / chủ nhật (the next one). Times: 18 giờ, 18h, 18h30, 18:30, 6 giờ tối / chiều / sáng.
 */

const { norm, PRESET_VENUES } = require('./zaloData');
const { buildMessage } = require('./zaloNotify');

const VN_OFFSET_MS = 7 * 3600 * 1000;
const PRESET_IDS = { 'Sân Bóng Hoàng Kim': 'hoang-kim', 'D7 Sports Park': 'd7-sports-park' };
const GENERIC = new Set(['san', 'bong', 'da', 'cau', 'long']);

/** Without accents and lower case, but keeps / - : so dates and times can be read. */
const plain = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();

/** "tạo lịch hẹn / lịch đá / lịch", as a request (not a question). */
function scheduleIntent(body) {
  const raw = String(body || '');
  if (raw.includes('?')) return false;
  return /\b(tao|them|len|dat)\s+(them\s+)?(lich)\b/.test(plain(raw));
}

const pad = (n) => String(n).padStart(2, '0');
const vnNow = (now) => new Date(now + VN_OFFSET_MS);
const stampOf = (y, mo, d, h, mi) => `${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}`;
const validDate = (y, mo, d) => { const t = new Date(Date.UTC(y, mo - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d; };

/** { y, mo, d } of the date in the text, or null. */
function dateIn(text, now) {
  const today = vnNow(now);
  const ty = today.getUTCFullYear(), tm = today.getUTCMonth() + 1, td = today.getUTCDate();
  const plus = (days) => { const t = new Date(Date.UTC(ty, tm - 1, td + days)); return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() }; };

  let m = /(\d{1,2})\s*[/-]\s*(\d{1,2})(?:\s*[/-]\s*(\d{2,4}))?/.exec(text)
    || /ngay\s+(\d{1,2})\s+thang\s+(\d{1,2})(?:\s+nam\s+(\d{2,4}))?/.exec(text);
  if (m) {
    const d = Number(m[1]), mo = Number(m[2]);
    let y = m[3] ? Number(m[3]) : ty;
    if (m[3] && m[3].length === 2) y += 2000;
    if (!validDate(y, mo, d)) return { invalid: `${d}/${mo}${m[3] ? `/${y}` : ''}` };
    // no year typed and that day has already passed this year: the next one
    if (!m[3] && stampOf(y, mo, d, 23, 59) < stampOf(ty, tm, td, 0, 0)) y += 1;
    return { y, mo, d };
  }
  if (/\bhom nay\b/.test(text)) return plus(0);
  if (/\bngay mai\b/.test(text)) return plus(1);
  if (/\bngay (mot|kia)\b/.test(text)) return plus(2);
  const wd = /\bchu nhat\b/.test(text) ? 0 : (/\bthu\s*([2-7])\b/.exec(text) || [])[1];
  if (wd !== undefined && wd !== null && wd !== '') {
    const target = Number(wd) === 0 ? 0 : Number(wd) - 1; // thứ 2 = Monday = 1 ... thứ 7 = Saturday = 6
    const diff = (target - today.getUTCDay() + 7) % 7;
    return plus(diff);
  }
  return null;
}

/** { h, mi } of the time in the text, or null. */
function timeIn(text) {
  const m = /(\d{1,2})\s*(?:gio|h|g|:)\s*(\d{2})?\s*(sang|trua|chieu|toi|dem)?/.exec(text);
  if (!m) return null;
  let h = Number(m[1]);
  const mi = m[2] ? Number(m[2]) : 0;
  const period = m[3];
  if (period && h < 12 && (period === 'chieu' || period === 'toi' || period === 'dem') && h >= 1) h += 12;
  if (h > 23 || mi > 59) return { invalid: `${m[1]}:${m[2] || '00'}` };
  return { h, mi };
}

/** Built-in pitches (with the ids the site uses) overridden / extended by the pitches saved on the site. */
function venuesOf(state) {
  const saved = state.venues || [];
  const presets = PRESET_VENUES.map((p) => ({ id: PRESET_IDS[p.name] || norm(p.name).replace(/ /g, '-'), ...p }));
  return [
    ...presets.map((p) => saved.find((v) => v.id === p.id) || p),
    ...saved.filter((v) => !presets.some((p) => p.id === v.id)),
  ];
}

/** The pitch named in the text: { venue } | { ambiguous } | { none }. */
function venueIn(state, input) {
  const venues = venuesOf(state);
  const words = new Set(norm(input).split(' '));
  const tokensOf = (v) => norm(v.name).split(' ').filter((w) => w && !GENERIC.has(w));
  const count = new Map();
  venues.forEach((v) => new Set(tokensOf(v)).forEach((w) => count.set(w, (count.get(w) || 0) + 1)));
  const scored = venues.map((v) => {
    const tokens = tokensOf(v);
    const present = tokens.filter((w) => words.has(w));
    const all = tokens.length > 0 && present.length === tokens.length;
    const unique = present.filter((w) => count.get(w) === 1).length; // a word only this pitch has ("club", "park", "d7")
    return { v, all, score: all ? 100 + tokens.length : unique };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  if (!scored.length) return { none: true };
  const best = scored.filter((x) => x.score === scored[0].score);
  return best.length === 1 ? { venue: best[0].v } : { ambiguous: best.map((x) => x.v) };
}

const dayName = (y, mo, d) => ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];

/**
 * Creates the match. Returns { reply, state } (state = the new data to save, or null when nothing was created).
 * `randomId` is injectable for tests.
 */
function createMatch(state, body, { now = Date.now(), websiteUrl = '', randomId = () => Math.random().toString(36).slice(2, 10) } = {}) {
  const text = plain(body);
  const found = venueIn(state, text);
  const names = venuesOf(state).map((v) => v.name).join(', ');
  if (found.none) return { reply: `Mình chưa tìm thấy sân nào khớp trong danh sách. Các sân hiện có: ${names}.\nBạn ghi đúng tên sân giúp mình nha, ví dụ “Tạo lịch hẹn sân Sports club ngày 9/12/2026 lúc 18 giờ”.`, state: null };
  if (found.ambiguous) return { reply: `Có nhiều sân khớp: ${found.ambiguous.map((v) => v.name).join(', ')}. Bạn ghi rõ tên sân hơn giúp mình nha.`, state: null };

  const date = dateIn(text, now);
  if (date && date.invalid) return { reply: `Ngày “${date.invalid}” không hợp lệ. Bạn ghi lại ngày theo dạng 9/12/2026 giúp mình nha.`, state: null };
  const time = timeIn(text);
  if (time && time.invalid) return { reply: `Giờ “${time.invalid}” không hợp lệ. Bạn ghi lại giờ theo dạng 18 giờ hoặc 18h30 giúp mình nha.`, state: null };
  if (!date || !time) {
    const missing = [!date && 'ngày (ví dụ 9/12/2026)', !time && 'giờ (ví dụ 18 giờ)'].filter(Boolean).join(' và ');
    return { reply: `Mình đã thấy sân ${found.venue.name}, bạn ghi thêm ${missing} để mình tạo lịch hẹn nha.`, state: null };
  }

  const when = stampOf(date.y, date.mo, date.d, time.h, time.mi);
  const nowStamp = vnNow(now).toISOString().slice(0, 16);
  if (when < nowStamp) return { reply: `Ngày giờ ${pad(date.d)}/${pad(date.mo)}/${date.y} lúc ${pad(time.h)}:${pad(time.mi)} đã qua rồi, bạn kiểm tra lại giúp mình nha.`, state: null };

  const v = found.venue;
  const dup = state.matches.find((m) => m.date === when && (m.venueId === v.id || m.location === v.name));
  if (dup) return { reply: `Đã có lịch hẹn này rồi: ${dayName(date.y, date.mo, date.d)}, ${pad(date.d)}/${pad(date.mo)}/${date.y} lúc ${pad(time.h)}:${pad(time.mi)} tại ${v.name}.`, state: null };

  const match = {
    id: randomId(),
    date: when,
    location: v.name,
    ...(v.address ? { address: v.address } : {}),
    ...(v.mapUrl ? { mapUrl: v.mapUrl } : {}),
    venueId: v.id,
    note: '',
    score: '',
    teams: [],
  };
  const reply = [
    buildMessage('created', match).replace('LỊCH ĐÁ MỚI', 'ĐÃ TẠO LỊCH HẸN'),
    `🗓️ ${dayName(date.y, date.mo, date.d)}`,
    websiteUrl ? `📒 Xem lịch: ${websiteUrl}` : null,
  ].filter(Boolean).join('\n');
  return { reply, state: { ...state, matches: [...state.matches, match] } };
}

module.exports = { scheduleIntent, createMatch, dateIn, timeIn, venueIn, venuesOf };
