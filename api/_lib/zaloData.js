'use strict';

/**
 * Answers from the real data (schedule, attendance, results, scorers, fund totals,
 * videos, venues). Pure: takes the saved state and the message, returns text or null.
 *
 * Everything here is already shown on the website. Member questions ("Hùng ghi mấy bàn", "Hùng đóng quỹ chưa",
 * "Hùng còn quỹ bao nhiêu", "Hùng có đi trận tới không") answer from the same data; the group sees the answer.
 */

const { migrate, fundView } = require('./fundModel');

const VN_OFFSET_MS = 7 * 3600 * 1000;
const WEEKDAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const PRESET_VENUES = [
  { name: 'Sân Bóng Hoàng Kim', address: '615 Huỳnh Tấn Phát, Tân Thuận, Hồ Chí Minh', mapUrl: 'https://www.google.com/maps/place/s%C3%A2n+b%C3%B3ng+%C4%91%C3%A1+ho%C3%A0ng+kim/data=!4m2!3m1!1s0x317525861819c111:0xee9f7d374586e2cf?sa=X&ved=1t:242&ictx=111' },
  { name: 'D7 Sports Park', address: '7b Tân Phú, Khu đô thị Phú Mỹ Hưng, Tân Mỹ, Hồ Chí Minh', mapUrl: 'https://www.google.com/maps/place/D7+Sports+Park/@10.7317864,106.7267681,277m/data=!3m1!1e3!4m6!3m5!1s0x3175252c279ea0c9:0xb0e280d96e6f6ebe!8m2!3d10.7317565!4d106.7273984!16s%2Fg%2F11sw_7q162?entry=ttu&g_ep=EgoyMDI2MTExMC4wIKXMDSoASAFQAw%3D%3D' },
];

/** Lowercase, no accents, single spaces (keeps word boundaries, unlike zaloBot.normalize). */
const norm = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const has = (input, re) => re.test(input);
const money = (n) => `${new Intl.NumberFormat('vi-VN').format(Math.round(n || 0))}đ`;
const first = (arr) => (arr.length ? arr[0] : undefined);

// ---- time helpers (match dates are Vietnam wall-clock "YYYY-MM-DDTHH:mm") ----

const vnNow = (now) => new Date(now + VN_OFFSET_MS);
const stamp = (d) => d.toISOString().slice(0, 16);
const asMs = (value) => Date.parse(`${String(value).slice(0, 16)}:00Z`);

function whenText(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/.exec(String(date || ''));
  if (!m) return String(date || '');
  const dow = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay();
  return `${WEEKDAYS[dow]}, ${m[3]}/${m[2]}/${m[1]}${m[4] ? ` lúc ${m[4]}` : ''}`;
}

