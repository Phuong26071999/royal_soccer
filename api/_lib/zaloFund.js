'use strict';

/**
 * "Đã đóng quỹ" from Zalo, with an admin check.
 *
 *  - Anyone in the group: "@Bot 7 đã đóng quỹ" / "@Bot Hùng đã đóng quỹ" (shirt number or exact member name).
 *      no name/number            -> the bot asks for it
 *      a name/number that is not in the member list -> the bot asks for the exact one
 *      exact match               -> the member is added as WAITING (fund.pending[month]) until the admin confirms
 *  - Only the admin (Zalo display name "Hoàng Phương", or the ids in ZALO_ADMIN_IDS) can confirm:
 *      "@Bot xác nhận" (everyone waiting), "@Bot xác nhận 7", or simply "@Bot 7 đã đóng quỹ" -> added to the paid list.
 *
 * Pure functions: the webhook loads and saves the state. Questions ("Hùng đóng quỹ chưa", "ai đã đóng quỹ?")
 * are never matched; they keep their normal answers.
 */

const { norm, findMembers } = require('./zaloData');

const MAX_PEOPLE = 10;
const ADMIN_DEFAULT = 'Hoàng Phương';

/** Words that say "paid", "please", "ok"…: they are not part of a name. */
const STOP = new Set((
  'toi minh em tui tao tau to ta t ban than da dong nop chuyen khoan quy tien roi xong vua nhe nha nhen a ah ak oi cho gui thang nam nay luon voi va la cua '
  + 'anh chi mn moi nguoi ca nhom admin xin ok vang day do hom qua sang chieu k nghin ngan tr trieu d vnd vn bot david truong '
  + 'xac nhan duyet confirm tat het all giup lam on cam sao the nao dung gi do cai ay kia nua cung'
).split(' '));

/** Small grammar words: never a member's short name ("duyệt cho 12" must not pick the member called Chọ). */
const FUNCTION_WORDS = new Set('cho la cua voi nha nhe nhen roi xong vua luon nay qua hom ok giup em toi tui tao tau to ban mn moi nguoi ca'.split(' '));

/** The command words themselves ("xác nhận", "đã đóng quỹ") are not names either ("Nhân" is not in "xác nhận"). */
function withoutCommandWords(input) {
  return input
    .replace(/\b(xac nhan|duyet|confirm)\b/g, ' ')
    .replace(/\b(da|vua|xong)?\s*(dong|nop|chuyen(\s+khoan)?)\s+(tien\s+)?quy\b/g, ' ')
    .replace(/\b(da|vua)\s+(dong|nop|chuyen)\b/g, ' ')
    .replace(/\b(dong|nop|chuyen khoan)\s+(roi|xong)\b/g, ' ');
}

