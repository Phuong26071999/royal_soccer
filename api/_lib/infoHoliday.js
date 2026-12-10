'use strict';

/**
 * Vietnamese holidays and observances, computed locally (solar dates and, through infoLunar, lunar dates).
 * Two kinds are kept apart on purpose:
 *  - official public holidays (nghỉ lễ chính thức, Bộ luật Lao động): the DATE of the holiday is computed here, but the
 *    number of days off and the make-up days are announced by the Government every year, so the bot never states a
 *    day-off schedule;
 *  - traditional observances and commemorative days (not days off): computed dates only.
 */

const lunar = require('./infoLunar');

const H = (id, name, aliases, date, official, note = '') => ({ id, name, aliases, ...date, official, note });
const S = (d, m) => ({ solar: { d, m } });
const L = (d, m) => ({ lunar: { d, m } });

const HOLIDAYS = [
  H('tet-duong', 'Tết Dương lịch', ['tet duong lich', 'tet tay', 'nam moi', 'new year'], S(1, 1), true),
  H('tet', 'Tết Nguyên đán (mùng 1 Tết)', ['tet nguyen dan', 'tet am lich', 'tet ta', 'tet co truyen', 'tet'], L(1, 1), true, 'Số ngày nghỉ Tết do Chính phủ công bố hằng năm.'),
  H('ram-thang-gieng', 'Rằm tháng Giêng (Tết Nguyên tiêu)', ['ram thang gieng', 'nguyen tieu', 'tet nguyen tieu'], L(15, 1), false),
  H('gio-to', 'Giỗ Tổ Hùng Vương (10/3 âm lịch)', ['gio to hung vuong', 'gio to', 'hung vuong'], L(10, 3), true),
  H('30-4', 'Ngày Giải phóng miền Nam (30/4)', ['30 4', '30/4', 'giai phong mien nam', 'thong nhat dat nuoc'], S(30, 4), true),
  H('1-5', 'Quốc tế Lao động (1/5)', ['1 5', '1/5', 'quoc te lao dong', 'lao dong'], S(1, 5), true),
  H('phat-dan', 'Lễ Phật Đản (15/4 âm lịch)', ['phat dan', 'le phat dan'], L(15, 4), false),
  H('doan-ngo', 'Tết Đoan Ngọ (5/5 âm lịch)', ['doan ngo', 'tet doan ngo', 'diet sau bo'], L(5, 5), false),
  H('vu-lan', 'Lễ Vu Lan (15/7 âm lịch)', ['vu lan', 'ram thang bay', 'le vu lan'], L(15, 7), false),
  H('quoc-khanh', 'Quốc khánh (2/9)', ['quoc khanh', '2 9', '2/9'], S(2, 9), true, 'Số ngày nghỉ liền kề do Chính phủ công bố hằng năm.'),
  H('trung-thu', 'Tết Trung thu (15/8 âm lịch)', ['trung thu', 'tet trung thu', 'ram thang tam'], L(15, 8), false),
  H('phu-nu-vn', 'Ngày Phụ nữ Việt Nam (20/10)', ['phu nu viet nam', '20 10', '20/10'], S(20, 10), false),
  H('nha-giao', 'Ngày Nhà giáo Việt Nam (20/11)', ['nha giao', '20 11', '20/11', 'nha giao viet nam'], S(20, 11), false),
  H('ong-tao', 'Ông Công Ông Táo (23/12 âm lịch)', ['ong tao', 'ong cong ong tao', 'tao quan', '23 thang chap'], L(23, 12), false),
  H('noel', 'Giáng sinh (25/12)', ['giang sinh', 'noel', 'christmas'], S(25, 12), false),
  H('valentine', 'Valentine (14/2)', ['valentine', '14 2', '14/2'], S(14, 2), false),
  H('quoc-te-phu-nu', 'Quốc tế Phụ nữ (8/3)', ['quoc te phu nu', '8 3', '8/3', 'mung 8 thang 3'], S(8, 3), false),
  H('thieu-nhi', 'Quốc tế Thiếu nhi (1/6)', ['thieu nhi', '1 6', '1/6', 'quoc te thieu nhi'], S(1, 6), false),
  H('thuong-binh', 'Ngày Thương binh liệt sĩ (27/7)', ['thuong binh liet si', '27 7', '27/7'], S(27, 7), false),
];

const sameDay = (a, b) => a && b && a.day === b.day && a.month === b.month && a.year === b.year;

/** The solar date of the holiday in the given lunar/solar year, or null. */
function dateIn(h, year) {
  if (h.solar) return { day: h.solar.d, month: h.solar.m, year };
  return lunar.lunarToSolar(h.lunar.d, h.lunar.m, year, false);
}

/** The next time (today included) the holiday takes place, as { date, days }. */
function nextOccurrence(h, today) {
  const candidates = [];
  for (let y = today.year - 1; y <= today.year + 1; y += 1) {
    const date = dateIn(h, y);
    if (!date) continue;
    const days = lunar.daysBetween(today, date);
    if (days >= 0) candidates.push({ date, days });
  }
  return candidates.sort((a, b) => a.days - b.days)[0] || null;
}

/** Holidays that fall on this solar date. */
function holidaysOn(date) {
  return HOLIDAYS.filter((h) => {
    const years = [date.year - 1, date.year, date.year + 1];
    return years.some((y) => sameDay(dateIn(h, y), date));
  });
}

/** The next `count` holidays from today (soonest first); `officialOnly` keeps public holidays. */
function upcoming(today, count = 4, officialOnly = false) {
  return HOLIDAYS.filter((h) => !officialOnly || h.official)
    .map((h) => ({ h, next: nextOccurrence(h, today) }))
    .filter((x) => x.next)
    .sort((a, b) => a.next.days - b.next.days)
    .slice(0, count);
}

/** A holiday named in (accent-free, lower case) text, longest alias first so "tet duong lich" beats "tet". */
function findHoliday(plain) {
  let best = null;
  for (const h of HOLIDAYS) {
    for (const alias of h.aliases) {
      const re = new RegExp(`(^|[^a-z0-9])${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`);
      if (re.test(plain) && (!best || alias.length > best.len)) best = { h, len: alias.length };
    }
  }
  return best ? best.h : null;
}

module.exports = { HOLIDAYS, nextOccurrence, holidaysOn, upcoming, findHoliday, dateIn };