function countdown(date, now) {
  const diff = asMs(date) - vnNow(now).getTime();
  if (diff <= 0) return 'đang diễn ra hoặc vừa bắt đầu';
  const minutes = Math.floor(diff / 60000);
  if (minutes < 60) return `còn ${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `còn ${hours} giờ ${minutes % 60 ? `${minutes % 60} phút` : ''}`.trim();
  const days = Math.floor(hours / 24);
  return `còn ${days} ngày ${hours % 24 ? `${hours % 24} giờ` : ''}`.trim();
}

// ---- data helpers (mirror src/soccer/utils.ts) ----

const participants = (match) => (match.attendees ? match.attendees : [...new Set((match.teams || []).flat())]);
const costTotal = (match) => (match.costs || []).reduce((sum, c) => sum + c.amount, 0);
const share = (match) => { const n = participants(match).length; return n ? Math.round(costTotal(match) / n) : 0; };
const nameOf = (state, id) => (state.members.find((m) => m.id === id) || {}).name;

function fundTotals(fund) {
  const paid = fund.depositCount ?? Object.values(fund.payments || {}).reduce((sum, ids) => sum + ids.length, 0);
  const totalIn = fund.deposited ?? paid * fund.fee;
  const totalOut = (fund.expenses || []).reduce((sum, e) => sum + e.amount, 0);
  return { paid, totalIn, totalOut, balance: totalIn - totalOut };
}

/** Upcoming = not older than 3 hours past kick-off (same rule as the website). */
function split(state, now) {
  const limit = stamp(new Date(vnNow(now).getTime() - 3 * 3600 * 1000));
  const sorted = [...state.matches].sort((a, b) => a.date.localeCompare(b.date));
  return { upcoming: sorted.filter((m) => m.date >= limit), past: sorted.filter((m) => m.date < limit).reverse() };
}

const matchLine = (m) => `${whenText(m.date)} — ${m.location || 'chưa có sân'}`;

function describeMatch(state, m, now, withPeople = true) {
  const ids = participants(m);
  const names = ids.map((id) => nameOf(state, id)).filter(Boolean);
  return [
    `📅 ${whenText(m.date)} (${countdown(m.date, now)})`,
    m.location ? `🏟️ ${m.location}` : null,
    m.address ? `📍 ${m.address}` : null,
    m.mapUrl ? `🗺️ ${m.mapUrl}` : null,
    m.note ? `📝 ${m.note}` : null,
    withPeople ? (names.length ? `👥 ${names.length} người tham gia: ${names.slice(0, 20).join(', ')}${names.length > 20 ? '…' : ''}` : '👥 Chưa có ai điểm danh') : null,
  ].filter(Boolean).join('\n');
}

/** Members whose full name (or, failing that, given name) appears in the message. Longest full name wins. */
// A Zalo name that is also an everyday word ("Bạn", "Mình"...) must not match every sentence.
const ZALO_NAME_BLOCK = new Set(['ban', 'toi', 'minh', 'em', 'tui', 'bot', 'admin', 'anh', 'chi']);

/** Does the text contain this member's Zalo name as whole words? */
function zaloNameIn(m, input) {
  const k = norm(m.zaloName);
  return k.length >= 3 && !ZALO_NAME_BLOCK.has(k) && ` ${input} `.includes(` ${k} `);
}

/** Everyday function words that must not match a member's short name/nickname in ordinary questions (e.g. "cho" vs "Chọ"). */
const DEFAULT_IGNORE_WORDS = new Set('cho nha cua voi nhe nhen roi xong vua luon ok giup tui tao tau mn'.split(' '));

/**
 * Members named in the text. `ignore` = everyday words ("cho", "nha"...) that must not count as a member's short name, so "duyệt cho 12"
 * does not pick the member whose given name is "Chọ".
 */
function findMembers(state, input, ignore = DEFAULT_IGNORE_WORDS) {
  const words = new Set(input.split(' '));
  const padded = ` ${input} `;
  // the member's name on the site or their name on Zalo
  const full = state.members.filter((m) => {
    const k = norm(m.name);
    return (k.length >= 3 && !ignore.has(k) && padded.includes(` ${k} `)) || zaloNameIn(m, input);
  });
  if (full.length) {
    return full.filter((m) => !full.some((o) => o !== m && norm(o.name).includes(norm(m.name)) && !zaloNameIn(m, input)));
  }
  return state.members.filter((m) => {
    const parts = norm(m.name).split(' ');
    const given = parts[parts.length - 1];
    return given.length >= 3 && !ignore.has(given) && words.has(given);
  });
}

/** The one member the message is about, or undefined when none or several match. */
function findMember(state, input) {
  const list = findMembers(state, input);
  return list.length === 1 ? list[0] : undefined;
}

// ---- member questions: goals, fund, paid this month, next match ----

const monthOf = (now) => stamp(vnNow(now)).slice(0, 7);
const monthLabel = (key) => { const [y, m] = key.split('-'); return `tháng ${Number(m)}/${y}`; };
const openFundsOf = (state) => [fundView(state)];
const paidIn = (fund, month, id) => ((fund.payments || {})[month] || []).includes(id);
const signed = (n) => (n < 0 ? `-${money(-n)}` : money(n));

/** A member's personal fund account, same rule as the website: everything they paid in minus their share of the matches they played. */
function ledgerOf(rawState, id) {
  const state = migrate(rawState);
  const mine = state.deposits.filter((d) => d.memberId === id);
  const contributed = mine.reduce((sum, d) => sum + d.amount, 0);
  const months = new Set(mine.map((d) => d.month)).size;
  const played = state.matches.filter((m) => participants(m).includes(id));
  const spent = played.reduce((sum, m) => sum + share(m), 0);
  return { contributed, months, spent, played: played.length, balance: contributed - spent };
}

/** Members whose personal balance is under LOW_BALANCE (shown red on the website, reminded by the bot), lowest first. */
const LOW_BALANCE = 50000;
function lowBalanceMembers(rawState) {
  const state = migrate(rawState);
  return state.members
    .map((member) => ({ member, balance: ledgerOf(state, member.id).balance }))
    .filter((r) => r.balance < LOW_BALANCE)
    .sort((a, b) => a.balance - b.balance || a.member.name.localeCompare(b.member.name, 'vi'));
}

/** Top 5 (most money) or bottom 5 (least) of the fund, by personal balance. */
function rankBalances(state, which) {
  if (!state.members.length) return 'Chưa có thành viên nào trong danh sách nha.';
  const rows = state.members.map((m) => ({ m, balance: ledgerOf(state, m.id).balance }))
    .sort((a, b) => (which === 'high' ? b.balance - a.balance : a.balance - b.balance) || a.m.name.localeCompare(b.m.name, 'vi'));
  const top = rows.slice(0, 5);
  const medals = which === 'high' ? ['🥇', '🥈', '🥉', '4.', '5.'] : ['1.', '2.', '3.', '4.', '5.'];
  const sign = (n) => (n < 0 ? `-${money(-n)}` : money(n));
  const head = which === 'high' ? '🏆 QUỸ CAO NHẤT' : '📉 QUỸ THẤP NHẤT';
  return [
    `${head} (top ${top.length}/${rows.length} thành viên)`,
    ...top.map((r, i) => `${medals[i]} ${tagged(r.m)}: ${r.balance < LOW_BALANCE ? '🔴 ' : ''}${sign(r.balance)}`),
    which === 'high' ? 'Cảm ơn các nhà tài trợ của quỹ 🙌' : `Ai dưới ${money(LOW_BALANCE)} nhớ đóng quỹ nha 🙏`,
  ].join('\n');
}

// "tôi" and "tới" look the same once accents are gone, so "trận tới", "buổi tới"... must not count as "me".
const NEXT_WORD = /\b(tran|lich|buoi|ngay|tuan|thang|sap|den|vao|luc|sang|chieu|cuoi|ke|gan) toi\b/g;
// first person in every register: tôi / mình / em / tui / tao / tớ / t ("người ta" is someone else)
const selfRef = (input) => /\b(toi|minh|em|tui|tao|tau|to|t|ban than)\b/.test(input.replace(NEXT_WORD, ' ').replace(/\bnguoi ta\b/g, ' ')) || /\b(anh|chi|em) day\b/.test(input);
const SCORERS_RE = /\b(vua pha luoi|top ghi ban|ai ghi nhieu|ghi nhieu nhat|top scorers?|dan dau|bang xep hang|xep hang ghi ban|ai nhieu ban nhat|da hay nhat|da gioi nhat|xuat sac nhat|mvp|ai da hay|ai da gioi|ranking|top goals?|top ban thang|bxh|leaderboard|top assists?|top kien tao|xep hang kien tao)\b/;
const TOPICS = {
  goals: /\b(ban thang|ghi (duoc )?(bao nhieu |may )?ban|bao nhieu ban|may ban|so ban|da ghi|ghi ban)\b/,
  balance: /\b(con (du |lai )?(bao nhieu|may)|so du|du quy|con quy|no quy|tien quy|quy cua|tai khoan|dong (bao nhieu|may)|da dong (bao nhieu|may))\b/,
  paid: /\b(dong|nop)\b.*\b(chua|roi|khong|ko)\b|\bchua (dong|nop)\b|\bda (dong|nop)\b/,
  next: /\b(co (di|tham gia|da|ten)|di (khong|ko|k)|tham gia|diem danh|tran (toi|tiep theo|sap toi|ke tiep|nay)|toi nay|cuoi tuan)\b/,
  tier: /\b(tai sao|vi sao|sao lai|why)\b.*\b(hang|tier)\b|\b(hang|tier)\b.*\b(tai sao|vi sao)\b/,
  info: /\b(info|thong tin|chi tiet|ho so|the cau thu|profile|ra sao|the nao|nhu nao|thanh tich|chi so|so ao|ao so|dang cap|xep hang)\b/,
};
const topicsOf = (input) => Object.keys(TOPICS).filter((key) => TOPICS[key].test(input));

/** What a "member question" is about: { member | ambiguous | selfUnknown, topics } or null when it is not one. */
/** Who is talking: the member linked to the sender's Zalo id (lk zalo), else the one whose Zalo name or name equals the sender's display name. */
function senderOf(state, senderName, senderId) {
  const flat = (v) => norm(v).replace(/ /g, '');
  if (senderId) {
    const byId = state.members.find((m) => m.zaloId && m.zaloId === senderId);
    if (byId) return byId;
  }
  if (!senderName) return undefined;
  const linked = state.members.filter((m) => m.zaloName && flat(m.zaloName) === flat(senderName));
  return linked.length === 1 ? linked[0] : findMember(state, norm(senderName));
}

function memberQuery(state, input, senderName, senderId) {
  if (/\b(du doan|doan)\b/.test(input)) return null;
  const topics = topicsOf(input);
  if (!topics.length) return null;
  const found = findMembers(state, input);
  if (found.length === 1) return { member: found[0], topics };
  if (found.length > 1) return { ambiguous: found, topics };
  if (selfRef(input)) {
    const me = senderOf(state, senderName, senderId);
    // Only treat "I ..." as a member question when it clearly asks about goals, fund or attendance.
    if (topics.length === 1 && topics[0] === 'next') return null; // "tôi có đi không" has its own answer below
    if (me) return { member: me, topics, self: true };
    if (topics.some((t) => t !== 'info')) return { selfUnknown: true, topics };
  }
  // "thông tin" / "info" / "hồ sơ" alone: show the sender's own, when we know who they are
  const own = senderOf(state, senderName, senderId);
  if (own && topics.length === 1 && topics[0] === 'info' && input.split(' ').length <= 3) return { member: own, topics, self: true };
  return null;
}

/** Goals, assists and MVP awards: the member's hand-entered base plus what every match adds (same as the site's totals). */
function careerOf(state, member) {
  let goals = member.goals || 0;
  let assists = member.assists || 0;
  let mvps = 0;
  for (const m of state.matches || []) {
    const st = (m.stats || {})[member.id];
    if (st) { goals += st.g || 0; assists += st.a || 0; }
    if (m.mvp === member.id) mvps += 1;
  }
  return { goals, assists, mvps };
}

function memberAnswer(state, query, now, senderName) {
  if (query.ambiguous) {
    return `Có ${query.ambiguous.length} bạn trùng tên: ${query.ambiguous.map((m) => m.name).join(', ')}. Bạn ghi rõ họ tên giúp mình nha 🙏`;
  }
  if (query.selfUnknown) {
    return `Mình chưa nhận ra bạn trong danh sách thành viên (tên Zalo “${senderName || '?'}” khác tên trên web). Bạn hỏi kiểu “Hùng đóng quỹ chưa” để mình tra theo tên nha.`;
  }
  const { member, topics } = query;
  const all = topics.includes('info') || topics.includes('tier');
  const want = (t) => all || topics.includes(t);
  const lines = [`👤 ${member.name}${member.number != null ? ` — áo số ${member.number}` : ''}`];

  if (all) {
    const tier = ({ 5: 'S · Xuất sắc', 4: 'A · Khá', 3: 'B · Trung bình', 2: 'C · Đang lên', 1: 'D · Mới chơi' })[member.tier];
    if (tier) lines.push(`🎖️ Hạng ${tier}`);
    if (heldTitle(member)) lines.push(`🏅 Danh hiệu: ${titleCase(heldTitle(member).text)}`);
    if (topics.includes('tier')) lines.push('ℹ️ Hạng do admin đội chấm tay theo trình độ (S/A/B/C/D), không tự tính từ số bàn. Muốn đổi thì nhờ admin sửa trong hồ sơ thành viên.');
  }
  if (want('goals')) {
    const goalsOf = (m) => careerOf(state, m).goals;
    const rank = [...state.members].filter((m) => goalsOf(m) > 0).sort((a, b) => goalsOf(b) - goalsOf(a)).findIndex((m) => m.id === member.id);
    lines.push(`⚽ ${goalsOf(member)} bàn thắng${rank >= 0 ? ` (hạng ${rank + 1} vua phá lưới)` : ''}`);
  }
  if (all) {
    const c = careerOf(state, member);
    lines.push(`🅰️ ${c.assists} kiến tạo${c.mvps ? ` · 👑 ${c.mvps} lần MVP` : ''}`);
    lines.push(`🏟️ Đã tham gia ${ledgerOf(state, member.id).played} buổi đá`);
  }

  if (want('paid') || want('balance')) {
    const month = monthOf(now);
    const open = openFundsOf(state);
    if (want('paid') || all) {
      if (open.length) {
        for (const f of open) lines.push(`${paidIn(f, month, member.id) ? '✅ Đã đóng' : '⏳ Chưa đóng'} ${f.name} — ${monthLabel(month)} (${money(f.fee)})`);
      } else {
        lines.push('💰 Hiện chưa có quỹ nào đang mở.');
      }
    }
    if (want('balance')) {
      const l = ledgerOf(state, member.id);
      lines.push(`💰 Quỹ cá nhân: ${l.balance < 0 ? 'đang âm ' : 'còn '}${signed(Math.abs(l.balance))}`);
      lines.push(`   (đã đóng ${money(l.contributed)} / ${l.months} tháng, đã dùng ${money(l.spent)} cho ${l.played} buổi)`);
    }
  }
  if (want('next')) {
    const m = first(split(state, now).upcoming);
    if (!m) lines.push('📅 Hiện chưa có trận sắp tới.');
    else lines.push(`${participants(m).includes(member.id) ? '✅ Có tên trong' : '⏳ Chưa có tên trong'} danh sách trận ${whenText(m.date)} (${countdown(m.date, now)})${m.location ? ` — ${m.location}` : ''}`);
  }
  return lines.join('\n');
}

const knownVenues = (state) => [
  ...PRESET_VENUES,
  ...(state.venues || []),
  ...state.matches.map((m) => ({ name: m.location, address: m.address, mapUrl: m.mapUrl })),
].filter((v) => v.name);

/** A venue whose name (without the leading "Sân bóng") appears in the message. */
const findVenue = (state, input) => knownVenues(state).find((v) => {
  const n = norm(v.name).replace(/^san (bong )?/, '');
  return n.length >= 3 && input.includes(n);
});

// ---- intents; each returns text, or null when it does not apply ----

/** The member a question is about: shirt number ("David số 30") first, else the one member named. */
function memberOf(state, input, who = {}) {
  const num = /\bso (\d{1,3})\b/.exec(input);
  const named = (num && state.members.find((m) => String(m.number) === num[1])) || findMember(state, input);
  // "trận gần nhất tôi ghi mấy bàn": no name, so it is the sender's own
  return named || (selfRef(input) ? senderOf(state, who.senderName, who.senderId) : undefined);
}

const LAST_MATCH = /\b(tran|da|buoi|lan) (gan nhat|vua roi|vua qua|vua xong|gan day|truoc|cuoi|moi nhat)\b/;

/** Latest match the member played in; one that already has a score or stats counts even before it is 3 hours old. */
function lastMatchOf(state, me, now) {
  const limit = stamp(new Date(vnNow(now).getTime() - 3 * 3600 * 1000));
  return [...state.matches]
    .filter((x) => participants(x).includes(me.id) && (x.date < limit || x.score || Object.keys(x.stats || {}).length))
    .sort((x, y) => y.date.localeCompare(x.date))[0];
}

/** Zalo gives bots no real @mention, so a linked member is written as "Name (@zalo name)" in reminders. */
const tagged = (m) => (m.zaloName && norm(m.zaloName) !== norm(m.name) ? `${m.name} (@${m.zaloName})` : m.zaloName ? `@${m.zaloName}` : m.name);

/** "12-13" seen from team index 0|1: how that team did, '' when there is no score or no team. */
function parseTeamScore(score, team) {
  const m = /(\d+)\s*[-–:]\s*(\d+)/.exec(String(score || ''));
  if (!m || team < 0 || team > 1) return '';
  const mine = Number(m[1 + team]);
  const theirs = Number(m[2 - team]);
  return mine === theirs ? 'hòa' : mine > theirs ? 'đội bạn thắng' : 'đội bạn thua';
}

/** "tôi là ai", "biết tôi là ai không", "tên tôi là gì" */
const WHO_AM_I = /\b(toi|minh|em|tui|tao|tau|to|t) (la ai|ten gi|ten la gi|la thanh vien nao|la cau thu nao)\b|\b(biet|nho|nhan ra|nhan duoc) (toi|minh|em|tui|tao|tau)\b.*\b(la ai|khong|ko|chua)\b|\bten (toi|minh|em|tui|tao) la gi\b/;

const titleCase = (t) => String(t).replace(/(^|\s)\S/g, (c) => c.toUpperCase()).replace(/\bGprs\b/g, 'GPRS');
/** A member gets a title only once this many different people have voted for them (one vote each); then the title with most votes is theirs. */
const TITLE_MIN_VOTES = 10;
const votersOf = (m) => (m.titles || []).reduce((n, t) => n + t.votes.length, 0);
const heldTitle = (m) => (votersOf(m) >= TITLE_MIN_VOTES ? rankedTitles(m)[0] : undefined);
const rankedTitles = (m) => [...(m.titles || [])].filter((t) => t.votes.length).sort((a, b) => b.votes.length - a.votes.length);
/** A title someone asked about ("ai là vua tốc độ") when it appears in the question. */
const askedTitle = (state, input) => state.members.flatMap((m) => rankedTitles(m)).map((t) => t.text).find((t) => input.includes(norm(t)));

/** What a titles question is about: a title ("ai là vua tốc độ"), one member ("của tôi", "của Kane"), or everyone. */
function titlesTarget(state, input, who = {}) {
  const asked = askedTitle(state, input);
  if (asked) return { kind: 'title', text: asked };
  const me = memberOf(state, input, who);
  return me ? { kind: 'member', id: me.id } : { kind: 'all' };
}

/** { heading, sub, rows: [{ label, note, n }], empty } for the text answer and the picture alike. */
function titlesView(state, target) {
  const bye = 'Vào web, mở thẻ thành viên, tab Danh hiệu để bầu nha.';
  if (target.kind === 'title') {
    const rows = state.members.map((m) => ({ m, n: ((m.titles || []).find((t) => t.text === target.text) || { votes: [] }).votes.length })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 10)
      .map((x) => ({ label: tagged(x.m), note: `${votersOf(x.m)}/${TITLE_MIN_VOTES} người bầu`, n: x.n, held: Boolean(heldTitle(x.m) && heldTitle(x.m).text === target.text) }));
    return { heading: titleCase(target.text), sub: `Cần ${TITLE_MIN_VOTES} người bầu cho một thành viên`, rows, empty: `Chưa ai được bầu ${titleCase(target.text)} 😄 ${bye}` };
  }
  if (target.kind === 'member') {
    const me = state.members.find((m) => m.id === target.id);
    return { heading: me.name, sub: `${votersOf(me)}/${TITLE_MIN_VOTES} người đã bầu`, rows: rankedTitles(me).slice(0, 10).map((t, i) => ({ label: titleCase(t.text), note: '', n: t.votes.length, held: i === 0 && votersOf(me) >= TITLE_MIN_VOTES })), empty: `${me.name} chưa có ai bầu danh hiệu nào 😄 ${bye}` };
  }
  // everyone: the title they hold (10+ people voted) or the one leading for now, and how many people voted for them
  const rows = state.members.map((m) => {
    const lead = rankedTitles(m)[0];
    const n = votersOf(m);
    return { m, lead, n, held: Boolean(lead) && n >= TITLE_MIN_VOTES };
  }).sort((a, b) => (b.held - a.held) || (b.n - a.n) || a.m.name.localeCompare(b.m.name, 'vi')).slice(0, 25)
    .map((x) => ({
      label: x.m.name,
      note: x.lead ? `${titleCase(x.lead.text)}${x.held ? '' : ' (dự kiến)'}` : 'Chưa có ai bầu',
      n: x.n, unit: `/${TITLE_MIN_VOTES}`, held: x.held,
    }));
  const any = state.members.some((m) => votersOf(m) > 0);
  return { heading: 'Cả đội', sub: 'Ai cầm danh hiệu gì, đã có bao nhiêu người bầu', flat: true, rows: any ? rows : [], empty: `Chưa ai được bầu danh hiệu nào 😄 ${bye}` };
}

/** Picture URL for a titles question, '' when it is not one or nobody has votes to draw. */
function titlesPhoto(raw, state, senderName, senderId) {
  const input = norm(raw);
  if (!state || !Array.isArray(state.members) || !(/\b(danh hieu|biet danh)\b/.test(input) || (/\b(ai|nguoi nao|thang nao)\b/.test(input) && askedTitle(state, input)))) return '';
  const target = titlesTarget({ ...state, funds: state.funds || [] }, input, { senderName, senderId });
  if (!titlesView(state, target).rows.length) return '';
  // one member: their player card (it carries the title); otherwise the ranking poster
  if (target.kind === 'member') return `/api/member-card?m=${encodeURIComponent(target.id)}`;
  return `/api/result?titles=${target.kind === 'title' ? `t&q=${encodeURIComponent(target.text)}` : 'all'}`;
}

/** "8 là ai", "áo số 8 là ai", "ai mặc áo số 8": the shirt number asked about, '' when it is not that question. */
function shirtAsked(input) {
  const t = input.trim().replace(/\s+/g, ' ');
  const m = /^(?:(?:ao|so|ao so|cau thu|thang|ban|em|anh)\s+)?(?:so\s+)?(\d{1,3})\s+(?:la|la thanh vien|la cau thu|la thang)\s+(?:ai|nao|ai vay|ai the|ai ha|ai z|thang nao)\s*\??$/.exec(t)
    || /^(?:ai|thang nao|ban nao|cau thu nao)\s+(?:dang\s+)?(?:mac|deo|co|giu|choi)\s+(?:ao\s+)?(?:so\s+)?(\d{1,3})\s*(?:vay|the|ha|z)?\s*\??$/.exec(t)
    || /^(?:ao\s+)?so\s+(\d{1,3})\s+(?:cua ai|ai|la ai)\s*\??$/.exec(t);
  return m ? m[1] : '';
}
const shirtOwners = (state, input) => { const n = shirtAsked(input); return n ? { n, owners: state.members.filter((m) => String(m.number) === n) } : null; };

const INTENTS = [
  {
    id: 'whoShirt',
    test: (i) => Boolean(shirtAsked(i)),
    run: ({ state, input }) => {
      const { n, owners } = shirtOwners(state, input);
      if (!owners.length) return `Chưa có ai mặc áo số ${n} nha 🤔`;
      if (owners.length > 1) return `Áo số ${n} có ${owners.length} người: ${owners.map((m) => m.name).join(', ')}.`;
      const m = owners[0];
      const tier = ({ 5: 'S', 4: 'A', 3: 'B', 2: 'C', 1: 'D' })[m.tier];
      return `Áo số ${n} là ${m.name}${tier ? `, hạng ${tier}` : ''} 😎`;
    },
  },
  {
    id: 'whoAmI',
    test: (i) => has(i, WHO_AM_I),
    run: ({ state, senderName, senderId }) => {
      const me = senderOf(state, senderName, senderId);
      if (!me) return `Mình chưa nhận ra bạn 🤔 Tên Zalo của bạn là “${senderName || '?'}”. Gõ “liên kết tài khoản tôi” hoặc “tôi là <tên>” để mình nhớ nha.`;
      const tier = ({ 5: 'S', 4: 'A', 3: 'B', 2: 'C', 1: 'D' })[me.tier];
      return `Bạn là ${me.name}${me.number != null ? `, áo số ${me.number}` : ''}${tier ? `, hạng ${tier}` : ''} 😎 Tên Zalo “${senderName || me.zaloName || '?'}”${me.zaloId ? ' đã liên kết' : ' khớp tên trên web'}. Hỏi “thông tin của tôi” để xem chi tiết nha.`;
    },
  },
  {
    id: 'titles',
    test: (i, ctx) => has(i, /\b(danh hieu|biet danh)\b/) || Boolean(has(i, /\b(ai|nguoi nao|thang nao)\b/) && askedTitle(ctx.state, i)),
    run: ({ state, input, senderName, senderId }) => {
      const v = titlesView(state, titlesTarget(state, input, { senderName, senderId }));
      if (!v.rows.length) return v.empty;
      if (v.flat) return `🏅 Danh hiệu cả đội (đủ ${TITLE_MIN_VOTES} người bầu mới chính thức):\n${v.rows.map((r) => `${r.held ? '👑' : '•'} ${r.label}: ${r.note}${r.n ? ` — ${r.n}/${TITLE_MIN_VOTES} người bầu` : ''}`).join('\n')}`;
      return `🏅 ${v.heading}:\n${v.rows.map((r, i) => `${r.held ? '👑' : `${i + 1}.`} ${r.label}${r.note ? ` (${r.note})` : ''} — ${r.n} phiếu`).join('\n')}`;
    },
  },
  {
    // "số dư quỹ của tất cả thành viên", "list số dư", "balance cả nhóm": everyone's personal fund account
    id: 'allBalances',
    test: (i) => !has(i, /\b(chua|can|het|am|thap|it|thieu|no|cao|nhieu|nhat)\b/) && (
      (has(i, /\b(so du|balance|tien quy|quy ca nhan|tai khoan quy|quy cua)\b/)
        && has(i, /\b(tat ca|ca nhom|ca doi|moi nguoi|moi thanh vien|cac thanh vien|thanh vien|danh sach|list|toan bo|tung nguoi)\b/))
      // "list quỹ", "danh sách quỹ", "ds quỹ", "liệt kê quỹ"
      || has(i, /\b(list|danh sach|ds|liet ke|xem)( ca)? (quy|tien quy|so du)( ca nhom| thanh vien)?\b/)),
    run: ({ state, websiteUrl }) => {
      if (!state.members.length) return 'Chưa có thành viên nào trong danh sách nha.';
      const rows = state.members
        .map((m) => ({ m, l: ledgerOf(state, m.id) }))
        .sort((a, b) => b.l.balance - a.l.balance || a.m.name.localeCompare(b.m.name, 'vi'));
      const total = rows.reduce((sum, r) => sum + r.l.balance, 0);
      const debt = rows.filter((r) => r.l.balance < 0);
      const head = `💰 SỐ DƯ QUỸ CÁ NHÂN — ${rows.length} thành viên`;
      const foot = [
        `Tổng số dư: ${signed(total)}${debt.length ? ` · ${debt.length} người đang âm` : ''}`,
        '(Số dư = đã đóng quỹ − phần chi cho các buổi đã đá)',
      ];
      // one Zalo message holds about 2000 characters: keep it under, say how many are left out
      const LIMIT = 1700;
      const lines = [];
      let used = head.length + foot.join('\n').length + 80;
      for (const [i, r] of rows.entries()) {
        const line = `${i + 1}. ${r.m.name}: ${r.l.balance < 0 ? '🔴 ' : ''}${signed(r.l.balance)}`;
        if (used + line.length + 1 > LIMIT) break;
        lines.push(line);
        used += line.length + 1;
      }
      const hidden = rows.length - lines.length;
      if (hidden > 0) lines.push(`…và ${hidden} người nữa${websiteUrl ? ` — xem đủ ở ${websiteUrl}` : ''}`);
      return [head, ...lines, ...foot].join('\n');
    },
  },
  {
    // "số người chưa đóng", "bao nhiêu người cần đóng quỹ": only the numbers (names are in "ai cần đóng quỹ")
    id: 'unpaidCount',
    test: (i) => has(i, /\b(so nguoi|bao nhieu nguoi|may nguoi|co may nguoi|so luong nguoi|bao nhieu ban|may ban)\b/)
      && has(i, /\b(chua (dong|nop)|can (dong|nop)|phai (dong|nop)|thieu quy|no quy|duoi 50k|can quy)\b/),
    run: ({ state, now }) => {
      const total = state.members.length;
      if (!total) return 'Chưa có thành viên nào trong danh sách nha.';
      const low = lowBalanceMembers(state);
      const month = monthOf(now);
      const paidNow = state.members.filter((m) => paidIn(fundView(state), month, m.id)).length;
      return [
        `🔴 ${low.length}/${total} người chưa đóng (quỹ dưới ${money(LOW_BALANCE)})`,
        `✅ ${total - low.length}/${total} người quỹ còn từ ${money(LOW_BALANCE)} trở lên`,
        `🗓️ ${monthLabel(month)}: ${paidNow}/${total} người đã đóng`,
        low.length ? '(Hỏi “ai cần đóng quỹ” để xem tên từng người nha.)' : 'Cả nhóm đang ổn 🎉',
      ].join('\n');
    },
  },
  {
    // "ai có quỹ cao nhất", "ai nhiều tiền quỹ nhất", "top quỹ": the members with the most money in the fund
    id: 'topBalance',
    test: (i) => has(i, /\b(quy|so du|balance|tien quy|tien)\b/) && has(i, /\b(cao|nhieu|lon|giau)( tien| quy| so du| balance)* nhat\b|\bdung dau\b|\btop\b/)
      && !has(i, /\b(ban|goals?|assists?|kien tao|san|tran)\b/),
    run: ({ state }) => rankBalances(state, 'high'),
  },
  {
    // "ai có quỹ thấp nhất", "ai ít quỹ nhất": the members with the least
    id: 'bottomBalance',
    test: (i) => has(i, /\b(quy|so du|balance|tien quy|tien)\b/) && has(i, /\b(thap|it|thieu|nho|ngheo)( tien| quy| so du| balance)* nhat\b|\bcuoi bang\b/)
      && !has(i, /\b(ban|goals?|assists?|kien tao|san|tran)\b/),
    run: ({ state }) => rankBalances(state, 'low'),
  },
  {
    id: 'lowBalance',
    test: (i) => has(i, /\b(can|het|am|thap|it|thieu) (balance|so du)\b|\b(balance|so du) (can|am|thap|it|het)\b|\bai (can|het|phai|nen|sap) (dong |nop )?(tien|quy)\b|\b(ai|nhung ai|danh sach) (can|phai|nen) (dong|nop)\b|\b(ai|con ai) (chua|con thieu|no) (dong |nop )?(quy|tien)?\b|\bchua (dong|nop) (quy|tien)\b|\b(ai thieu quy|thieu quy|no quy)\b|\bcan (dong|nop) quy\b/),
    run: ({ state }) => {
      const rows = lowBalanceMembers(state);
      if (!rows.length) return `Không ai dưới ${money(LOW_BALANCE)} cả, cả nhóm còn dư quỹ 🎉`;
      return [
        `💸 CẠN BALANCE (dưới ${money(LOW_BALANCE)}) — ${rows.length} người cần đóng quỹ`,
        ...rows.slice(0, 40).map((r, i) => `${i + 1}. ${tagged(r.member)}: ${r.balance < 0 ? `nợ ${money(-r.balance)}` : `còn ${money(r.balance)}`}`),
        `Đóng tối thiểu ${money(state.fundFee ?? fundView(state).fee)} 1 lần. Anh em nhớ đóng nha 🙏`,
      ].join('\n');
    },
  },
  {
    id: 'memberLastMatch',
    test: (i, ctx) => has(i, LAST_MATCH) && Boolean(memberOf(ctx.state, i, ctx)),
    run: ({ state, input, now, senderName, senderId }) => {
      const me = memberOf(state, input, { senderName, senderId });
      const m = lastMatchOf(state, me, now);
      if (!m) return `${me.name} chưa có trận nào đã đá trên website nha 🙌`;
      const team = (m.teams || []).findIndex((ids) => ids.includes(me.id));
      const st = (m.stats || {})[me.id] || {};
      const result = parseTeamScore(m.score, team);
      return [
        `⚽ ${me.name}${me.number != null ? ` (số ${me.number})` : ''} — trận gần nhất: ${whenText(m.date)}`,
        m.location ? `🏟️ ${m.location}` : null,
        team >= 0 ? `👕 Đội ${team + 1}` : null,
        m.score ? `🔢 Tỉ số: ${m.score}${result ? ` (${result})` : ''}` : null,
        `🥅 ${st.g || 0} bàn · 🅰️ ${st.a || 0} kiến tạo${m.mvp === me.id ? ' · 👑 MVP trận này' : ''}`,
      ].filter(Boolean).join('\n');
    },
  },
  {
    id: 'memberDetail',
    test: (i, ctx) => Boolean(memberQuery(ctx.state, i, ctx.senderName, ctx.senderId)),
    run: ({ state, input, now, senderName, senderId }) => memberAnswer(state, memberQuery(state, input, senderName, senderId), now, senderName),
  },
  {
    id: 'today',
    test: (i) => has(i, /\b(hom nay|toi nay|sang nay|chieu nay)\b.*\b(co )?(da|tran|keo)\b/) && has(i, /\b(khong|ko|k|chua|hong)\b/),
    run: ({ state, now }) => {
      const today = stamp(vnNow(now)).slice(0, 10);
      const list = split(state, now).upcoming.concat(split(state, now).past).filter((m) => m.date.startsWith(today));
      if (!list.length) return 'Hôm nay chưa có lịch đá nào trên website nha 🙌';
      return `Có đá hôm nay nè ⚽\n${list.map((m) => describeMatch(state, m, now, false)).join('\n\n')}`;
    },
  },
  {
    id: 'tomorrow',
    test: (i) => has(i, /\b(ngay mai|mai)\b.*\b(co )?(da|tran|keo)\b/) && has(i, /\b(khong|ko|k|chua|hong)\b/),
    run: ({ state, now }) => {
      const t = stamp(new Date(vnNow(now).getTime() + 86400000)).slice(0, 10);
      const list = state.matches.filter((m) => m.date.startsWith(t)).sort((a, b) => a.date.localeCompare(b.date));
      if (!list.length) return 'Ngày mai chưa có lịch đá nào trên website nha 🙌';
      return `Ngày mai có đá nè ⚽\n${list.map((m) => describeMatch(state, m, now, false)).join('\n\n')}`;
    },
  },
  {
    id: 'cost',
    test: (i) => has(i, /\b(tien san|chi phi|tien nuoc|chia tien|moi nguoi (dong|chiu|nop)|dong bao nhieu|het bao nhieu tien|ton bao nhieu)\b/),
    run: ({ state, now }) => {
      const m = first(split(state, now).upcoming);
      const target = m && costTotal(m) ? m : first(split(state, now).past.filter((p) => costTotal(p)));
      if (!target) return 'Chưa có khoản chi phí nào được nhập cho các trận. Admin nhập ở phần “Chi phí buổi đá” của trận nha 💸';
      const n = participants(target).length;
      return [
        `💸 Chi phí trận ${whenText(target.date)}:`,
        ...(target.costs || []).map((c) => `• ${c.note || 'Khoản chi'}: ${money(c.amount)}`),
        `Tổng: ${money(costTotal(target))}`,
        n ? `Chia đều ${n} người: ${money(share(target))}/người` : 'Chưa có ai điểm danh nên chưa chia được.',
      ].join('\n');
    },
  },
  {
    id: 'me',
    test: (i) => has(i, /\b(toi|minh|em|anh|chi|tui|tao|tau|to|t)\b.*\b(co|da|chua)\b.*\b(di|tham gia|diem danh|trong danh sach|ten)\b/) || has(i, /\bco ten (toi|minh|em|tui|tao|tau|to)\b/),
    run: ({ state, now, senderName, senderId }) => {
      const m = first(split(state, now).upcoming);
      if (!m) return 'Hiện chưa có trận sắp tới để mình kiểm tra nha 🙌';
      const me = senderOf(state, senderName, senderId);
      if (!me) return `Mình chưa nhận ra bạn trong danh sách thành viên (tên Zalo “${senderName || '?'}” khác tên trên web). Bạn hỏi kiểu “Hùng có đi đá không” để mình tra theo tên nha.`;
      const going = participants(m).includes(me.id);
      return going ? `✅ ${me.name} đã có tên trong danh sách trận ${whenText(m.date)} rồi nè!` : `⏳ ${me.name} chưa có tên trong danh sách trận ${whenText(m.date)}. Nhờ admin điểm danh giúp nha!`;
    },
  },
  {
    id: 'memberStat',
    test: (i, ctx) => !has(i, /\b(du doan|doan)\b/) && has(i, /\b(ban|ghi|so ao|ao so|dang cap|xep hang|hang|bao nhieu|di da|co di)\b/) && Boolean(findMember(ctx.state, i)),
    run: ({ state, input, now }) => {
      const mem = findMember(state, input);
      const played = state.matches.filter((m) => participants(m).includes(mem.id)).length;
      const m = first(split(state, now).upcoming);
      const going = m ? participants(m).includes(mem.id) : null;
      return [
        `👤 ${mem.name}${mem.number != null ? ` — áo số ${mem.number}` : ''}`,
        `⚽ ${mem.goals || 0} bàn thắng`,
        `🏟️ Đã tham gia ${played} buổi đá`,
        going === null ? null : (going ? '✅ Có trong danh sách trận sắp tới' : '⏳ Chưa có trong danh sách trận sắp tới'),
      ].filter(Boolean).join('\n');
    },
  },
  {
    id: 'scorers',
    test: (i) => has(i, SCORERS_RE),
    run: ({ state, input }) => {
      // goals and assists count the hand-entered base plus every match, like the site
      const assists = /\b(assists?|kien tao)\b/.test(input);
      const value = (m) => (assists ? careerOf(state, m).assists : careerOf(state, m).goals);
      const top = [...state.members].filter((m) => value(m) > 0).sort((a, b) => value(b) - value(a) || a.name.localeCompare(b.name, 'vi')).slice(0, 10);
      if (!top.length) return `Chưa ai có ${assists ? 'kiến tạo' : 'bàn thắng'} trên bảng xếp hạng cả 😄 Admin cập nhật số liệu trận hoặc chi tiết thành viên nha.`;
      const medals = ['🥇', '🥈', '🥉'];
      return `${assists ? '🅰️ TOP KIẾN TẠO' : '🏆 TOP GHI BÀN'}\n${top.map((m, i) => `${medals[i] || `${i + 1}.`} ${m.name} — ${value(m)} ${assists ? 'kiến tạo' : 'bàn'}`).join('\n')}`;
    },
  },
  {
    id: 'attendance',
    test: (i) => has(i, /\b(ai di da|ai tham gia|ai di|danh sach (di|tham gia|diem danh)|bao nhieu nguoi|may nguoi|diem danh|du nguoi|thieu nguoi|co may nguoi)\b/),
    run: ({ state, now }) => {
      const m = first(split(state, now).upcoming);
      if (!m) return 'Hiện chưa có trận sắp tới nên chưa có danh sách nha 🙌';
      const names = participants(m).map((id) => nameOf(state, id)).filter(Boolean);
      if (!names.length) return `Trận ${whenText(m.date)} chưa có ai điểm danh. Vào website để chọn người tham gia nha ✅`;
      return `✅ ĐIỂM DANH ${whenText(m.date)}\n${names.length} người: ${names.join(', ')}\n${names.length >= 10 ? 'Đủ quân số rồi, ra sân thôi! ⚽' : `Hiện ${names.length} người, ai đi thêm báo admin nha.`}`;
    },
  },
  {
    id: 'lastResult',
    test: (i) => !has(i, /\b(du doan|doan|ngay mai|tran toi|sap toi)\b/) && has(i, /\b(tran (vua|truoc|gan day|hom qua|vua roi|cuoi)|ket qua|ti so|ty so|ai thang|thang thua|vua da|da xong)\b/),
    run: ({ state, now }) => {
      const m = first(split(state, now).past);
      if (!m) return 'Chưa có trận nào đã đá trên website nha 🙌';
      return [
        `⚽ TRẬN GẦN NHẤT: ${whenText(m.date)}`,
        m.location ? `🏟️ ${m.location}` : null,
        m.score ? `🔢 Tỉ số: ${m.score}` : (m.goalLog && m.goalLog.length ? '🔢 Chưa có tỉ số (chia đội để tính từ các bàn đã ghi nha)' : '🔢 Chưa có tỉ số (ghi bàn bằng /g 4>6 trong lúc đá nha)'),
        `👥 ${participants(m).length} người tham gia`,
      ].filter(Boolean).join('\n');
    },
  },
  {
    id: 'upcomingList',
    test: (i) => has(i, /\b(cac tran|nhung tran|tuan nay|tuan sau|danh sach tran|may tran|lich tuan|thang nay|con tran nao|co tran nao)\b/),
    run: ({ state, now }) => {
      const list = split(state, now).upcoming.slice(0, 5);
      if (!list.length) return 'Chưa có trận nào sắp tới trên lịch. Tạo lịch mới ở tab “Lịch đá” nha 📅';
      return `📅 CÁC TRẬN SẮP TỚI\n${list.map((m, i) => `${i + 1}. ${matchLine(m)}`).join('\n')}`;
    },
  },
  {
    id: 'nextMatch',
    test: (i) => !has(i, /\b(du doan|du toan|doan|tien tri)\b/) && has(i, /\b(tran (toi|sap toi|ke tiep|tiep theo|gan nhat|sap da)|lich (toi|sap toi|da|tiep theo)|bao gio da|khi nao da|da luc may gio|may gio da|buoi toi|con bao lau|con may ngay|sap da|da o dau|da san nao|lich da)\b/),
    run: ({ state, now }) => {
      const m = first(split(state, now).upcoming);
      if (!m) return 'Hiện chưa có trận nào sắp tới trên lịch 🙌 Bạn tạo lịch mới ở tab “Lịch đá” nha.';
      return `⚽ TRẬN SẮP TỚI\n${describeMatch(state, m, now)}`;
    },
  },
  {
    id: 'venue',
    test: (i, ctx) => has(i, /\b(san|dia chi|map|ban do|chi duong|duong di)\b/) || (has(i, /\b(o dau|nam o dau|dia diem)\b/) && Boolean(findVenue(ctx.state, i))),
    run: ({ state, input, now }) => {
      const known = knownVenues(state);
      const hit = findVenue(state, input);
      if (hit) return [`🏟️ ${hit.name}`, hit.address ? `📍 ${hit.address}` : null, hit.mapUrl ? `🗺️ ${hit.mapUrl}` : null].filter(Boolean).join('\n');
      if (has(input, /\b(danh sach san|cac san|san quen|co nhung san|san nao)\b/) && !has(input, /\b(tran|da san nao|san nao da)\b/)) {
        const names = [...new Set(known.map((v) => v.name))].slice(0, 8);
        return `🏟️ CÁC SÂN NHÓM HAY ĐÁ\n${names.map((n) => `• ${n}`).join('\n')}\nHỏi “Hoàng Kim ở đâu” để mình gửi địa chỉ và bản đồ nha.`;
      }
      const m = first(split(state, now).upcoming);
      return m ? `🏟️ Trận sắp tới đá ở ${m.location || 'chưa có sân'}${m.address ? `\n📍 ${m.address}` : ''}${m.mapUrl ? `\n🗺️ ${m.mapUrl}` : ''}` : null;
    },
  },
  {
    id: 'video',
    test: (i) => has(i, /\b(video|clip|highlight|xem lai|youtube|quay lai)\b/),
    run: ({ state }) => {
      const list = [...(state.videos || [])].sort((a, b) => b.date.localeCompare(a.date));
      if (!list.length) return 'Chưa có video nào được lưu trong tab “Video” nha 🎬';
      const v = list[0];
      return `🎬 VIDEO MỚI NHẤT\n${v.title} (${v.date.split('-').reverse().join('/')})${v.venueName ? ` — ${v.venueName}` : ''}\n${(v.links || []).slice(0, 3).join('\n') || 'Chưa có link'}`;
    },
  },
  {
    id: 'members',
    test: (i) => has(i, /\b(bao nhieu thanh vien|may thanh vien|so luong thanh vien|co ai trong nhom|danh sach thanh vien|nhom co may)\b/),
    run: ({ state }) => `👥 Nhóm hiện có ${state.members.length} thành viên${state.members.length ? `: ${state.members.slice(0, 25).map((m) => m.name).join(', ')}${state.members.length > 25 ? '…' : ''}` : '.'}`,
  },
  {
    id: 'summary',
    test: (i) => has(i, /\b(tong ket|thong ke|tong quan|bao cao|tinh hinh)\b/),
    run: ({ state, now }) => {
      const { upcoming, past } = split(state, now);
      const top = [...state.members].map((m) => ({ name: m.name, goals: careerOf(state, m).goals })).sort((a, b) => b.goals - a.goals)[0];
      return [
        '📊 TỔNG QUAN NHÓM',
        `👥 ${state.members.length} thành viên`,
        `⚽ ${past.length} trận đã đá, ${upcoming.length} trận sắp tới`,
        top && top.goals > 0 ? `🏆 Vua phá lưới: ${top.name} (${top.goals} bàn)` : null,
      ].filter(Boolean).join('\n');
    },
  },
];

/**
 * @param {string} raw message text with the mention already removed
 * @param {object} state saved app state
 * @param {{now?: number, senderName?: string, websiteUrl?: string}} options
 * @returns {string|null}
 */
function dataReply(raw, state, options = {}) {
  if (!state || !Array.isArray(state.matches) || !Array.isArray(state.members)) return null;
  const input = norm(raw);
  if (!input) return null;
  const ctx = {
    state: { ...state, funds: [fundView(state)], videos: state.videos || [], venues: state.venues || [] },
    input,
    now: options.now || Date.now(),
    senderName: options.senderName || '',
    senderId: options.senderId || '',
    websiteUrl: options.websiteUrl || '',
  };
  for (const intent of INTENTS) {
    if (!intent.test(input, ctx)) continue;
    const text = intent.run(ctx);
    if (text) return text;
  }
  return null;
}

/** Picture to send with a "thông tin <tên>" answer: the member's card (/api/member-card), else ''. */
function lastMatchPhoto(raw, state, senderName, senderId, now = Date.now()) {
  const input = norm(raw);
  if (!state || !Array.isArray(state.members) || !Array.isArray(state.matches) || !LAST_MATCH.test(input)) return '';
  const me = memberOf({ ...state, funds: state.funds || [] }, input, { senderName, senderId });
  const m = me && lastMatchOf(state, me, now);
  return m ? `/api/result?m=${encodeURIComponent(m.id)}` : '';
}

function memberPhoto(raw, state, senderName, senderId) {
  if (!state || !Array.isArray(state.members)) return '';
  if (WHO_AM_I.test(norm(raw))) { const me = senderOf(state, senderName, senderId); return me ? `/api/member-card?m=${encodeURIComponent(me.id)}` : ''; }
  const q = memberQuery({ ...state, funds: state.funds || [] }, norm(raw), senderName, senderId);
  return q && q.member && (q.topics.includes('info') || q.topics.includes('tier')) ? `/api/member-card?m=${encodeURIComponent(q.member.id)}` : '';
}

/** Leaderboard picture for a ranking question ("ranking top goals", "top assists"): /api/ranking?t=..., '' when nobody has a count yet. */
function rankingPhoto(raw, state) {
  const input = norm(raw);
  if (!state || !Array.isArray(state.members) || !SCORERS_RE.test(input)) return '';
  const assists = /\b(assists?|kien tao)\b/.test(input);
  const any = state.members.some((m) => (assists ? careerOf(state, m).assists : careerOf(state, m).goals) > 0);
  return any ? `/api/ranking?t=${assists ? 'assists' : 'goals'}` : '';
}

const isWhoAmI = (raw) => WHO_AM_I.test(norm(raw));

/**
 * Zalo sticker sets by key: one id of the set is picked at random each time.
 * Add more ids to a set (or a new key) to vary what the bot sends.
 */
const STICKERS = {
  lowFund: ['8430b11e8d5b64053d4a', '6a35d119ed5c04025d4d', 'b30e61805dc5b49bedd4', '3ea7b919855c6c02354d', '0055de3be27e0b20526f'], // fund question about a member under LOW_BALANCE
  okFund: ['0f5fd331ef74062a5f65', '79b61f3b237eca20936f', 'e5732c9d10d8f986a0c9', '2bfff691cad4238a7ac5', '2fb0fadec69b2fc5768a'], // fund question about a member with LOW_BALANCE and up
  insult: ['82ff394d0508ec56b519'], // someone swears at / insults the bot
};

/** A random sticker id from the set under `key`, '' when the set is missing or empty. */
function pickSticker(key, rand = Math.random) {
  const set = STICKERS[key] || [];
  return set.length ? set[Math.floor(rand() * set.length) % set.length] : '';
}

/** The sticker id when the message asks about one member's fund (lowFund / okFund by LOW_BALANCE), else ''. */
function lowFundSticker(raw, state, senderName, senderId, rand = Math.random) {
  if (!state || !Array.isArray(state.members)) return '';
  const q = memberQuery({ ...state, funds: state.funds || [] }, norm(raw), senderName, senderId);
  if (!q || !q.member || !(q.topics.includes('balance') || q.topics.includes('paid'))) return '';
  return pickSticker(ledgerOf(state, q.member.id).balance < LOW_BALANCE ? 'lowFund' : 'okFund', rand);
}

/** Card picture for "8 là ai" when exactly one member wears that number, else ''. */
function shirtPhoto(raw, state) {
  if (!state || !Array.isArray(state.members)) return '';
  const hit = shirtOwners(state, norm(raw));
  return hit && hit.owners.length === 1 ? `/api/member-card?m=${encodeURIComponent(hit.owners[0].id)}` : '';
}

/** Compact, factual snapshot of the website state so Gemini can answer any group-data question directly. */
function buildSiteContext(rawState, now = Date.now()) {
  if (!rawState || typeof rawState !== 'object') return '';
  const state = migrate(rawState);
  const { upcoming, past } = split(state, now);
  const lines = [];

  if (upcoming.length) {
    lines.push('LỊCH ĐÁ SẮP TỚI:');
    upcoming.slice(0, 3).forEach((m, idx) => {
      const ids = participants(m);
      const names = ids.map((id) => nameOf(state, id)).filter(Boolean);
      const teams = (m.teams || []).map((t, ti) => `Đội ${ti + 1}: ${t.map((id) => nameOf(state, id)).filter(Boolean).join(', ')}`).filter((s) => !s.endsWith(': '));
      lines.push(`${idx + 1}. ${whenText(m.date)} (${countdown(m.date, now)}) | Sân: ${m.location || 'chưa rõ'}${m.address ? ` (${m.address})` : ''}${m.note ? ` | Ghi chú: ${m.note}` : ''}`);
      lines.push(`   Điểm danh (${names.length}): ${names.length ? names.join(', ') : 'chưa có ai'}`);
      if (teams.length) lines.push(`   Chia đội: ${teams.join(' ; ')}`);
      if (costTotal(m) > 0) lines.push(`   Chi phí: ${money(costTotal(m))}${ids.length ? ` (~${money(share(m))}/người)` : ''}`);
    });
  } else {
    lines.push('LỊCH ĐÁ SẮP TỚI: Chưa có trận nào.');
  }

  if (past.length) {
    const last = past[0];
    lines.push(`TRẬN GẦN NHẤT ĐÃ ĐÁ: ${whenText(last.date)} | Sân: ${last.location || 'chưa rõ'} | Tỉ số: ${last.score || 'chưa nhập'} | ${participants(last).length} người tham gia`);
  }

  const fund = fundView(state);
  const ft = fundTotals(fund);
  const curMonth = monthOf(now);
  const paidIds = new Set((fund.payments || {})[curMonth] || []);
  const unpaid = state.members.filter((m) => !paidIds.has(m.id)).map((m) => m.name);
  const low = lowBalanceMembers(state).slice(0, 10).map((r) => `${r.member.name} (${signed(r.balance)})`);
  lines.push(`QUỸ NHÓM: Mức đóng ${money(fund.fee)}/tháng | Tổng thu ${money(ft.totalIn)} | Tổng chi ${money(ft.totalOut)} | Số dư quỹ nhóm: ${money(ft.balance)}`);
  lines.push(`ĐÓNG QUỸ ${monthLabel(curMonth).toUpperCase()}: ${paidIds.size}/${state.members.length} đã đóng${unpaid.length ? ` | Chưa đóng: ${unpaid.slice(0, 15).join(', ')}${unpaid.length > 15 ? '…' : ''}` : ''}`);
  if (low.length) lines.push(`SỐ DƯ CÁ NHÂN THẤP (<${money(LOW_BALANCE)}): ${low.join(', ')}`);

  const topScorers = [...state.members]
    .map((m) => ({ name: m.name, ...careerOf(state, m) }))
    .filter((x) => x.goals > 0 || x.assists > 0)
    .sort((a, b) => b.goals - a.goals || b.assists - a.assists)
    .slice(0, 5)
    .map((x) => `${x.name} (${x.goals} bàn, ${x.assists} kiến tạo)`);
  if (topScorers.length) lines.push(`TOP GHI BÀN: ${topScorers.join(', ')}`);

  const venues = (state.venues && state.venues.length ? state.venues : PRESET_VENUES).map((v) => `${v.name}${v.address ? ` (${v.address})` : ''}`);
  if (venues.length) lines.push(`SÂN BÓNG: ${venues.join(' ; ')}`);

  const videos = [...(state.videos || [])].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 3);
  if (videos.length) lines.push(`VIDEO MỚI NHẤT: ${videos.map((v) => `${v.title} (${v.date || ''})`).join(' ; ')}`);

  lines.push(`THÀNH VIÊN (${state.members.length} người): ${state.members.map((m) => `${m.name}${m.number != null ? ` #${m.number}` : ''} (${signed(ledgerOf(state, m.id).balance)})`).slice(0, 35).join(', ')}`);
  return lines.join('\n');
}

module.exports = { LOW_BALANCE, STICKERS, pickSticker, lowFundSticker, lowBalanceMembers, shirtPhoto, titlesView, titlesTarget, titlesPhoto, lastMatchPhoto, isWhoAmI, rankingPhoto, careerOf, ledgerOf, memberPhoto, dataReply, countdown, share, fundTotals, norm, findMembers, senderOf, PRESET_VENUES, split, buildSiteContext };
