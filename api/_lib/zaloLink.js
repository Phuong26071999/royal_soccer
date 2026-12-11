'use strict';

/**
 * "lk zalo Hùng" / "liên kết zalo số 30" / "tôi là Kane": ties the sender's Zalo account (display name + user id) to a member
 * (member.zaloName, member.zaloId), so "tôi đã đóng quỹ", "tôi ghi mấy bàn"... know who "tôi" is.
 * Pure: linkMember returns { reply, state } where state is the new state to save, or null.
 */

const { norm, findMembers } = require('./zaloData');

const linkIntent = (body) => {
  const t = norm(body);
  return /\b(lk|lien ket|link)\s+(zalo|tai khoan|ten zalo)\b/.test(t) || /\bzalo\s+(lk|lien ket)\b/.test(t) || /^(lk|lien ket)\b/.test(t);
};

/** "tôi là Kane" / "mình là Hùng": introduces themselves. Only counts as a link when it names a member (see resolveTarget). */
const selfIntro = (body) => /^(toi|minh|em|tui|tao|tau|to|t|anh|chi) la\s+\S/.test(norm(body));

const flat = (v) => norm(v).replace(/ /g, '');
const HOW = 'Gõ “lk zalo <tên hoặc số áo>”, ví dụ “lk zalo Hùng” hoặc “lk zalo số 30” để mình nhớ tên Zalo của bạn nha 🙂';
const FILLER = /\b(lk|lien ket|link|zalo|tai khoan|ten|voi|la|toi|minh|em|tui|tao|tau|to|t|anh|chi)\b/g;

/** The member a message points at: by shirt number ("số 30") or by name. target is null when none or several match. */
function resolveTarget(state, body) {
  const members = state.members || [];
  const rest = norm(body).replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
  const num = /\bso (\d{1,3})\b|^(\d{1,3})$/.exec(rest);
  const byNum = num && members.find((m) => String(m.number) === (num[1] || num[2]));
  if (byNum) return { rest, target: byNum };
  const found = rest ? findMembers({ ...state, funds: state.funds || [] }, rest) : [];
  return { rest, target: found.length === 1 ? found[0] : null };
}

function linkMember(state, body, { senderName = '', senderId = '', admin = false } = {}) {
  const who = String(senderName || '').trim().slice(0, 60);
  if (!who) return { reply: 'Mình chưa đọc được tên Zalo của bạn nên chưa liên kết được 🙏', state: null };
  const members = state.members || [];
  const id = String(senderId || '').trim().slice(0, 100);
  const isMe = (m) => (id && m.zaloId === id) || (m.zaloName && flat(m.zaloName) === flat(who));
  const mine = members.filter(isMe);
  let { rest, target } = resolveTarget(state, body);
  if (!rest) {
    // "liên kết tài khoản tôi": no name given, so match the Zalo display name against the member names
    if (mine.length) return { reply: `Tên Zalo “${who}” đang liên kết với ${mine[0].name} rồi 👍`, state: null };
    target = resolveTarget(state, who).target;
    if (!target) return { reply: `Mình chưa đoán ra bạn là ai từ tên Zalo “${who}”. ${HOW}`, state: null };
    rest = who;
  }
  if (!target) {
    return { reply: `Mình chưa tìm ra thành viên nào khớp “${rest}” (hoặc trùng tên nhiều người). ${HOW}`, state: null };
  }
  if (mine.length && mine[0].id !== target.id && !admin) {
    return { reply: `Tên Zalo “${who}” đã liên kết với ${mine[0].name} rồi. Muốn đổi thì nhờ admin sửa trên website nha 🙏`, state: null };
  }
  // a member already tied to another Zalo id stays theirs even if someone copies their display name
  if (((target.zaloId || target.zaloName) && !isMe(target) || (target.zaloId && id && target.zaloId !== id)) && !admin) {
    return { reply: `${target.name} đã liên kết với tên Zalo khác rồi. Nếu nhầm thì nhờ admin sửa trong hồ sơ thành viên nha 🙏`, state: null };
  }
  if (isMe(target) && flat(target.zaloName || '') === flat(who) && (!id || target.zaloId === id)) {
    return { reply: `Bạn đã liên kết với ${target.name} từ trước rồi 👍`, state: null };
  }
  // a new Zalo account on the member needs the admin's approval again before it can log in to the website
  const relinked = (id || target.zaloId) !== target.zaloId;
  const next = { ...state, members: members.map((m) => {
    if (m.id !== target.id) return m;
    const { zaloVerified, ...rest } = m;
    return { ...rest, zaloName: who, ...(id ? { zaloId: id } : {}), ...(zaloVerified && !relinked ? { zaloVerified } : {}) };
  }) };
  const approve = id && !(target.zaloVerified && !relinked) ? ' Muốn đăng nhập web thì nhờ admin duyệt liên kết trên web nha.' : '';
  return { reply: `✅ Đã liên kết tên Zalo “${who}” với ${target.name}${target.number != null ? ` (số ${target.number})` : ''}. Giờ bạn nói “tôi đã đóng quỹ” là mình biết là ai 😉${approve}`, state: next };
}

module.exports = { linkIntent, selfIntro, resolveTarget, linkMember };
