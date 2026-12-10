'use strict';

/**
 * "@Bot nhắc Hùng đóng quỹ": the bot teases ONE member who has not paid this month's fund, with a cheeky line and a
 * GIF (or the "bờ rô" picture when no GIF is available). Read-only: nothing is saved.
 *
 * planNudge() is pure: it finds the member and the fund status and answers either with a plain reply
 * ({ reply }: who, already paid, waiting, no fund...) or with the line to send ({ nudge: { member, text } }).
 * The webhook adds the rate limit and the picture.
 */

const { norm } = require('./zaloData');
const { targetsOf, currentFund, vnMonth, monthText, label } = require('./zaloFund');

const NUDGE_WORDS = /\b(nhac nho|nhac|doi|thuc|giuc|reo)\b/g;

/** "nhắc Hùng đóng quỹ", "đòi quỹ Hùng", "réo 7 đóng quỹ đi": a request to chase someone (not a question). */
function nudgeIntent(body) {
  const raw = String(body || '');
  if (raw.includes('?')) return false;
  const input = norm(raw);
  return /\b(nhac nho|nhac|doi|thuc|giuc|reo)\b/.test(input) && /\bquy\b/.test(input);
}

const money = (n) => `${new Intl.NumberFormat('vi-VN').format(Math.round(n || 0))}đ`;

// Teasing, never insulting. {tag} = the member, {fee} = the monthly fee, {month} = "tháng 12/2026".
const LINES = [
  '{tag} ơi, quỹ {month} ({fee}) nhớ bạn quá trời mà bạn vẫn lơ nó đi hả? 🥲',
  'Ê {tag}, đá thì hăng như Haaland mà đóng quỹ {month} ({fee}) thì chậm như rùa 🐢',
  '{tag} ơi, ví bị khóa hay ngón tay bị bong gân mà chưa chuyển khoản {fee} vậy? 😏',
  'Thông báo khẩn: {tag} chưa đóng quỹ {month}. Thủ quỹ đang khóc thầm trong góc ({fee}) 😭',
  '{tag} ơi, {fee} thôi mà, rẻ hơn ly trà sữa mà cứ để người ta nhắc hoài 🧋',
  'Nghe đồn {tag} định đá chùa cả mùa này. Chứng minh tin đồn sai bằng cách đóng {fee} đi nè 👀',
  '{tag}, VAR soi mãi vẫn chưa thấy chuyển khoản {fee} quỹ {month} của bạn đâu 📺',
  'Alo alo {tag}! Quỹ đang gọi, bạn nghe máy chưa? {fee} đang chờ ở {month} ☎️',
  '{tag} đá bóng thì chạy đầu tiên, đóng quỹ ({fee}) thì chạy… cuối cùng luôn 🏃',
  'Tình bạn thì vô giá nhưng quỹ {month} thì {fee} thôi nha {tag}, chuyển khoản giúp anh em 🤝',
  '{tag} chưa đóng quỹ mà vẫn ung dung ra sân, bản lĩnh thật sự luôn đó ({fee}) 😎',
  'Thủ môn còn đỡ được bóng chứ thủ quỹ không đỡ nổi việc {tag} quên đóng {fee} đâu 🧤',
  'Ting ting! 📲 Tin nhắn từ quỹ: “{tag} ơi, mình nhớ bạn và nhớ luôn {fee} nữa”',
  'Thẻ vàng 🟨 dành cho {tag}: chưa đóng quỹ {month} ({fee}). Thẻ đỏ là bị gọi tên giữa nhóm lần nữa đó nha!',
  '{tag} ơi, quỹ không tự đẻ ra tiền đâu, {fee} của {month} đang chờ bạn đó 🌱',
  'Hỏi nhỏ {tag}: bạn định đóng quỹ {month} ({fee}) trước hay sau khi Tết đến vậy? 🧧',
];

// What Giphy is searched for (rating g): impatient / "show me the money" / side-eye
const GIF_TAGS = ['pay me', 'show me the money', 'where is my money', 'waiting', 'impatient', 'tapping fingers', 'pay up', 'money please', 'side eye', 'broke'];

const fill = (line, vars) => line.replace(/\{(tag|fee|month)\}/g, (_, k) => vars[k]);
const flat = (v) => norm(v).replace(/ /g, '');
const tagOf = (m) => (m.zaloName ? `@${m.zaloName}` : m.name);

/**
 * @param {object} state saved data
 * @param {string} body message without the bot mention
 * @param {{now?: number, senderName?: string, senderId?: string, rand?: Function}} opts
 * @returns {{reply: string} | {nudge: {member: object, text: string, gifTag: string}}}
 */
function planNudge(state, body, { now = Date.now(), senderName = '', senderId = '', rand = Math.random } = {}) {
  // "7 đóng quỹ" must not read as "7 đồng": drop the command words (and fillers like "đi") before looking for the member
  const input = norm(body).replace(NUDGE_WORDS, ' ').replace(/\b(dong|nop)\s+(tien\s+)?quy\b/g, ' ').replace(/\b(quy|di|dum|giup|nhanh)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const { members, ambiguous, unknown } = targetsOf(state, input);

  if (ambiguous) return { reply: `Có ${ambiguous.length} bạn trùng tên: ${ambiguous.map(label).join(', ')}. Bạn nhập số áo hoặc họ tên đầy đủ giúp mình nha 🙏` };
  if (!members.length) {
    return {
      reply: unknown.length
        ? `Mình không thấy “${unknown.slice(0, 4).join(' ')}” khớp với thành viên nào trong danh sách. Bạn ghi đúng tên hoặc số áo giúp mình nha 🙏`
        : 'Bạn muốn nhắc ai đóng quỹ vậy? Ghi kèm tên hoặc số áo nha, ví dụ: “@Bot David Truong nhắc Hùng đóng quỹ” 🔔',
    };
  }
  if (members.length > 1) return { reply: `Mình nhắc từng người một thôi nha (bạn vừa gọi ${members.length} người: ${members.slice(0, 5).map((m) => m.name).join(', ')}). Chọn một người giúp mình nhé 🙏` };

  const member = members[0];
  const fund = currentFund(state);
  if (!fund) return { reply: '💰 Hiện chưa có quỹ nào đang mở nên chưa có gì để nhắc. Tạo quỹ trên website trước nha.' };
  const month = vnMonth(now);
  if (((fund.payments || {})[month] || []).includes(member.id)) return { reply: `✅ ${member.name} đã đóng quỹ ${monthText(month)} rồi nha, khỏi nhắc nữa, người ngoan quá 😄` };
  if (((fund.pending || {})[month] || []).includes(member.id)) return { reply: `⏳ ${member.name} đã báo đóng quỹ ${monthText(month)} rồi, đang chờ admin duyệt thôi. Đừng đòi nữa tội người ta 😅` };

  const self = (senderId && member.zaloId === senderId) || (senderName && member.zaloName && flat(member.zaloName) === flat(senderName));
  const line = LINES[Math.floor(rand() * LINES.length)];
  const text = fill(line, { tag: tagOf(member), fee: money(fund.fee), month: monthText(month) });
  return {
    nudge: {
      member,
      text: self ? `Tự nhắc chính mình luôn hả, giác ngộ ghê! Vậy thì đóng luôn đi nha 😆\n${text}` : text,
      gifTag: GIF_TAGS[Math.floor(rand() * GIF_TAGS.length)],
    },
  };
}

module.exports = { nudgeIntent, planNudge, LINES, GIF_TAGS };
