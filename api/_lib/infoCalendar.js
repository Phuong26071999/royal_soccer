'use strict';

/**
 * Date, time, lunar calendar and holiday answers. All local logic, no network: Asia/Ho_Chi_Minh time (Intl),
 * the lunar calendar of infoLunar and the holiday list of infoHoliday.
 */

const { vnNow } = require('./infoCore');
const lunar = require('./infoLunar');
const holidays = require('./infoHoliday');

const p2 = (n) => String(n).padStart(2, '0');
const dmy = (d) => `${p2(d.day)}/${p2(d.month)}/${d.year}`;
const soon = (days) => (days === 0 ? 'hôm nay' : days === 1 ? 'ngày mai' : days === 2 ? 'ngày kia' : `${days} ngày nữa`);

/** "2/11 năm Bính Ngọ (tháng 6 nhuận)" for a solar date. */
function lunarOf(d) {
  const l = lunar.solarToLunar(d.day, d.month, d.year);
  return { ...l, text: `${l.day}/${l.month}${l.leap ? ' (tháng nhuận)' : ''} năm ${lunar.yearName(l.year)}`, dayName: lunar.dayName(d.day, d.month, d.year) };
}

/** The next solar date (today included) whose lunar day is `lunarDay` (1 = mùng một, 15 = rằm). */
function nextLunarDay(today, lunarDay) {
  for (let n = 0; n <= 31; n += 1) {
    const d = lunar.addDays(today, n);
    if (lunar.solarToLunar(d.day, d.month, d.year).day === lunarDay) return { date: d, days: n };
  }
  return null;
}

/** Current date and time answer, with the lunar date. */
function timeAnswer(now = Date.now()) {
  const t = vnNow(now);
  const l = lunarOf(t.date);
  return [
    `🕒 ${t.clock} · ${lunar.weekdayName(t.date)}, ${dmy(t.date)}`,
    `🌙 Âm lịch: ${l.text} (ngày ${l.dayName})`,
    '🌏 Múi giờ: Asia/Ho_Chi_Minh (GMT+7)',
  ].join('\n');
}

/**
 * Lunar answer. `date` (solar { day, month, year }) defaults to today. `focus`: 'ram' | 'mung1' | '' adds a yes/no line.
 */
function lunarAnswer({ date, focus = '' } = {}, now = Date.now()) {
  const t = vnNow(now);
  const d = date || t.date;
  const isToday = !date || (d.day === t.day && d.month === t.month && d.year === t.year);
  const l = lunarOf(d);
  const lines = [];
  const who = isToday ? 'Hôm nay' : 'Ngày này';
  if (focus === 'ram') lines.push(l.day === 15 ? `🌕 Đúng rồi, ${who.toLowerCase()} là ngày rằm!` : `Chưa phải ngày rằm: ${who.toLowerCase()} là ngày ${l.day} âm lịch.`);
  if (focus === 'mung1') lines.push(l.day === 1 ? `🌑 Đúng rồi, ${who.toLowerCase()} là mùng một!` : `Chưa phải mùng một: ${who.toLowerCase()} là ngày ${l.day} âm lịch.`);
  lines.push(`📅 ${who}: ${lunar.weekdayName(d)}, ${dmy(d)} (dương lịch)`);
  lines.push(`🌙 Âm lịch: ${l.text} · ngày ${l.dayName}`);
  if (l.day === 15 && focus !== 'ram') lines.push('🌕 Hôm nay là ngày rằm.');
  if (l.day === 1 && focus !== 'mung1') lines.push('🌑 Hôm nay là mùng một.');
  const found = holidays.holidaysOn(d);
  if (found.length) lines.push(`🎉 ${found.map((h) => h.name).join(', ')}`);
  if (isToday) {
    const ram = nextLunarDay(d, 15); const m1 = nextLunarDay(d, 1);
    const upcoming = [ram && l.day !== 15 && `🌕 Rằm tới: ${dmy(ram.date)} (${soon(ram.days)})`, m1 && l.day !== 1 && `🌑 Mùng một tới: ${dmy(m1.date)} (${soon(m1.days)})`].filter(Boolean);
    lines.push(...upcoming);
  }
  return lines.join('\n');
}

