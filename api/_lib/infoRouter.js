'use strict';

/**
 * Intent router for everyday questions the bot can answer WITHOUT Gemini: weather, air quality, lunar calendar,
 * holidays and Tết countdown, date/time, news headlines, currency conversion and "this day in history".
 *
 *   classify(text, now) -> { intent, ...params } | null     (pure, no I/O: easy to test)
 *   routeInfo(text, deps) -> Promise<string | null>          (null = not an info question: let the next handler run)
 *
 * Input is matched on accent-free, lower-case text, so "Thời tiết Đà Lạt", "thoi tiet da lat" and "tt da lat" style
 * typing work alike. Anything the router does not recognise returns null and the caller carries on (data answers,
 * friendly rules, Gemini).
 */

const { vnNow } = require('./infoCore');
const lunar = require('./infoLunar');
const holidays = require('./infoHoliday');
const calendar = require('./infoCalendar');
const { weatherAnswer, matchWeatherAnswer, airAnswer } = require('./infoWeather');
const { split } = require('./zaloData');
const { currencyAnswer, currencyCode, ALIASES } = require('./infoCurrency');
const { newsAnswer, categoryOf } = require('./infoRss');
const { historyAnswer } = require('./infoHistory');

const ROUTE_TIMEOUT_MS = 7000;

/** Accent-free lower case; keeps digits and the separators / . , : so dates and amounts survive. */
const plain = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase()
  .replace(/[^a-z0-9/.,:\s]+/g, ' ').replace(/\s+/g, ' ').trim();
/** Same, but only letters and digits (for word lists). */
const words = (t) => t.replace(/[/.,:]+/g, ' ').replace(/\s+/g, ' ').trim();

// questions about the football group itself belong to the data answers, never to "what time is it" style intents
const GROUP_TALK = /\b(tran|san|tap|keo|hen|quy|thanh vien|xep hang|chia doi|doi hinh|so ao)\b|\b(co|di|vao|ra) da\b|\bda (khong|may gio|luc|san)\b|\bmay gio da\b/;

const DAY_WORDS = /\b(hom nay|ngay mai|ngay kia|ngay mot|mai|tuan nay|tuan toi|tuan sau|cuoi tuan|toi nay|chieu nay|sang nay|trua nay|dem nay|hom qua)\b/g;

// ---- weather / air ----

const WEATHER = /^tt\b|\b(thoi tiet|du bao|nhiet do|nang nong|dang mua)\b|\btroi\b.{0,25}\b(mua|nang|nong|lanh|ret|oi|mat|bao|am|dep)\b|\b(co )?mua (khong|ko|k|chua)\b|\b(hom nay|ngay mai|mai|toi nay|ngay kia|cuoi tuan)\b.{0,30}\b(nang|nong|lanh|ret|oi) (khong|ko|k|chua)\b|\bco (nang|mua)\b/;
const RAIN_Q = /\b(mua (khong|ko|k|chua|to|nhieu)|co mua|troi (co )?mua|dang mua)\b/;
const MATCH_WEATHER_REF = /\b(tran (toi|sap toi|tiep theo|ke tiep|dau|nay|da|bong)|lich da|tai san|o san|san bong|san da|luc da|gio da)\b/;
const MATCH_TEMP_Q = /\b(nang|nong|lanh|ret|oi|mat|bao) (khong|ko|k|chua)\b/;
const AIR = /\b(chat luong khong khi|khong khi|aqi|bui min|pm ?2[. ]?5|pm ?10|o nhiem|do bui)\b/;

const PLACE_STOP = new Set(('tt thoi tiet du bao nhiet do troi co mua khong ko k chua hom nay ngay mai kia mot tuan toi cuoi chieu sang trua dem the nao ra sao nhu la bao nhieu may o tai ben trong hien gio bay luc dang se va khi chat luong aqi bui min pm nhiem cho xem coi cua minh ban oi nhe vay thu sau nua hay chinh xac cu duoc')
  .split(' '));