/** Is the sender the admin? ZALO_ADMIN_IDS (comma separated Zalo ids) wins when set, otherwise the display name. */
function isAdminSender(from) {
  const ids = (process.env.ZALO_ADMIN_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (ids.length) return ids.includes(String((from && from.id) || ''));
  // accents, case and spaces are ignored: "Hoàng Phương", "Hoang Phuong" and "Hoangphuong" are the same name
  const flat = (v) => norm(v).replace(/ /g, '');
  return Boolean(from && flat(from.display_name) === flat(process.env.ZALO_ADMIN_NAME || ADMIN_DEFAULT));
}

const questionLike = (raw, input) => raw.includes('?') || /\b(chua|khong|ko|ai|nao|bao nhieu|may|sao|the nao)\b/.test(input);

/** Statement "has paid" (not a question). `body` is the message without the bot mention. */
function paidIntent(body) {
  const raw = String(body || '');
  const input = norm(raw);
  if (!input || questionLike(raw, input)) return false;
  return /\b(da|vua|xong)\s+(dong|nop|chuyen)\b/.test(input)
    || /\b(dong|nop|chuyen)\s+(tien\s+)?quy\b/.test(input)
    || /\b(dong|nop|chuyen khoan)\s+(roi|xong)\b/.test(input);
}

/** "xác nhận ..." / "duyệt ..." (the admin confirming what is waiting). */
function confirmIntent(body) {
  const raw = String(body || '');
  const input = norm(raw);
  return Boolean(input) && !raw.includes('?') && /\b(xac nhan|duyet|confirm)\b/.test(input);
}

/** Remove months and money amounts, so "tháng 12" or "200k" are never read as shirt numbers or names. */
function cleaned(input) {
  return input
    .replace(/\bthang\s+\d+(\s+nam\s+\d+)?/g, ' ')
    .replace(/\bnam\s+\d{4}\b/g, ' ')
    .replace(/\b\d+\s*(k|nghin|ngan|tr|trieu|d|dong|vnd)\b/g, ' ');
}

/** Shirt numbers mentioned in the text. */
function numbersIn(input) {
  return [...cleaned(input).matchAll(/\b\d{1,2}\b/g)].map((m) => Number(m[0]));
}

/**
 * What the message points at: { members, ambiguous, unknown: [words], hasName }.
 * unknown = words/numbers that look like a name or number but match nobody in the member list.
 */
function targetsOf(state, body) {
  const input = norm(body);
  const byId = new Map();
  const explained = new Set();
  const nums = numbersIn(input);
  for (const n of nums) {
    const m = state.members.find((x) => x.number === n);
    if (m) { byId.set(m.id, m); explained.add(String(n)); }
  }
  const named = findMembers(state, withoutCommandWords(input), FUNCTION_WORDS);
  const given = (m) => norm(m.name).split(' ').pop();
  const ambiguous = named.length > 1 && named.every((m) => given(m) === given(named[0])) && !named.some((m) => byId.has(m.id)) ? named : null;
  if (!ambiguous) named.forEach((m) => byId.set(m.id, m));
  (ambiguous || named).forEach((m) => [m.name, m.zaloName].forEach((n) => norm(n).split(' ').forEach((w) => explained.add(w))));
  const words = cleaned(input).split(' ').filter(Boolean);
  const unknown = words.filter((w) => !STOP.has(w) && !explained.has(w) && (/^\d{1,2}$/.test(w) || w.length >= 2));
  return { members: [...byId.values()].slice(0, MAX_PEOPLE), ambiguous, unknown: [...new Set(unknown)] };
}

const vnMonth = (now) => new Date(now + 7 * 3600 * 1000).toISOString().slice(0, 7);
const monthText = (key) => { const [y, m] = key.split('-'); return `tháng ${Number(m)}/${y}`; };
const label = (m) => (m.number !== null && m.number !== undefined ? `${m.name} (số ${m.number})` : m.name);

/** The fund that is collecting now: the open fund that started last (same rule as the website). */
function currentFund(state) {
  return (state.funds || []).filter((f) => f.status === 'open').sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)))[0];
}

const replaceFund = (state, fund, patch) => ({ ...state, funds: state.funds.map((f) => (f.id === fund.id ? { ...f, ...patch } : f)) });
const withoutId = (map, month, ids) => {
  const left = ((map || {})[month] || []).filter((id) => !ids.includes(id));
  const next = { ...(map || {}) };
  if (left.length) next[month] = left; else delete next[month];
  return next;
};

const ASK_INFO = 'Bạn hãy điền thông tin tên hoặc số áo để hoàn thành cập nhật đóng quỹ nha 🙏\nVí dụ: “@Bot David Truong 7 đã đóng quỹ” hoặc “@Bot David Truong Hùng đã đóng quỹ”.';
const askExact = (unknown) => `Mình không thấy “${unknown.join(' ')}” khớp với thành viên nào trong danh sách. Bạn nhập chính xác tên hoặc số áo (đúng như trên website) thì mình mới cập nhật được nha 🙏`;
const askWhich = (list) => `Có ${list.length} bạn trùng tên: ${list.map(label).join(', ')}. Bạn nhập số áo hoặc họ tên đầy đủ giúp mình nha 🙏`;
const NO_FUND = '💰 Hiện chưa có quỹ nào đang mở nên mình chưa ghi nhận được. Tạo quỹ trên website trước nha.';

/**
 * Someone says "đã đóng quỹ" (admin included). Returns { reply, state } (state = new data to save, or null when nothing changes).
 * The members are only saved as WAITING: they stay in the unpaid list until the admin confirms (confirmPending / the Confirm button).
 */
/** The one member whose Zalo name (or site name) equals the sender's Zalo display name, if exactly one does. */
function memberOfSender(state, senderName) {
  const flat = (v) => norm(v).replace(/ /g, '');
  const who = flat(senderName);
  if (!who) return null;
  const hits = state.members.filter((m) => (m.zaloName && flat(m.zaloName) === who) || flat(m.name) === who);
  return hits.length === 1 ? hits[0] : null;
}

