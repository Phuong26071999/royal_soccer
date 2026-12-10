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
const { migrate, fundView, paidIds } = require('./fundModel');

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

/** The shared fund account in the old "one open fund" shape: { name, fee, payments, pending, expenses } (read-only view). */
const currentFund = (state) => fundView(state);

const uid = (prefix, now, memberId) => `${prefix}${now.toString(36)}-${memberId}`.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40);

const ASK_INFO = 'Bạn hãy điền thông tin tên hoặc số áo để hoàn thành cập nhật đóng quỹ nha 🙏\nVí dụ: “@Bot David Truong 7 đã đóng quỹ” hoặc “@Bot David Truong Hùng đã đóng quỹ”.';
const askExact = (unknown) => `Mình không thấy “${unknown.join(' ')}” khớp với thành viên nào trong danh sách. Bạn nhập chính xác tên hoặc số áo (đúng như trên website) thì mình mới cập nhật được nha 🙏`;
const askWhich = (list) => `Có ${list.length} bạn trùng tên: ${list.map(label).join(', ')}. Bạn nhập số áo hoặc họ tên đầy đủ giúp mình nha 🙏`;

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

function recordPaid(rawState, body, { now = Date.now(), websiteUrl = '', adminName = ADMIN_DEFAULT, senderName = '' } = {}) {
  const state = migrate(rawState);
  const fee = state.fundFee;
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
  const paid = paidIds(state, month);
  const waiting = new Set(state.pending.filter((p) => p.month === month).map((p) => p.memberId));
  const lines = [];
  let next = null;

  const add = members.filter((m) => !paid.has(m.id) && !waiting.has(m.id));
  const already = members.filter((m) => paid.has(m.id));
  const queued = members.filter((m) => waiting.has(m.id));
  if (add.length) {
    lines.push(`⏳ Đã thêm yêu cầu chờ admin ${adminName} xác nhận đóng quỹ ${monthText(month)} (${new Intl.NumberFormat('vi-VN').format(fee)}đ):`, ...add.map((m) => `• ${label(m)}`));
    next = { ...state, pending: [...state.pending, ...add.map((m) => ({ id: uid('p', now, m.id), memberId: m.id, amount: fee, month, at: new Date(now).toISOString() }))] };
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
function confirmPending(rawState, body, { admin = false, now = Date.now(), websiteUrl = '', adminName = ADMIN_DEFAULT } = {}) {
  if (!admin) return { reply: `Chỉ admin ${adminName} mới xác nhận đóng quỹ được nha 🙏`, state: null };
  const state = migrate(rawState);
  const { members, ambiguous, unknown } = targetsOf(state, body);
  if (ambiguous) return { reply: askWhich(ambiguous), state: null };
  if (unknown.length && !members.length) return { reply: askExact(unknown), state: null };

  // who is confirmed: the named members (their waiting request, or a new payment for this month), else everyone waiting
  const picked = members.length
    ? members.map((m) => { const p = state.pending.find((x) => x.memberId === m.id); return { member: m, month: p ? p.month : vnMonth(now), amount: p ? p.amount : state.fundFee, pendingId: p ? p.id : '' }; })
    : state.pending.map((p) => ({ member: state.members.find((m) => m.id === p.memberId), month: p.month, amount: p.amount, pendingId: p.id })).filter((x) => x.member);
  if (!picked.length) return { reply: 'Hiện không có yêu cầu đóng quỹ nào đang chờ xác nhận.', state: null };

  const deposits = [...state.deposits];
  const done = [];
  const already = [];
  picked.forEach(({ member, month, amount }, i) => {
    if (deposits.some((d) => d.memberId === member.id && d.month === month)) { already.push(member); return; }
    deposits.push({ id: uid('d', now + i, member.id), memberId: member.id, amount, month, at: new Date(now).toISOString() });
    done.push({ member, month, amount });
  });
  const handled = new Set(picked.map((p) => p.pendingId).filter(Boolean));
  const pending = state.pending.filter((p) => !handled.has(p.id) && !picked.some((x) => x.member.id === p.memberId && x.month === p.month));
  const lines = [];
  if (done.length) {
    lines.push('✅ Đã xác nhận đóng quỹ:', ...done.map(({ member, month, amount }) => `• ${label(member)} · ${monthText(month)} · ${new Intl.NumberFormat('vi-VN').format(amount)}đ`));
  }
  if (already.length) lines.push(`ℹ️ Đã có trong danh sách đã đóng: ${already.map(label).join(', ')}`);
  if (unknown.length) lines.push(`⚠️ Mình không thấy “${unknown.join(' ')}” khớp với thành viên nào.`);
  if (done.length && websiteUrl) lines.push(`📒 Xem danh sách: ${websiteUrl}`);
  return { reply: lines.join('\n'), state: { ...state, deposits, pending } };
}

module.exports = { paidIntent, confirmIntent, isAdminSender, recordPaid, confirmPending, targetsOf, numbersIn, currentFund, vnMonth, monthText, label, ADMIN_DEFAULT };
