'use strict';

/**
 * "Đã đóng quỹ" from Zalo: when someone tags the bot with a shirt number or a member name plus "đã đóng quỹ"
 * ("@Bot David Truong 7 đã đóng quỹ", "@Bot Hùng, Nam đóng quỹ rồi", "@Bot tôi đã đóng quỹ"), that member is added
 * to the paid list of the current month in the open fund. Pure functions: the webhook loads and saves the state.
 *
 * Questions ("Hùng đóng quỹ chưa", "ai đã đóng quỹ?") are NOT matched: they keep their normal answers.
 */

const { norm, findMembers } = require('./zaloData');

const MAX_PEOPLE = 10;

/** Statement "has paid" (not a question). `body` is the message without the bot mention. */
function paidIntent(body) {
  const raw = String(body || '');
  if (raw.includes('?')) return false;
  const input = norm(raw);
  if (!input) return false;
  if (/\b(chua|khong|ko|ai|nao|bao nhieu|may|sao|the nao|gi)\b/.test(input)) return false;
  return /\b(da|vua|xong)\s+(dong|nop|chuyen)\b/.test(input)
    || /\b(dong|nop|chuyen)\s+(tien\s+)?quy\b/.test(input)
    || /\b(dong|nop|chuyen khoan)\s+(roi|xong)\b/.test(input);
}

/** Shirt numbers mentioned in the text, ignoring months ("tháng 12") and amounts ("200k", "100.000đ"). */
function numbersIn(input) {
  const cleaned = input
    .replace(/\bthang\s+\d+(\s+nam\s+\d+)?/g, ' ')
    .replace(/\bnam\s+\d{4}\b/g, ' ')
    .replace(/\b\d+\s*(k|nghin|ngan|tr|trieu|d|dong|vnd)\b/g, ' ');
  return [...cleaned.matchAll(/\b\d{1,2}\b/g)].map((m) => Number(m[0]));
}

const selfRef = (input) => /\b(toi|minh|em|tui|ban than)\b/.test(input);

/** Who the message is about: { members, ambiguous?, selfUnknown? }. */
function targetsOf(state, body, senderName) {
  const input = norm(body);
  const byId = new Map();
  for (const n of numbersIn(input)) {
    const m = state.members.find((x) => x.number === n);
    if (m) byId.set(m.id, m);
  }
  const named = findMembers(state, input);
  // Several members with the same given name and none picked by number: ask which one.
  const given = (m) => norm(m.name).split(' ').pop();
  const ambiguous = named.length > 1 && named.every((m) => given(m) === given(named[0])) && !named.some((m) => byId.has(m.id)) ? named : null;
  if (!ambiguous) named.forEach((m) => byId.set(m.id, m));
  let selfUnknown = false;
  if (!byId.size && !ambiguous && selfRef(input)) {
    const me = senderName ? findMembers(state, norm(senderName)) : [];
    if (me.length === 1) byId.set(me[0].id, me[0]); else selfUnknown = true;
  }
  return { members: [...byId.values()].slice(0, MAX_PEOPLE), ambiguous, selfUnknown };
}

const vnMonth = (now) => new Date(now + 7 * 3600 * 1000).toISOString().slice(0, 7);
const monthText = (key) => { const [y, m] = key.split('-'); return `tháng ${Number(m)}/${y}`; };
const label = (m) => (m.number !== null && m.number !== undefined ? `${m.name} (số ${m.number})` : m.name);

/** The fund that is collecting now: the open fund that started last (same rule as the website). */
function currentFund(state) {
  return (state.funds || []).filter((f) => f.status === 'open').sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)))[0];
}

/**
 * Records the payments. Returns { reply, state } where state is the new saved state, or null when nothing changed
 * (already paid, unknown person, no open fund).
 */
function recordPaid(state, body, { senderName = '', now = Date.now(), websiteUrl = '' } = {}) {
  const fund = currentFund(state);
  if (!fund) return { reply: '💰 Hiện chưa có quỹ nào đang mở nên mình chưa ghi nhận được. Tạo quỹ trên website trước nha.', state: null };
  const { members, ambiguous, selfUnknown } = targetsOf(state, body, senderName);
  if (ambiguous) {
    return { reply: `Có ${ambiguous.length} bạn trùng tên: ${ambiguous.map(label).join(', ')}. Bạn ghi số áo hoặc họ tên đầy đủ giúp mình nha 🙏`, state: null };
  }
  if (selfUnknown) {
    return { reply: `Mình chưa nhận ra bạn trong danh sách (tên Zalo “${senderName || '?'}” khác tên trên web). Bạn ghi số áo hoặc tên, ví dụ “@Bot 7 đã đóng quỹ” nha.`, state: null };
  }
  if (!members.length) {
    return { reply: 'Mình chưa tìm thấy thành viên nào. Bạn ghi số áo hoặc tên trong danh sách, ví dụ “@Bot 7 đã đóng quỹ” hoặc “@Bot Hùng đã đóng quỹ” nha 🙏', state: null };
  }
  const month = vnMonth(now);
  const paid = new Set((fund.payments || {})[month] || []);
  const added = members.filter((m) => !paid.has(m.id));
  const already = members.filter((m) => paid.has(m.id));
  const lines = [];
  if (added.length) {
    lines.push(`✅ Đã ghi nhận đóng quỹ ${monthText(month)} (${fund.name}):`, ...added.map((m) => `• ${label(m)}`));
  }
  if (already.length) {
    lines.push(`ℹ️ ${added.length ? 'Đã có sẵn trong danh sách đã đóng' : `Đã có trong danh sách đã đóng ${monthText(month)}`}: ${already.map(label).join(', ')}`);
  }
  if (added.length && websiteUrl) lines.push(`📒 Xem danh sách: ${websiteUrl}`);
  const next = added.length
    ? { ...state, funds: state.funds.map((f) => (f.id === fund.id ? { ...f, payments: { ...(f.payments || {}), [month]: [...paid, ...added.map((m) => m.id)] } } : f)) }
    : null;
  return { reply: lines.join('\n'), state: next };
}

module.exports = { paidIntent, recordPaid, targetsOf, numbersIn };