/** A lunar date (e.g. 15/8) in the current or given lunar year, converted to the solar calendar. */
function lunarToSolarAnswer({ day, month, year }, now = Date.now()) {
  const t = vnNow(now);
  const lunarYear = year || (() => {
    // this lunar year if that date has not passed yet, otherwise the next one
    const cur = lunar.solarToLunar(t.day, t.month, t.year).year;
    const s = lunar.lunarToSolar(day, month, cur, false);
    return s && lunar.daysBetween(t.date, s) >= 0 ? cur : cur + 1;
  })();
  const s = lunar.lunarToSolar(day, month, lunarYear, false);
  if (!s || day < 1 || day > 30 || month < 1 || month > 12) return 'Ngày âm lịch này không hợp lệ, bạn ghi lại giúp mình nha.';
  const days = lunar.daysBetween(t.date, s);
  return [
    `🌙 ${day}/${month} âm lịch năm ${lunar.yearName(lunarYear)}`,
    `📅 Tức ${lunar.weekdayName(s)}, ${dmy(s)} dương lịch${days >= 0 ? ` (${soon(days)})` : ''}`,
  ].join('\n');
}

function holidayLine(h, next) {
  const kind = h.official ? '🏛️ Ngày lễ chính thức' : '🎎 Ngày lễ/truyền thống (không phải ngày nghỉ chính thức)';
  const lunarNote = h.lunar ? ` (${h.lunar.d}/${h.lunar.m} âm lịch)` : '';
  return `${kind}${lunarNote}`;
}

/** Countdown to a holiday. Tet gets the extra Giao thừa line. */
function holidayAnswer(h, now = Date.now()) {
  const t = vnNow(now);
  const next = holidays.nextOccurrence(h, t.date);
  if (!next) return 'Mình chưa tính được ngày này, bạn thử lại sau nha.';
  const lines = [
    `${h.id === 'tet' ? '🧧' : '🎉'} ${h.name}`,
    next.days === 0 ? '🎊 Chính là hôm nay!' : `⏳ Còn ${next.days} ngày nữa${next.days <= 2 ? ` (${soon(next.days)})` : ''}`,
    `📅 ${lunar.weekdayName(next.date)}, ${dmy(next.date)}`,
  ];
  if (h.id === 'tet') {
    const eve = lunar.addDays(next.date, -1);
    lines.push(`🌙 Giao thừa: tối ${lunar.weekdayName(eve)}, ${dmy(eve)}`);
    lines.push(`🐾 Năm mới âm lịch: ${lunar.yearName(lunar.solarToLunar(next.date.day, next.date.month, next.date.year).year)}`);
  }
  lines.push(holidayLine(h));
  if (h.official) lines.push(`ℹ️ ${h.note || 'Lịch nghỉ cụ thể (số ngày nghỉ, nghỉ bù) do Chính phủ công bố hằng năm; mình chỉ tính ngày lễ, không nêu lịch nghỉ.'}`);
  return lines.join('\n');
}

/** The next few holidays. */
function upcomingAnswer(now = Date.now(), { count = 5, officialOnly = false } = {}) {
  const t = vnNow(now);
  const list = holidays.upcoming(t.date, count, officialOnly);
  const lines = list.map(({ h, next }) => `• ${h.name}: ${dmy(next.date)} (${soon(next.days)})${h.official ? ' 🏛️' : ''}`);
  return [
    `🗓️ ${officialOnly ? 'Các ngày lễ chính thức sắp tới' : 'Các ngày lễ sắp tới'}`,
    ...lines,
    '🏛️ = ngày lễ chính thức (lịch nghỉ cụ thể do Chính phủ công bố hằng năm). Còn lại là ngày truyền thống/kỷ niệm, không phải ngày nghỉ.',
  ].join('\n');
}

/** "Hôm nay có sự kiện gì": today's holidays/observances (local); the history part is added by the router. */
function todayObservances(now = Date.now()) {
  const t = vnNow(now);
  const l = lunarOf(t.date);
  const found = holidays.holidaysOn(t.date);
  const lines = [`📅 Hôm nay ${lunar.weekdayName(t.date)}, ${dmy(t.date)} (âm lịch ${l.text})`];
  if (l.day === 15) lines.push('🌕 Hôm nay là ngày rằm.');
  if (l.day === 1) lines.push('🌑 Hôm nay là mùng một.');
  found.forEach((h) => lines.push(`🎉 ${h.name}${h.official ? ' (ngày lễ chính thức)' : ''}`));
  if (lines.length === 1) {
    const [first] = holidays.upcoming(t.date, 1);
    if (first) lines.push(`Hôm nay không phải ngày lễ nào. Ngày lễ gần nhất: ${first.h.name}, ${soon(first.next.days)}.`);
  }
  return lines.join('\n');
}

module.exports = { timeAnswer, lunarAnswer, lunarToSolarAnswer, holidayAnswer, upcomingAnswer, todayObservances, lunarOf, nextLunarDay };