/** The place named in a weather/air question ('' = the default city). */
function placeOf(text) {
  const cleaned = words(text)
    .replace(/\bthu (2|3|4|5|6|7|hai|ba|tu|bay)\b/g, ' ')
    .replace(/\bchu nhat\b/g, ' ')
    .replace(/\btroi (co )?(mua|nang|nong|lanh|ret|am|mat|oi|bao|u am|dep)\b/g, ' ')
    .replace(/\b(co )?(mua|nang|nong|lanh|ret|oi) (khong|ko|k|chua)\b/g, ' ')
    .replace(/\b(co )?mua (to|nhieu)\b/g, ' ')
    .replace(/\s+(nhe|nha|nhi|ha|a|di|nao)$/, ' ')
    .replace(/\b(co (nang|mua)|nang nong|dang mua)\b/g, ' ')
    .replace(/\b(di |co )?da (duoc|khong|bong|luc|san)\b/g, ' ')
    .replace(/\b\d+ ngay (toi|nua|sau)\b/g, ' ')
    .replace(/\b(thoi tiet|nhiet do|chat luong khong khi|khong khi|du bao)\b/g, ' ')
    .replace(DAY_WORDS, ' ');
  const after = /\b(o|tai|ben|trong|quanh)\s+(.+)$/.exec(cleaned);
  const tokens = (after ? after[2] : cleaned).split(' ').filter((w) => w && !PLACE_STOP.has(w) && !/^\d+$/.test(w));
  return tokens.slice(0, 4).join(' ');
}

/** 'week' | 0..6 (days ahead) for the day asked about. */
function whenOf(text, now) {
  if (/\b(tuan nay|tuan toi|tuan sau|cuoi tuan|[3-7] ngay (toi|nua)|5 ngay|7 ngay|may ngay (toi|nua))\b/.test(text)) return 'week';
  if (/\b(ngay kia|ngay mot)\b/.test(text)) return 2;
  if (/\b(ngay mai|mai)\b/.test(text)) return 1;
  const wd = /\bthu (2|3|4|5|6|7|hai|ba|tu|bay)\b/.exec(text);
  const target = /\bchu nhat\b/.test(text) ? 0 : wd ? ({ hai: 1, ba: 2, tu: 3, bay: 6 }[wd[1]] || Number(wd[1]) - 1) : null;
  if (target !== null) return (target - vnNow(now).weekday + 7) % 7;
  return 0;
}

// ---- currency ----

const MULTIPLIER = { k: 1e3, nghin: 1e3, ngan: 1e3, tr: 1e6, trieu: 1e6, ty: 1e9, ti: 1e9 };

/** "1.500,5" / "1,500.5" / "100" -> number. */
function parseAmount(raw) {
  let s = String(raw).replace(/[^\d.,]/g, '');
  if (!s) return NaN;
  const dot = s.lastIndexOf('.'); const comma = s.lastIndexOf(',');
  if (dot !== -1 && comma !== -1) {
    const decimal = dot > comma ? '.' : ',';
    s = s.replace(decimal === '.' ? /,/g : /\./g, '').replace(decimal, '.');
  } else if (dot !== -1 || comma !== -1) {
    const sep = dot !== -1 ? '.' : ',';
    const parts = s.split(sep);
    // groups of exactly three digits after the first part = thousands separators ("1.500"), else a decimal ("2,5")
    s = parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3) ? parts.join('') : parts.join('.');
  }
  return Number(s);
}

const CURRENCY_WORDS = Object.keys(ALIASES).sort((a, b) => b.length - a.length);