function recordPaid(state, body, { now = Date.now(), websiteUrl = '', adminName = ADMIN_DEFAULT, senderName = '' } = {}) {
  const fund = currentFund(state);
  if (!fund) return { reply: NO_FUND, state: null };
  let { members } = targetsOf(state, body);
  const { ambiguous, unknown } = targetsOf(state, body);
  if (ambiguous) return { reply: askWhich(ambiguous), state: null };
  // No name or number typed ("tôi đã đóng quỹ"): use the sender's own Zalo name, when it matches exactly one member
  let bySender = false;
  if (!members.length && !unknown.length) {
    const me = memberOfSender(state, senderName);
    if (me) { members = [me]; bySender = true; }
  }
  if (!members.length) {
    if (unknown.length) return { reply: askExact(unknown), state: null };
    return { reply: senderName ? `${ASK_INFO}
(Tên Zalo của bạn “${senderName}” chưa khớp thành viên nào. Admin có thể điền “Tên trên Zalo” trong chi tiết thành viên để bot nhận ra bạn.)` : ASK_INFO, state: null };
  }

  const month = vnMonth(now);
  const paid = new Set((fund.payments || {})[month] || []);
  const waiting = new Set((fund.pending || {})[month] || []);
  const lines = [];
  let next = null;

  const add = members.filter((m) => !paid.has(m.id) && !waiting.has(m.id));
  const already = members.filter((m) => paid.has(m.id));
  const queued = members.filter((m) => waiting.has(m.id));
  if (add.length) {
    lines.push(`⏳ Đã thêm yêu cầu chờ admin ${adminName} xác nhận đóng quỹ ${monthText(month)} (${fund.name}):`, ...add.map((m) => `• ${label(m)}`));
    next = replaceFund(state, fund, { pending: { ...(fund.pending || {}), [month]: [...waiting, ...add.map((m) => m.id)] } });
  }
  if (queued.length) lines.push(`ℹ️ Đang chờ admin xác nhận từ trước: ${queued.map(label).join(', ')}`);
  if (already.length) lines.push(`ℹ️ Đã có trong danh sách đã đóng ${monthText(month)}: ${already.map(label).join(', ')}`);
  if (unknown.length) lines.push(`⚠️ Mình không thấy “${unknown.join(' ')}” khớp với thành viên nào, bạn nhập chính xác tên hoặc số áo giúp mình nha.`);
  if (bySender && next) lines.push('(Mình nhận ra bạn qua tên Zalo.)');
  if (next && websiteUrl) lines.push(`📒 Xem danh sách: ${websiteUrl}`);
  return { reply: lines.join('\n'), state: next };
}

/**
 * The admin confirms what is waiting: "xác nhận" (all), "xác nhận 7", "xác nhận Hùng".
 * Anyone else is told that only the admin can.
 */
function confirmPending(state, body, { admin = false, now = Date.now(), websiteUrl = '', adminName = ADMIN_DEFAULT } = {}) {
  if (!admin) return { reply: `Chỉ admin ${adminName} mới xác nhận đóng quỹ được nha 🙏`, state: null };
  const fund = currentFund(state);
  if (!fund) return { reply: NO_FUND, state: null };
  const { members, ambiguous, unknown } = targetsOf(state, body);
  if (ambiguous) return { reply: askWhich(ambiguous), state: null };
  if (unknown.length && !members.length) return { reply: askExact(unknown), state: null };

  const pendingMap = fund.pending || {};
  const allPending = Object.entries(pendingMap).flatMap(([month, ids]) => ids.map((id) => ({ month, id })));
  const picked = members.length
    ? members.map((m) => ({ member: m, month: Object.keys(pendingMap).find((mo) => pendingMap[mo].includes(m.id)) || vnMonth(now) }))
    : allPending.map(({ month, id }) => ({ member: state.members.find((m) => m.id === id), month })).filter((x) => x.member);
  if (!picked.length) return { reply: 'Hiện không có yêu cầu đóng quỹ nào đang chờ xác nhận.', state: null };

  const payments = { ...(fund.payments || {}) };
  let pending = { ...pendingMap };
  const done = [];
  const already = [];
  picked.forEach(({ member, month }) => {
    const list = payments[month] || [];
    if (list.includes(member.id)) already.push(member); else { payments[month] = [...list, member.id]; done.push({ member, month }); }
    pending = withoutId(pending, month, [member.id]);
  });
  const lines = [];
  if (done.length) {
    lines.push(`✅ Đã xác nhận đóng quỹ (${fund.name}):`, ...done.map(({ member, month }) => `• ${label(member)} · ${monthText(month)}`));
  }
  if (already.length) lines.push(`ℹ️ Đã có trong danh sách đã đóng: ${already.map(label).join(', ')}`);
  if (unknown.length) lines.push(`⚠️ Mình không thấy “${unknown.join(' ')}” khớp với thành viên nào.`);
  if (done.length && websiteUrl) lines.push(`📒 Xem danh sách: ${websiteUrl}`);
  return { reply: lines.join('\n'), state: replaceFund(state, fund, { payments, pending }) };
}

module.exports = { paidIntent, confirmIntent, isAdminSender, recordPaid, confirmPending, targetsOf, numbersIn, currentFund, vnMonth, monthText, label, ADMIN_DEFAULT };