/** The currencies named in the text in order of appearance, after `from` index. "do" only counts right after a number. */
function currenciesIn(text) {
  const found = [];
  for (const w of CURRENCY_WORDS) {
    const re = new RegExp(`(^|[^a-z0-9])(${w})(?![a-z0-9])`, 'g');
    let m;
    while ((m = re.exec(text))) {
      const start = m.index + m[1].length;
      if (w === 'do' && !/\d\s*(k|tr|trieu|nghin|ngan|ty)?\s*$/.test(text.slice(0, start))) continue;
      if (w === 'won' && !/\d\s*$/.test(text.slice(0, start))) continue;
      if (!found.some((f) => start >= f.start && start < f.end)) found.push({ code: ALIASES[w], start, end: start + w.length });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

function currencyIntent(text) {
  const curr = currenciesIn(text);
  const num = /(\d[\d.,]*)\s*(nghin|ngan|trieu|tr|ty|ti|k)?(?![a-z0-9])/.exec(text.replace(/\d{1,2}\/\d{1,2}(\/\d{2,4})?/g, (m) => ' '.repeat(m.length)));
  const asking = /\b(bang bao nhieu|bang may|bao nhieu|doi (ra|sang|qua)|quy (ra|doi)|tuong duong|sang|qua)\b|=/.test(text);
  const rate = /\b(ty gia|exchange|doi tien|gia (usd|do|euro|yen|won))\b/.test(text);
  if (!curr.length && !(num && num[2] && asking)) return null;
  if (!(rate || (num && asking))) return null;

  let amount = num ? parseAmount(num[1]) : 1;
  if (num && num[2] && MULTIPLIER[num[2]]) amount *= MULTIPLIER[num[2]];
  if (!Number.isFinite(amount)) return null;
  // "100 usd bằng bao nhiêu tiền việt": from = the first currency, to = the next different one, else VND (USD for VND)
  const numEnd = num ? num.index + num[0].length : 0;
  const unit = num ? curr.find((c) => c.start >= numEnd - 1 && c.start - numEnd <= 2) : null; // "100 usd", "1.500.000 đồng"
  // "5 triệu sang usd": a multiplier with no currency right after it means đồng
  const from = unit ? unit.code : (num && num[2]) ? 'VND' : curr[0] ? curr[0].code : 'VND';
  const to = (curr.find((c) => c !== unit && c.code !== from) || {}).code || (from === 'VND' ? 'USD' : 'VND');
  return { intent: 'currency', amount, from, to };
}

// ---- date / lunar ----

/** { day, month, year? } of an explicit solar date: 15/8, 15/8/2026, "ngay 15 thang 8". */
function dateIn(text) {
  let m = /(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?/.exec(text);
  if (!m) m = /ngay\s+(\d{1,2})\s+thang\s+(\d{1,2})(?:\s+nam\s+(\d{2,4}))?/.exec(text);
  if (!m) return null;
  const day = Number(m[1]); const month = Number(m[2]);
  let year = m[3] ? Number(m[3]) : 0;
  if (year && year < 100) year += 2000;
  return day >= 1 && day <= 31 && month >= 1 && month <= 12 ? { day, month, year } : null;
}

function lunarIntent(text, now) {
  const hasLunarWord = /\b(am lich|ngay am|sang am)\b|\b\d{1,2}\s*\/\s*\d{1,2}\s*al\b/.test(text);
  const ram = /\b(ngay ram|co phai ram|la ram|ram (thang|nay|khong|chua|khi nao|bao gio|ngay nao)|bao gio (la )?ram)\b/.test(text);
  const mung1 = /\b(mung (mot|1)|mong (mot|1))\b/.test(text);
  if (!hasLunarWord && !ram && !mung1) return null;
  // "Tết năm nay là ngày mấy": a named holiday is the holiday router's job, unless a date was given
  if (holidays.findHoliday(text) && !dateIn(text)) return null;

  const d = dateIn(text);
  if (d && hasLunarWord) {
    const direct = new RegExp(`${d.day}\\s*(/|\\s*thang\\s*)\\s*${d.month}(\\s*/\\s*\\d{2,4})?\\s*(am lich|al)\\b`).test(text) && !/\b(may|bao nhieu)\b/.test(text);
    if (direct && !d.year) return { intent: 'lunar-to-solar', day: d.day, month: d.month };
    const year = d.year || vnNow(now).year;
    if (d.day <= 31) return { intent: 'lunar', date: { day: d.day, month: d.month, year } };
  }
  if (/\bngay mai\b/.test(text)) return { intent: 'lunar', date: lunar.addDays(vnNow(now).date, 1) };
  return { intent: 'lunar', focus: ram ? 'ram' : mung1 ? 'mung1' : '' };
}

const HOLIDAY_ASK = /\b(con (bao nhieu|may|bao lau)|bao nhieu ngay|bao lau nua|khi nao|bao gio|ngay nao|ngay may|vao ngay|den|mung may|may ngay)\b/;
const LIST_ASK = /\b((sap toi|sap den|tiep theo|nao|gi) .*\b(ngay le|nghi le)|(ngay le|nghi le) (sap toi|sap den|tiep theo|nao|gi|nam nay|thang nay)|bao gio (duoc )?nghi|co (ngay )?le (gi|nao)|le (gi|nao) (sap|thang|tuan))\b/;

function holidayIntent(text) {
  if (LIST_ASK.test(text)) return { intent: 'holidays', officialOnly: /\b(nghi|chinh thuc)\b/.test(text) };
  const h = holidays.findHoliday(text);
  if (h && (HOLIDAY_ASK.test(text) || /\bngay (le )?\d/.test(text))) return { intent: 'holiday', id: h.id };
  return null;
}

const TIME_ASK = /\b(may gio|gio hien tai|bay gio la may gio|ngay bao nhieu|hom nay (la )?(thu may|ngay may|ngay bao nhieu|thu)|thu may|ngay may|dang la ngay)\b/;

// ---- history / events / news ----

// "lịch sử" alone is not enough ("lịch sử đối đầu" is football talk): it needs today / a date / "năm xưa"
const HISTORY_ASK = /\b(hom nay|ngay nay|\d{1,2}\s*(thang|\/)\s*\d{1,2})\b.{0,30}\b(lich su|nam xua)\b|\b(lich su|nam xua)\b.{0,20}\b(hom nay|ngay nay|ngay \d{1,2})\b|\bngay nay (nam|trong)\b|\bsu kien lich su\b|\bnam xua\b/;
const EVENT_ASK = /\b(su kien|co (chuyen|viec) gi|chuyen gi|ngay gi|ngay ky niem|ky niem)\b/;
const NEWS_ASK = /\b(tin tuc|tin moi|tin nong|thoi su|diem tin|bao moi|tin hom nay|tin gi moi|co tin gi)\b|\btin (cong nghe|the thao|kinh doanh|kinh te|giai tri|the gioi|phap luat|suc khoe|giao duc|bong da|chung khoan|showbiz)\b/;
const NEWS_FILLER = new Set(('tin tuc moi nong thoi su diem bao hom nay ngay mai gi co nhat vua cap nhat xem cho minh toi doc cua ve nhe nha a oi la khong nao the khi hien dang xay ra gan day moi nhat')
  .split(' '));

function newsIntent(text) {
  if (!NEWS_ASK.test(text)) return null;
  const cat = categoryOf(text);
  const catWords = new Set(words(text).split(' ').filter((w) => /^(cong|nghe|so|hoa|the|thao|bong|da|kinh|doanh|te|giai|tri|gioi|phap|luat|suc|khoe|giao|duc|chung|khoan|showbiz|ai|dien|thoai|may|tinh|v|league|world|cup|champions|sao|viet|phim|ca|nhac|quoc|an|ninh|toa|tai|chinh|doanh|nghiep|y|thi|cu|tuyen|sinh)$/.test(w)));
  // "tin tức Đàm Vĩnh Hưng": a topic about someone, not a feed: leave it to the search route
  const leftover = words(text).split(' ').filter((w) => w && !NEWS_FILLER.has(w) && !catWords.has(w) && !/^\d+$/.test(w));
  if (leftover.length) return null;
  return { intent: 'news', category: text, slug: cat.slug };
}

/** What the text asks for, or null. Order matters: the most specific patterns first. */
function classify(input, now = Date.now()) {
  const text = plain(input);
  if (!text) return null;

  if (AIR.test(text)) return { intent: 'air', place: placeOf(text) };

  const money = currencyIntent(text);
  if (money) return money;

  const lun = lunarIntent(text, now);
  if (lun) return lun;

  const hol = holidayIntent(text);
  if (hol) return hol;

  if (HISTORY_ASK.test(text) && !GROUP_TALK.test(text)) {
    const d = dateIn(text);
    return { intent: 'history', ...(d ? { day: d.day, month: d.month } : {}) };
  }
  const news = newsIntent(text);
  if (news) return news;

  if (MATCH_WEATHER_REF.test(text) && (WEATHER.test(text) || MATCH_TEMP_Q.test(text)) && !/\b(ty so|bong da|ket qua|doi hinh|ai thang|keo)\b/.test(text)) {
    return { intent: 'match-weather', rainQuestion: RAIN_Q.test(text) };
  }

  if (WEATHER.test(text) && !/\b(ty so|bong da|tran dau)\b|\bnhiet do (co the|than|sot|cpu|may|nuoc|lo|phong)\b/.test(text)) {
    return { intent: 'weather', place: placeOf(text), when: whenOf(text, now), rainQuestion: RAIN_Q.test(text) };
  }

  if (!GROUP_TALK.test(text)) {
    if (EVENT_ASK.test(text) && /\b(hom nay|ngay nay)\b/.test(text)) return { intent: 'today-events' };
    if (TIME_ASK.test(text)) return { intent: 'time' };
  }
  return null;
}

/** Runs the intent and returns the answer text. Never throws. */
async function answerFor(i, deps) {
  const rawNow = deps.now;
  const now = typeof rawNow === 'number' ? rawNow : rawNow ? new Date(rawNow).getTime() : Date.now();
  const d = { fetchImpl: deps.fetchImpl, env: deps.env || process.env, now, store: deps.store, question: deps.question };
  switch (i.intent) {
    case 'weather': return weatherAnswer({ place: i.place, when: i.when, rainQuestion: i.rainQuestion }, d);
    case 'match-weather': {
      if (typeof deps.loadState !== 'function') return 'Mình chưa đọc được lịch trận lúc này, bạn thử lại sau nha 🙏';
      const state = await deps.loadState();
      const match = (split(state, now).upcoming || [])[0] || null;
      return matchWeatherAnswer(match, { rainQuestion: i.rainQuestion }, d);
    }
    case 'air': return airAnswer({ place: i.place }, d);
    case 'currency': return currencyAnswer({ amount: i.amount, from: i.from, to: i.to }, d);
    case 'news': return newsAnswer({ category: i.category }, d);
    case 'history': return historyAnswer({ day: i.day, month: i.month }, d);
    case 'lunar': return calendar.lunarAnswer({ date: i.date, focus: i.focus }, now);
    case 'lunar-to-solar': return calendar.lunarToSolarAnswer({ day: i.day, month: i.month }, now);
    case 'holiday': return calendar.holidayAnswer(holidays.HOLIDAYS.find((h) => h.id === i.id), now);
    case 'holidays': return calendar.upcomingAnswer(now, { officialOnly: i.officialOnly });
    case 'time': return calendar.timeAnswer(now);
    case 'today-events': {
      const history = await historyAnswer({}, d);
      return `${calendar.todayObservances(now)}\n\n${history}\n\n💡 Muốn xem tin đang diễn ra, gõ “tin tức hôm nay” nha.`;
    }
    default: return null;
  }
}

/** The answer for an info question, or null when the text is not one (the caller carries on). */
async function routeInfo(text, deps = {}) {
  const now = deps.now || Date.now();
  const intent = classify(text, now);
  if (!intent) return null;
  let timer;
  const slow = new Promise((resolve) => { timer = setTimeout(() => resolve('Dịch vụ tra cứu đang phản hồi chậm, bạn thử lại sau ít phút nha 🙏'), deps.timeoutMs || ROUTE_TIMEOUT_MS); });
  try {
    return await Promise.race([answerFor(intent, { ...deps, question: text }).catch(() => 'Mình tra cứu chưa được lúc này, bạn thử lại sau nha 🙏'), slow]);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { classify, routeInfo, placeOf, whenOf, parseAmount, currenciesIn, plain };
