'use strict';

/**
 * /api/zalo-webhook — receives Zalo Bot webhook events and answers when the bot
 * is mentioned in a message ("@Bot David Truong help").
 *
 * Verified from the official docs (bot.zapps.me/docs/webhook):
 *  - Zalo POSTs JSON { event_name, message } and sends the secret you registered
 *    with setWebhook in the X-Bot-Api-Secret-Token header (checked here, 403 otherwise).
 *  - message: { message_id, from: { id, display_name, is_bot }, chat: { id, chat_type }, text }.
 *  - Reply target is message.chat.id.
 * NOT documented (so handled defensively): how an @mention is represented (we look for
 * "@<ZALO_BOT_NAME>" in the text), retry/dedupe behaviour (we dedupe by message_id), and
 * group payload examples (set ZALO_WEBHOOK_DEBUG=1 to log the payload shape, never the token).
 *
 * Env: ZALO_BOT_TOKEN (existing), ZALO_WEBHOOK_SECRET (8-256 chars, same as setWebhook),
 * optional ZALO_BOT_NAME, ZALO_BOT_ID, ZALO_SITE_URL, ZALO_CONTACT_INFO, ZALO_WEBHOOK_DEBUG.
 */

const crypto = require('crypto');
const { RequestError, send, readBody } = require('./_lib/http');
const { hitLimit } = require('./_lib/rateLimit');
const { sendText, sendPhoto, sendSticker } = require('./_lib/zaloNotify');
const { replyForMessage, isBotMentioned, parse, siteUrl, normalize } = require('./_lib/zaloBot');
const { loadState, saveState, getBackend, logScore, logStats, goalComments } = require('./_lib/soccerStore');
const { scheduleIntent, createMatch } = require('./_lib/zaloSchedule');
const { upcomingMatch, nextLinedUp, playersOf, randomTeams, whenText, BG_KEYS } = require('./_lib/lineupImage');
const { pitchResult } = require('./_lib/pitchImage');
const { CREST_IDS } = require('./_lib/crests');
const { goldIntent, goldAnswer } = require('./_lib/zaloGold');
const { imageKeyword, imageAnswer } = require('./_lib/zaloImage');
const { routeInfo } = require('./_lib/infoRouter');
const { nudgeIntent, planNudge } = require('./_lib/zaloNudge');
const { findMembers, senderOf } = require('./_lib/zaloData');
const { memberPhoto, rankingPhoto, lastMatchPhoto, titlesPhoto, shirtPhoto, isWhoAmI, lowFundSticker, pickSticker, norm } = require('./_lib/zaloData');
const { gifIntent, gifTopic, gifTag, randomGif, GRUMPY } = require('./_lib/zaloGif');
const { matchupIntent, matchupAnswer, matchupPhoto, placeIntent, placeAnswer, pickIntent, pickAnswer, pitchAnswer, pitchFlips, teamIntent, teamAnswer } = require('./_lib/zaloMatchup');
const { resultIntent, resultText, resultPhoto, namesMember } = require('./_lib/zaloResult');
const { FALLBACKS, matchBotReply } = require('./_lib/zaloSmartReplies');
// friendly-rule kinds that mean the message is rude to the bot (zaloSmartReplies: 'botinsult' = "bot ngu", 'swear' = cursing)
const INSULT_KINDS = ['botinsult', 'swear'];
const { linkIntent, selfIntro, resolveTarget, linkMember } = require('./_lib/zaloLink');
const { defaultKv } = require('./_lib/kv');
const { loginCodeIn, logoutIntent, confirmCode, logoutByBot } = require('./_lib/auth');
const { paidIntent, confirmIntent, addFundIntent, isAdminSender, recordPaid, confirmPending, addFund, ADMIN_DEFAULT } = require('./_lib/zaloFund');

const MAX_BODY_BYTES = 32 * 1024;
const DEDUPE = { limit: 1, windowSeconds: 60 * 60 };
const FLOOD = { limit: 30, windowSeconds: 60 };
const IMAGE_SEARCHES = { limit: 40, windowSeconds: 60 * 60 }; // Unsplash demo plan: 50 requests an hour
const FUND_WRITES = { limit: 40, windowSeconds: 60 * 60 };
// The same person may ask the same thing twice in 15 minutes; the third time gets a cheeky answer with a picture (public/bo-ro.jpg).
const REPEAT = { limit: 2, windowSeconds: 15 * 60 };
const REPEAT_REPLY = 'Hơi bị phiền rồi đó bờ rô!!!';
const REPEAT_PHOTO = '/bo-ro.jpg';
// the same member is teased at most once every 10 minutes
const NUDGE = { limit: 1, windowSeconds: 10 * 60 };
const GIF_LIMIT = { limit: 12, windowSeconds: 10 * 60 };
// login codes one person may send: stops guessing other people's codes
const LOGIN_CODES = { limit: 5, windowSeconds: 10 * 60 };

/** "show đội hình", "xem đội hình": asking to SEE the lineup (not to split teams). */
const lineupIntent = (body) => { const t = normalize(body); return t.includes('doihinh') || t.includes('teammatch'); };

/** "/rollteam": demo-reshuffle the lineup of the upcoming match ("/rollteam --save" saves it; goalkeepers can follow: "/rollteam số 7 và số 10 là GK"). */
const ROLLTEAM_COMMAND = /^\s*\/rollteam\b/i;
const ROLLPIT_COMMAND = /^\s*\/rollpit\b/i;
const randomLineupIntent = (body) => ROLLTEAM_COMMAND.test(String(body));

const sha = (v) => crypto.createHash('sha256').update(String(v)).digest();
const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');

function secretOk(req) {
  const expected = (process.env.ZALO_WEBHOOK_SECRET || '').trim();
  const given = String(req.headers['x-bot-api-secret-token'] || '').trim();
  return Boolean(expected && given && crypto.timingSafeEqual(sha(given), sha(expected)));
}

/**
 * "@Bot 7 đã đóng quỹ": a member (shirt number or exact name) is added as WAITING in the open fund; only the admin
 * (Zalo name "Hoàng Phương", see zaloFund.js) can confirm, which moves them to the paid list ("@Bot xác nhận", "@Bot xác nhận 7").
 * Only accepted from the group chat the bot is set up for (ZALO_GROUP_CHAT_ID), and rate limited.
 */
async function recordFundPayment(body, message, deps, mode) {
  const group = (process.env.ZALO_GROUP_CHAT_ID || '').trim();
  const chatId = str(message.chat && message.chat.id, 100);
  if (!group || chatId !== group) return 'Mình chỉ ghi nhận đóng quỹ trong nhóm chính thôi nha.';
  const save = deps.saveState || (getBackend() ? saveState : null);
  if (!save) return 'Trang web chưa bật lưu dữ liệu nên mình chưa ghi nhận được.';
  const limit = await (deps.fundLimit || (() => hitLimit('zalo-fund', 'all', FUND_WRITES)))();
  if (!limit.allowed) return 'Mình vừa ghi nhận khá nhiều lượt rồi, đợi một lát rồi thử lại nha.';
  try {
    const state = await (deps.loadState || loadState)();
    const opts = { admin: isAdminSender(message.from), senderName: message.from && message.from.display_name, now: deps.now, websiteUrl: siteUrl(), adminName: (process.env.ZALO_ADMIN_NAME || '').trim() || ADMIN_DEFAULT };
    const out = ({ confirm: confirmPending, add: addFund }[mode] || recordPaid)(state, body, opts);
    if (out.state) await save({ ...out.state, version: (state.version || 0) + 1, updatedAt: new Date().toISOString() });
    return out.reply;
  } catch (err) {
    console.error('[zalo-webhook] could not record the fund payment');
    return 'Mình chưa ghi nhận được lúc này, bạn thử lại sau hoặc cập nhật trên website nha.';
  }
}

/** "lk zalo Hùng": link the sender's Zalo name to a member. Group chat only, rate limited, saved like a fund payment. */
async function linkZaloName(body, message, deps) {
  const group = (process.env.ZALO_GROUP_CHAT_ID || '').trim();
  const chatId = str(message.chat && message.chat.id, 100);
  if (!group || chatId !== group) return 'Mình chỉ liên kết tên Zalo trong nhóm chính thôi nha.';
  const save = deps.saveState || (getBackend() ? saveState : null);
  if (!save) return 'Trang web chưa bật lưu dữ liệu nên mình chưa liên kết được.';
  const limit = await (deps.fundLimit || (() => hitLimit('zalo-link', 'all', FUND_WRITES)))();
  if (!limit.allowed) return 'Mình vừa liên kết khá nhiều lượt rồi, đợi một lát rồi thử lại nha.';
  try {
    const state = await (deps.loadState || loadState)();
    const out = linkMember(state, body, { senderName: message.from && message.from.display_name, senderId: str(message.from && message.from.id, 100), admin: isAdminSender(message.from) });
    if (out.state) await save({ ...out.state, version: (state.version || 0) + 1, updatedAt: new Date().toISOString() });
    return out.reply;
  } catch (err) {
    console.error('[zalo-webhook] could not link the zalo name');
    return 'Mình chưa liên kết được lúc này, bạn thử lại sau hoặc nhờ admin sửa trên website nha.';
  }
}

/**
 * "@Bot nhắc Hùng đóng quỹ": a cheeky reminder for ONE member who has not paid, with a GIF (or the "bờ rô" picture).
 * Read-only, only in the group chat, and the same member is not teased twice within 10 minutes.
 */
async function nudgeMember(body, message, deps) {
  const group = (process.env.ZALO_GROUP_CHAT_ID || '').trim();
  const chatId = str(message.chat && message.chat.id, 100);
  if (!group || chatId !== group) return { text: 'Mình chỉ nhắc đóng quỹ trong nhóm chính thôi nha.' };
  let state;
  try { state = await (deps.loadState || loadState)(); } catch (err) {
    console.error('[zalo-webhook] could not read the data for the nudge');
    return { text: 'Mình chưa đọc được dữ liệu quỹ lúc này, bạn thử lại sau nha 🙏' };
  }
  const plan = planNudge(state, body, { now: deps.now, senderName: message.from && message.from.display_name, senderId: str(message.from && message.from.id, 100), rand: deps.rand });
  if (!plan.nudge) return { text: plan.reply };
  const { member, text, gifTag: tag } = plan.nudge;
  const limit = await (deps.nudgeLimit || ((id) => hitLimit('zalo-nudge', id, NUDGE)))(member.id);
  if (!limit.allowed) return { text: `Vừa nhắc ${member.name} xong rồi, cho người ta thở một chút nha 😅` };
  let gif = null;
  try { gif = await randomGif(tag, { fetchImpl: deps.fetchImpl, key: deps.giphyKey, timeoutMs: 2500 }); } catch (err) { console.error('[zalo-webhook] nudge gif failed'); }
  return { text, photo: gif && gif.url ? gif.url : REPEAT_PHOTO, fallback: text };
}

/**
 * "Tạo lịch hẹn sân Sports club vào ngày 9/12/2026 lúc 18 giờ": only the admin, only in the group chat the bot is set up for.
 * Finds the pitch and the date/time, adds the match to the schedule and answers with what was created.
 */
async function createScheduledMatch(body, message, deps) {
  const group = (process.env.ZALO_GROUP_CHAT_ID || '').trim();
  const chatId = str(message.chat && message.chat.id, 100);
  if (!group || chatId !== group) return 'Mình chỉ tạo lịch hẹn trong nhóm chính thôi nha.';
  if (!isAdminSender(message.from)) return `Chỉ admin ${(process.env.ZALO_ADMIN_NAME || '').trim() || ADMIN_DEFAULT} mới tạo lịch hẹn qua bot được nha 🙏`;
  const save = deps.saveState || (getBackend() ? saveState : null);
  if (!save) return 'Trang web chưa bật lưu dữ liệu nên mình chưa tạo được lịch hẹn.';
  const limit = await (deps.fundLimit || (() => hitLimit('zalo-schedule', 'all', FUND_WRITES)))();
  if (!limit.allowed) return 'Mình vừa tạo khá nhiều lịch rồi, đợi một lát rồi thử lại nha.';
  try {
    const state = await (deps.loadState || loadState)();
    const out = createMatch(state, body, { now: deps.now, websiteUrl: siteUrl(), randomId: deps.randomId });
    if (out.state) await save({ ...out.state, version: (state.version || 0) + 1, updatedAt: new Date().toISOString() });
    return out.reply;
  } catch (err) {
    console.error('[zalo-webhook] could not create the match');
    return 'Mình chưa tạo được lịch hẹn lúc này, bạn thử lại sau hoặc tạo trên website nha.';
  }
}

/**
 * "@Bot login 123456": confirms a website login code for the sender (see _lib/auth.js); "@Bot đăng xuất" ends their
 * website sessions. Group chat only, so everyone sees who logged in on which device.
 */
async function websiteLogin(body, message, deps) {
  const group = (process.env.ZALO_GROUP_CHAT_ID || '').trim();
  const chatId = str(message.chat && message.chat.id, 100);
  if (!group || chatId !== group) return 'Mình chỉ nhận mã đăng nhập web trong nhóm chính thôi nha.';
  const kv = deps.kv !== undefined ? deps.kv : defaultKv();
  const from = { id: str(message.from && message.from.id, 100) };
  if (!from.id) return 'Mình chưa đọc được tài khoản Zalo của bạn 🙏';
  try {
    const state = await (deps.loadState || loadState)();
    const code = loginCodeIn(body);
    if (code) {
      const limit = await (deps.loginLimit || ((key) => hitLimit('zalo-login', key, LOGIN_CODES)))(from.id);
      if (!limit.allowed) return 'Bạn nhắn mã nhiều quá rồi, đợi vài phút rồi thử lại nha.';
      return await confirmCode({ kv, state, code, from, now: deps.now });
    }
    const out = await logoutByBot({ kv, state, from, now: deps.now });
    const save = deps.saveState || (getBackend() ? saveState : null);
    if (out.state && save) await save({ ...out.state, version: (state.version || 0) + 1, updatedAt: new Date().toISOString() });
    return out.reply;
  } catch (err) {
    console.error('[zalo-webhook] website login failed');
    return 'Mình chưa xử lý được lúc này, bạn thử lại sau nha.';
  }
}

/** "Thủ môn là số 7 và 88": the goalkeepers of the team splits (admin, group chat); replaces the previous set. */
const keeperIntent = (body) => { const t = normalize0(body); return /\b(thu mon|gk|keeper)\b/.test(t) && /\bso \d/.test(t) && !/\bai\b/.test(t) && !randomLineupIntent(body); };
/** Shirt numbers named in a message that also says who the goalkeepers are ("/rollteam, số 7 và số 10 sẽ là GK"). */
const keeperNumbers = (body) => { const t = normalize0(body); return /\b(thu mon|gk|keeper)\b/.test(t) ? [...new Set([...t.matchAll(/\b(\d{1,3})\b/g)].map((m) => Number(m[1])))] : []; };
const normalize0 = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

async function setKeepers(body, message, deps) {
  const chatId = str(message.chat && message.chat.id, 100);
  const group = (process.env.ZALO_GROUP_CHAT_ID || '').trim();
  if (!group || chatId !== group) return 'Mình chỉ đặt thủ môn trong nhóm chính thôi nha.';
  if (!isAdminSender(message.from)) return `Chỉ admin ${(process.env.ZALO_ADMIN_NAME || '').trim() || ADMIN_DEFAULT} mới đặt thủ môn qua bot được nha 🙏`;
  const save = deps.saveState || (getBackend() ? saveState : null);
  if (!save) return 'Trang web chưa bật lưu dữ liệu nên mình chưa đặt thủ môn được.';
  const state = await (deps.loadState || loadState)();
  const numbers = [...new Set([...normalize0(body).matchAll(/\b(\d{1,3})\b/g)].map((m) => Number(m[1])))];
  const found = []; const missing = []; const clash = [];
  numbers.forEach((n) => {
    const who = (state.members || []).filter((m) => m.number === n);
    if (who.length === 1) found.push(who[0]); else if (who.length) clash.push(n); else missing.push(n);
  });
  if (!found.length) return `Mình chưa tìm ra ai mặc áo số ${numbers.join(', ')} để làm thủ môn 🤔${clash.length ? ' (số này có nhiều người mặc, bạn nói tên giúp mình nha)' : ''}`;
  const ids = new Set(found.map((m) => m.id));
  const members = (state.members || []).map((m) => ({ ...m, keeper: ids.has(m.id) }));
  try {
    await save({ ...state, members, version: (state.version || 0) + 1, updatedAt: new Date().toISOString() });
  } catch (err) {
    console.error('[zalo-webhook] could not save the keepers');
    return 'Mình chưa lưu được thủ môn lúc này, bạn thử lại sau nha.';
  }
  return `🧤 Thủ môn: ${found.map((m) => `${m.name} (số ${m.number})`).join(', ')}. Chia đội và /rollteam sẽ xếp mỗi đội một người trong số này.${missing.length ? `\nKhông thấy ai mặc số ${missing.join(', ')}.` : ''}${clash.length ? `\nSố ${clash.join(', ')} có nhiều người mặc nên mình bỏ qua.` : ''}`;
}

/** The member linked to this Zalo sender: same Zalo id (lk zalo), or the Zalo name saved on the site; undefined when not linked. */
function verifiedMember(state, from) {
  const id = str(from && from.id, 100);
  const flat = (v) => normalize0(v).replace(/ /g, '');
  const name = flat(from && from.display_name);
  return (state.members || []).find((m) => (id && m.zaloId === id) || (name && m.zaloName && flat(m.zaloName) === name));
}

  // a shirt number or a name (or "tôi") -> the member among this match's players: { m } | { clash } | { out } | { none }
function findPlayer(state, pool, message, ref) {
  let all;
  // "tôi": the linked member, else the one whose name matches the Zalo display name (like the other "tôi …" commands)
  if (ref.self) all = [verifiedMember(state, message.from) || senderOf(state, str(message.from && message.from.display_name, 80), str(message.from && message.from.id, 100))].filter(Boolean);
  else if (ref.no !== undefined) all = (state.members || []).filter((x) => x.number === ref.no);
  else {
    all = findMembers(state, ref.name);
    // a one-letter typo ("Duyn" for Duy) still finds the player when it picks exactly one of this match's players
    if (!all.length) {
      const typed = ref.name.split(' ').filter((w) => w.length >= 3);
      const wordsOf = (x) => [...normalize0(x.name).split(' '), ...normalize0(x.zaloName || '').split(' ')].filter((w) => w.length >= 3);
      const players = (state.members || []).filter((x) => pool.has(x.id));
      // first a word that is exactly one of the player's own names (any word of the site name or of the Zalo name), then a one-letter typo of it
      all = players.filter((x) => typed.some((w) => wordsOf(x).includes(w)));
      if (!all.length) all = players.filter((x) => typed.some((w) => wordsOf(x).some((v) => oneOff(w, v))));
    }
  }
  const mine = all.filter((x) => pool.has(x.id));
  if (mine.length === 1) return { m: mine[0] };
  if (mine.length) return { clash: true };
  return all.length ? { out: all[0] } : { none: true };
}

/** "Số 8 ghi bàn do số 10 kiến tạo": one goal (and its assist) for the match being played now (admin, group chat). */
/** Goals are accepted only once a match has started. Set to true to let the bot take goals before kick-off (for testing). */
const GOALS_BEFORE_KICKOFF = false;
/** True when two words differ by one letter (inserted, dropped or changed): a typo. */
function oneOff(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 3) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  const rest = (x, y) => x.slice(i + (x.length >= y.length ? 1 : 0)) === y.slice(i + (y.length >= x.length ? 1 : 0));
  return rest(a, b);
}

/**
 * The only way to report a goal: "/g 4>6" (4 assisted 6, who scored), "/g 6" (6 scored), "/g >6" (just an assist for 6), "/g 6 og" (own goal).
 * A reference is a shirt number, "toi" (the sender) or a name. Returns { who, assist, own? }, or null when it is not a valid command.
 */
const GOALS_COMMAND = /^\s*\/g\b/i;
/** "/g help", "/help goal", "help goal": how to report goals. */
const GOAL_HELP = /^\s*(\/g\s+help|\/?help\s+(goals?|g|ghi b[aà]n))\s*$/i;
const GOAL_USAGE = [
  '⚽ Cú pháp ghi bàn (số áo, tên, hoặc "toi"):',
  '/g 4>6 — số 4 kiến tạo, số 6 ghi bàn',
  '/g 6 — số 6 ghi bàn (không kiến tạo)',
  '/g >6 — chỉ cộng 1 kiến tạo cho số 6',
  '/g 6 og — số 6 phản lưới nhà',
  '/g toi>Duy — ghi theo tên, "toi" là chính bạn',
  '',
  '🕒 Ghi bù cho trận đã đá:',
  '/g 4>6 --past — trận gần nhất',
  '/g 4>6 --past 24 — trận gần nhất, phút 24',
  '/g 4>6 --m 18/12 24 — trận ngày 18/12, phút 24',
  '/g >6 --past 24 — gắn kiến tạo vào bàn đã ghi ở phút 24',
  '',
  'ℹ️ Cần liên kết Zalo ("tôi là <tên>") hoặc là admin.',
].join('\n');
/**
 * Flags for a match that is already over: "--past" = the latest match that has started, "--m 18/12" = the
 * match of that day (its "code"); a minute after either puts the report at that minute of the match ("--past 24", "--m 18/12 24").
 */
const PAST_FLAG = /\s--past(?:\s+(\d{1,3}))?(?=\s|$)/i;
const MATCH_FLAG = /\s--m\s+(\d{1,2})[/-](\d{1,2})(?:\s+(\d{1,3}))?(?=\s|$)/i;
function goalParts(body) {
  let text = ` ${String(body)}`;
  let past = null;
  const day = MATCH_FLAG.exec(text);
  if (day) { past = { minute: day[3] === undefined ? null : Number(day[3]), day: Number(day[1]), month: Number(day[2]) }; text = text.replace(MATCH_FLAG, ' '); }
  const flag = PAST_FLAG.exec(text);
  if (flag) { past = { ...(past || { day: 0, month: 0 }), minute: flag[1] === undefined ? (past ? past.minute : null) : Number(flag[1]) }; text = text.replace(PAST_FLAG, ' '); }
  const parts = goalParts0(past ? text.trim() : body);
  return parts && past ? { ...parts, past } : parts;
}
function goalParts0(body) {
  if (!GOALS_COMMAND.test(String(body))) return null;
  const clean = (x) => normalize0(x).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const refOf = (r) => { const n = /^(?:so )?(\d{1,3})$/.exec(r); return r === 'toi' ? { self: true } : n ? { no: Number(n[1]) } : r && r.split(' ').length <= 4 ? { name: r } : null; };
  let r = String(body).replace(GOALS_COMMAND, '').replace(/&gt;/gi, '>').replace(/[＞→»]/g, '>');
  const OG = /(?:^|[\s>])(?:og|pl)(?=$|[\s>])/gi;
  const own = OG.test(r);
  r = r.replace(OG, ' ');
  const sides = r.split('>').map(clean).filter((x) => x !== '');
  if (!sides.length || sides.length > 2 || (own && sides.length > 1)) return null;
  const refs = sides.map(refOf);
  if (refs.some((x) => !x)) return null;
  if (own) return { who: refs[0], assist: null, own: true };
  // "/g >6": only an assist for 6 (no goal, no score)
  if (/^\s*>/.test(r) && refs.length === 1) return { who: null, assist: refs[0] };
  return refs.length === 2 ? { who: refs[1], assist: refs[0] } : { who: refs[0], assist: null };
}
const goalIntent = (body) => !!goalParts(body);

const LINK_FIRST = 'Mình chưa biết bạn là ai nên chưa ghi bàn được. Nhắn "tôi là <tên bạn trên web>" để liên kết Zalo trước nha 🙏';

async function addGoal(body, message, deps) {
  const chatId = str(message.chat && message.chat.id, 100);
  const group = (process.env.ZALO_GROUP_CHAT_ID || '').trim();
  if (!group || chatId !== group) return { text: 'Mình chỉ ghi bàn thắng trong nhóm chính thôi nha.' };
  const save = deps.saveState || (getBackend() ? saveState : null);
  if (!save) return { text: 'Trang web chưa bật lưu dữ liệu nên mình chưa ghi bàn được.' };
  const parts = goalParts(body);
  let now = deps.now ? new Date(deps.now).getTime() : Date.now();
  const state = await (deps.loadState || loadState)();
  // only a member linked to this Zalo account ("tôi là …") or the admin may write the goal log
  if (!isAdminSender(message.from) && !verifiedMember(state, message.from)) return { text: 'Bạn chưa liên kết Zalo nên mình chưa ghi bàn được. Nhắn "tôi là <tên bạn trên web>" để liên kết trước nha 🙏' };
  const kickOf = (m) => new Date(`${m.date}+07:00`).getTime();
  let match;
  if (parts.past) {
    // "--past" / "--m": on a match that already started (any linked member, like a normal report), the latest one that has started; "--past 24" puts it at minute 24 of that match
    const dayOf = (m) => ({ d: Number(m.date.slice(8, 10)), m: Number(m.date.slice(5, 7)) });
    match = (state.matches || []).filter((m) => kickOf(m) <= now && (!parts.past.day || (dayOf(m).d === parts.past.day && dayOf(m).m === parts.past.month))).sort((a, b) => kickOf(b) - kickOf(a))[0];
    if (!match) return { text: parts.past.day ? `Mình không thấy trận nào ngày ${parts.past.day}/${parts.past.month} đã đá để ghi bàn nha.` : 'Chưa có trận nào đã đá để ghi bàn nha.' };
    // no minute given: right after the last logged goal of that match (or at kick-off), so the log stays in order
    const last = (match.goalLog || []).map((e) => new Date(e.at).getTime()).filter((t) => !Number.isNaN(t)).sort((x, y) => y - x)[0];
    now = parts.past.minute !== null ? kickOf(match) + parts.past.minute * 60000 : last ? last + 60000 : kickOf(match);
  } else match = upcomingMatch(state, now);
  if (!match || (!GOALS_BEFORE_KICKOFF && new Date(`${match.date}+07:00`).getTime() > now)) return { text: 'Chưa có trận nào đang đá nên mình chưa ghi bàn được ⚽' };
  // only people playing this match can score or assist
  const pool = new Set(playersOf(state, match));
  if (!pool.size) return { text: 'Trận này chưa có danh sách tham gia nên mình chưa ghi bàn được. Điểm danh người đá trên website nha ✅' };
  const find = (ref) => findPlayer(state, pool, message, ref);
  const label0 = (ref) => (ref.no !== undefined ? `số ${ref.no}` : ref.name || 'bạn');
  if (!parts.who) {
    // "/g >6": one assist, nothing else changes (the goal itself is reported by whoever has its number)
    const a = find(parts.assist);
    if (!a.m) return { text: a.none && parts.assist.self ? LINK_FIRST : a.clash ? `${label0(parts.assist)} có nhiều người trùng, bạn nói rõ hơn giúp mình nha.` : a.out ? `${a.out.name} (số ${a.out.number}) không có trong danh sách tham gia trận này nên mình không ghi kiến tạo nha.` : `Mình không thấy ai là ${label0(parts.assist)} 🤔` };
    const stats = { ...(match.stats || {}) };
    stats[a.m.id] = { g: 0, a: 0, ...stats[a.m.id] };
    stats[a.m.id].a += 1;
    const by = str(message.from && message.from.display_name, 60);
    // "/g >16 --past 33": a goal already logged at that minute without an assist takes it, instead of a new row.
    // That player's latest assist-only row is the same assist reported too early, so it goes.
    const open = parts.past && parts.past.minute !== null && (match.goalLog || []).find((e) => e.scorer && !e.og && !e.assist && e.scorer !== a.m.id && Math.round((new Date(e.at).getTime() - kickOf(match)) / 60000) === parts.past.minute);
    if (open) now = new Date(open.at).getTime();
    const loose = open && [...match.goalLog].reverse().find((e) => !e.scorer && e.assist === a.m.id);
    const goalLog = open ? match.goalLog.filter((e) => e !== loose).map((e) => (e === open ? { ...e, assist: a.m.id } : e)) : [...(match.goalLog || []), { at: new Date(now).toISOString(), assist: a.m.id, by }].sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0)).slice(-200);
    try {
      await save({ ...state, matches: state.matches.map((x) => (x.id === match.id ? { ...x, stats: logStats({ goalLog }), goalLog } : x)), version: (state.version || 0) + 1, updatedAt: new Date().toISOString() });
    } catch (err) {
      console.error('[zalo-webhook] could not save the assist');
      return { text: 'Mình chưa ghi được kiến tạo lúc này, bạn thử lại sau nha.' };
    }
    const when = new Date(now + 7 * 3600 * 1000).toISOString().slice(11, 16);
    const min = Math.max(0, Math.round((now - new Date(`${match.date}+07:00`).getTime()) / 60000));
    const goalBy = open && state.members.find((x) => x.id === open.scorer);
    return { text: `🅰️ Kiến tạo! 🕒 ${when} (phút ${min}) · ${a.m.name} (số ${a.m.number})${goalBy ? ` cho bàn của ${goalBy.name}` : ''}${loose ? ' (đã bỏ dòng kiến tạo lẻ trước đó)' : ''}\n${a.m.name} đã có ${logStats({ goalLog })[a.m.id].a} kiến tạo trong trận ${whenText(match.date)}.${by && by !== a.m.name ? `\n📝 Báo bởi ${by}` : ''}` };
  }
  const scorer = find(parts.who);
  if (!scorer.m) {
    // an unknown name is ordinary chatter ("Duy ghi bàn đẹp quá"), not a report: let the other replies answer
    if (scorer.none && parts.who.name) return null;
    if (scorer.none && parts.who.self) return { text: LINK_FIRST };
    return { text: scorer.clash ? `${label0(parts.who)} có nhiều người trùng, bạn nói rõ hơn (tên đầy đủ hoặc số áo) giúp mình nha.` : scorer.out ? `${scorer.out.name} (số ${scorer.out.number}) không có trong danh sách tham gia trận này nên mình không ghi bàn nha.` : `Mình không thấy ai mặc áo ${label0(parts.who)} 🤔` };
  }
  let assister = null;
  if (parts.assist) {
    assister = find(parts.assist);
    if (assister.m && assister.m.id === scorer.m.id) return { text: `🚫 Nói dối nha! Một bàn không thể vừa do ${scorer.m.name} ghi vừa do ${scorer.m.name} kiến tạo. Mình không ghi bàn này.` };
    if (assister.none && parts.assist.self) return { text: LINK_FIRST };
    if (!assister.m) return { text: assister.clash ? `${label0(parts.assist)} có nhiều người trùng, bạn nói rõ hơn giúp mình nha.` : assister.out ? `${assister.out.name} (số ${assister.out.number}) không có trong danh sách tham gia trận này nên mình không ghi kiến tạo nha.` : `Mình không thấy ai là ${label0(parts.assist)} 🤔` };
  }
  const stats = { ...(match.stats || {}) };
  const bump = (id, key) => { stats[id] = { g: 0, a: 0, ...stats[id] }; stats[id][key] += 1; };
  if (!parts.own) bump(scorer.m.id, 'g');
  if (assister) bump(assister.m.id, 'a');
  // every report is logged with its time and who sent it, so wrong ones can be tracked down later
  const at = new Date(now).toISOString();
  const by = str(message.from && message.from.display_name, 60);
  const goalLog = [...(match.goalLog || []), { at, scorer: scorer.m.id, ...(parts.own ? { og: true } : {}), ...(assister ? { assist: assister.m.id } : {}), by }].sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0)).slice(-200);
  // the score is counted from the goal log (see logScore)
  const score = logScore({ ...match, goalLog }) || match.score || '';
  const matches = state.matches.map((x) => (x.id === match.id ? { ...x, stats: logStats({ goalLog }), goalLog, ...(score ? { score } : {}) } : x));
  try {
    await save({ ...state, matches, version: (state.version || 0) + 1, updatedAt: new Date().toISOString() });
  } catch (err) {
    console.error('[zalo-webhook] could not save the goal');
    return { text: 'Mình chưa ghi được bàn thắng lúc này, bạn thử lại sau nha.' };
  }
  const clock = new Date(now + 7 * 3600 * 1000).toISOString().slice(11, 16);
  const minute = Math.max(0, Math.round((now - new Date(`${match.date}+07:00`).getTime()) / 60000));
  const label = (m) => `${m.name} (số ${m.number})`;
  const note = goalComments({ ...match, goalLog }, state.members).slice(goalLog.findIndex((e) => e.at === at && e.scorer === scorer.m.id))[0] || '';
  const q = new URLSearchParams({ m: match.id, g: scorer.m.id, n: String(Date.now()) });
  if (parts.own) {
    return {
      text: `${score ? `🔢 Đội 1 ${score.split('-')[0]} - ${score.split('-')[1]} Đội 2\n` : ''}🤦 Phản lưới nhà! 🕒 ${clock} (phút ${minute}) · ${label(scorer.m)}\n${score ? '' : 'Bàn này không tính cho ai vì chưa chia đội.\n'}${note ? `🔥 ${note}\n` : ''}${by && by !== scorer.m.name ? `📝 Báo bởi ${by}` : ''}`.trim(),
      ...(score ? { photo: `/api/result?m=${encodeURIComponent(match.id)}&n=${Date.now()}` } : {}),
    };
  }
  if (assister) q.set('a', assister.m.id);
  return {
    text: `${score ? `🔢 Đội 1 ${score.split('-')[0]} - ${score.split('-')[1]} Đội 2\n` : ''}⚽ Bàn thắng! 🕒 ${clock} (phút ${minute}) · ${label(scorer.m)}${assister ? `, kiến tạo ${label(assister.m)}` : ''}\n${note ? `🔥 ${note}\n` : ''}${scorer.m.name} đã ghi ${(logStats({ goalLog })[scorer.m.id] || { g: 0 }).g} bàn trong trận ${whenText(match.date)}.${by && by !== scorer.m.name ? `\n📝 Báo bởi ${by}` : ''}`,
    photo: `/api/result?${q}`,
  };
}

const MVP_COMMAND = /^\s*\/mvp\b/i;

/**
 * "/mvp 6" or "/mvp Duy": a member of the match votes for its man of the match (one vote each, changeable, never for
 * yourself). Votes go to the latest match that has started and only while it has no MVP: the admin closes the voting by
 * choosing the MVP on the site (the votes only show who leads).
 */
const MVP_WINDOW = 3 * 24 * 3600 * 1000;

async function voteMvp(body, message, deps) {
  const chatId = str(message.chat && message.chat.id, 100);
  const group = (process.env.ZALO_GROUP_CHAT_ID || '').trim();
  if (!group || chatId !== group) return { text: 'Mình chỉ nhận bình chọn MVP trong nhóm chính thôi nha.' };
  const save = deps.saveState || (getBackend() ? saveState : null);
  if (!save) return { text: 'Trang web chưa bật lưu dữ liệu nên mình chưa nhận bình chọn được.' };
  const now = deps.now ? new Date(deps.now).getTime() : Date.now();
  const state = await (deps.loadState || loadState)();
  const kick = (m) => new Date(`${m.date}+07:00`).getTime();
  // voting stays open after the final whistle: the oldest started match from the last 3 days that has no MVP yet
  // (so the next match kicking off does not cut the previous vote short), else the latest started match
  const started = (state.matches || []).filter((m) => kick(m) <= now).sort((a, b) => kick(b) - kick(a));
  const match = started.filter((m) => !m.mvp && kick(m) > now - MVP_WINDOW).pop() || started[0];
  if (!match) return { text: 'Chưa có trận nào để bình chọn MVP nha.' };
  const mvpOf = (id) => { const m = state.members.find((x) => x.id === id); return m ? `${m.name}${m.number != null ? ` (số ${m.number})` : ''}` : id; };
  if (match.mvp) return { text: `Trận gần nhất đã chốt MVP rồi: ${mvpOf(match.mvp)} 🏆`, photo: `/api/result?mvp=${encodeURIComponent(match.id)}&n=${now}` };
  const pool = new Set(playersOf(state, match));
  // the voter must be linked to their Zalo ("tôi là …"): a look-alike display name is not enough for a vote
  const voter = verifiedMember(state, message.from);
  if (!voter) return { text: 'Mình chưa biết bạn là ai nên chưa nhận phiếu được. Nhắn "tôi là <tên bạn trên web>" để liên kết Zalo trước nha 🙏' };
  const standing = (votes) => {
    const count = new Map();
    Object.values(votes).forEach((id) => count.set(id, (count.get(id) || 0) + 1));
    return [...count.entries()].sort((x, y) => y[1] - x[1]);
  };
  const nameOf = (id) => { const m = state.members.find((x) => x.id === id); return m ? `${m.name}${m.number != null ? ` (số ${m.number})` : ''}` : id; };
  const text = String(body).replace(MVP_COMMAND, '').trim();
  const votes = { ...(match.mvpVotes || {}) };
  // players who can vote (linked to Zalo, in this match) and have not voted yet
  const pending = [...pool].filter((id) => { const m = state.members.find((x) => x.id === id); return m && (m.zaloId || m.zaloName) && !votes[id]; }).map(nameOf);
  const pendingLine = pending.length ? `⏳ Chưa vote (${pending.length}): ${pending.join(', ')}` : '✅ Mọi người đã vote hết rồi';
  const topLine = () => { const top = standing(votes).slice(0, 3); return top.length ? `🏆 Top bình chọn MVP: ${top.map(([id, n]) => `${nameOf(id)} ${n} phiếu`).join(' · ')}` : 'Chưa ai bình chọn MVP.'; };
  const sub = normalize0(text).replace(/[^a-z ]+/g, ' ').trim();
  if (/^(chua|ai chua|chua vote|chua bau|ai chua vote)$/.test(sub)) return { text: pendingLine };
  const pic = Object.keys(votes).length ? { photo: `/api/result?mvp=${encodeURIComponent(match.id)}&n=${now}` } : {};
  if (/^(top|dan dau|hien tai|top hien tai)$/.test(sub)) return { text: `${topLine()}\n${pendingLine}`, ...pic };
  if (!text) return { text: `${topLine()}\n${pendingLine}\nBình chọn: /mvp <số áo hoặc tên> · ai chưa vote: /mvp chưa`, ...pic };
  if (!pool.has(voter.id)) return { text: 'Chỉ người đã đá trận này mới bình chọn MVP được nha.' };
  const clean = (x) => normalize0(x).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const t = clean(text);
  const ref = /^(?:so )?(\d{1,3})$/.test(t) ? { no: Number(/(\d{1,3})$/.exec(t)[1]) } : t && t.split(' ').length <= 4 ? { name: t } : null;
  if (!ref) return { text: 'Cú pháp: /mvp 6 (số áo) hoặc /mvp Duy (tên) 🏆' };
  const pick = findPlayer(state, pool, message, ref);
  const label = ref.no !== undefined ? `số ${ref.no}` : text;
  if (!pick.m) return { text: pick.clash ? `${label} có nhiều người trùng, bạn nói rõ hơn giúp mình nha.` : pick.out ? `${pick.out.name} không có trong danh sách tham gia trận này nên không bình chọn được nha.` : `Mình không thấy ai là ${label} 🤔` };
  if (pick.m.id === voter.id) return { text: 'Không tự bình chọn cho mình được nha 😄' };
  delete votes[voter.id];
  votes[voter.id] = pick.m.id; // re-inserted last: for a tie the earlier votes win
  const ranked = standing(votes);
  const best = ranked[0][1];
  const lead = nameOf(ranked[0][0]);
  // nobody can catch the leader any more: hand the MVP out now instead of waiting for the rest
  const left = [...pool].filter((id) => { const m = state.members.find((x) => x.id === id); return m && (m.zaloId || m.zaloName) && !votes[id]; }).length;
  const won = mvpClinched(ranked, left);
  try {
    await save({ ...state, matches: state.matches.map((x) => (x.id === match.id ? { ...x, mvpVotes: votes, ...(won ? { mvp: won } : {}) } : x)), version: (state.version || 0) + 1, updatedAt: new Date().toISOString() });
  } catch (err) {
    console.error('[zalo-webhook] could not save the MVP vote');
    return { text: 'Mình chưa lưu được phiếu bầu lúc này, bạn thử lại sau nha.' };
  }
  return { ...(won ? { photo: `/api/result?mvp=${encodeURIComponent(match.id)}&n=${now}` } : {}), text: `🏆 ${voter.name} bình chọn MVP: ${nameOf(pick.m.id)}\n${won ? `👑 Chốt MVP sớm: ${lead} (${best} phiếu, ${left ? `${left} người chưa vote cũng không đuổi kịp` : 'mọi người đã vote'}) 🎉` : `Đang dẫn: ${lead} (${best} phiếu)${left ? ` · còn ${left} người chưa vote` : ''}`}` };
}

/** The leader is certain to win when even if every voter still to come backed the runner-up, they would stay ahead. */
function mvpClinched(ranked, pendingCount) {
  // a handful of votes at least, so one or two linked players cannot settle it alone
  if (ranked.reduce((n, r) => n + r[1], 0) < 4) return null;
  const second = ranked[1] ? ranked[1][1] : 0;
  return ranked[0][1] > second + pendingCount ? ranked[0][0] : null;
}

/** "/add 20" (or "/add 20 47", "/add 20 đội 2"): someone who turned up at the pitch joins the split teams; "/remove 20" takes someone out. */
const ADD_COMMAND = /^\s*\/add\b/i;
const REMOVE_COMMAND = /^\s*\/remove\b/i;
async function changePlayers(body, message, deps) {
  const removing = REMOVE_COMMAND.test(body);
  const chatId = str(message.chat && message.chat.id, 100);
  const group = (process.env.ZALO_GROUP_CHAT_ID || '').trim();
  if (!group || chatId !== group) return { text: 'Mình chỉ thêm / bớt người trong nhóm chính thôi nha.' };
  const save = deps.saveState || (getBackend() ? saveState : null);
  if (!save) return { text: 'Trang web chưa bật lưu dữ liệu nên mình chưa thêm / bớt người được.' };
  let rest = normalize0(String(body).replace(removing ? REMOVE_COMMAND : ADD_COMMAND, ''));
  const side = /\b(?:doi|team|d)\s*([12])\b/.exec(rest);
  if (side) rest = rest.replace(side[0], ' ');
  const numbers = [...new Set([...rest.matchAll(/\d{1,3}/g)].map((m) => Number(m[0])))];
  if (!numbers.length || /[a-z]{2,}/.test(rest.replace(/\bso\b/g, ''))) return { text: removing ? 'Cú pháp: /remove 20 (số áo) · bớt nhiều người: /remove 20 47' : 'Cú pháp: /add 20 (số áo) · thêm nhiều người: /add 20 47 · chọn đội: /add 20 đội 2' };
  const state = await (deps.loadState || loadState)();
  if (!isAdminSender(message.from) && !verifiedMember(state, message.from)) return { text: 'Bạn chưa liên kết Zalo nên mình chưa thêm / bớt người được. Nhắn "tôi là <tên bạn trên web>" trước nha 🙏' };
  const match = upcomingMatch(state, deps.now ? new Date(deps.now).getTime() : Date.now());
  if (!match) return { text: 'Chưa có trận sắp đá hoặc đang đá để thêm / bớt người nha 📅' };
  const teams = [0, 1].map((i) => [...((match.teams || [])[i] || [])]);
  const split = teams.some((t) => t.length);
  const going = new Set(playersOf(state, match));
  const added = [];
  const notes = [];
  // a team's strength is the sum of its players' tiers (no tier counts as a middle 3)
  const tierOf = new Map((state.members || []).map((m) => [m.id, m.tier || 3]));
  const power = (i) => teams[i].reduce((sum, id) => sum + (tierOf.get(id) || 3), 0);
  for (const n of numbers) {
    const found = (state.members || []).filter((m) => m.number === n);
    if (found.length !== 1) { notes.push(found.length ? `số ${n} có nhiều người mặc (${found.map((m) => m.name).join(', ')}), sửa trên web giúp mình nha` : `không ai mặc số ${n}`); continue; }
    const who = found[0];
    const at = teams.findIndex((t) => t.includes(who.id));
    if (removing) {
      if (at < 0 && !going.has(who.id)) { notes.push(`${who.name} (số ${n}) không có trong trận này`); continue; }
      // the score and the stats are counted from the goal log against the teams, so a scorer stays
      if ((match.goalLog || []).some((e) => e.scorer === who.id || e.assist === who.id)) { notes.push(`${who.name} (số ${n}) đã có bàn hoặc kiến tạo trong trận nên không bớt được`); continue; }
      if (at >= 0) teams[at] = teams[at].filter((id) => id !== who.id);
      going.delete(who.id);
      added.push(`${who.name} (số ${n})${at >= 0 ? ` khỏi Đội ${at + 1}` : ''}`);
      continue;
    }
    if (at >= 0 || (!split && going.has(who.id))) { notes.push(`${who.name} (số ${n}) đã có ${at >= 0 ? `trong Đội ${at + 1}` : 'trong danh sách'} rồi`); continue; }
    // the side asked for, else the weaker team (then the smaller one)
    const to = side ? Number(side[1]) - 1 : (power(1) - power(0) || teams[1].length - teams[0].length) < 0 ? 1 : 0;
    if (split) teams[to].push(who.id);
    going.add(who.id);
    added.push(`${who.name} (số ${n})${split ? ` vào Đội ${to + 1}` : ''}`);
  }
  const warn = notes.length ? `⚠️ ${notes.join('; ')}.` : '';
  if (!added.length) return { text: warn };
  const next = { ...match, teams: split ? teams : match.teams || [], attendees: [...going] };
  try {
    await save({ ...state, matches: state.matches.map((x) => (x.id === match.id ? next : x)), version: (state.version || 0) + 1, updatedAt: new Date().toISOString() });
  } catch (err) {
    console.error('[zalo-webhook] could not change the players');
    return { text: 'Mình chưa lưu được lúc này, bạn thử lại sau nha.' };
  }
  const size = split ? `\nĐội 1: ${teams[0].length} người, sức mạnh ${power(0)} · Đội 2: ${teams[1].length} người, sức mạnh ${power(1)}` : '\nTrận chưa chia đội, mình mới cập nhật danh sách tham gia.';
  const text = `${removing ? '➖ Đã bớt' : '➕ Đã thêm'} ${added.join(', ')}.${size}${warn ? `\n${warn}` : ''}`;
  return { text, ...(split ? { photo: `/api/lineup?m=${encodeURIComponent(match.id)}&n=${Date.now()}`, fallback: text } : {}) };
}

/** "/rollpit": coin toss for the pitch bibs; the winner is kept on the next lined-up match and shown on its lineup picture. */
async function rollPitch(body, message, deps) {
  const group = (process.env.ZALO_GROUP_CHAT_ID || '').trim();
  const inGroup = !!group && str(message.chat && message.chat.id, 100) === group;
  const save = deps.saveState || (getBackend() ? saveState : null);
  const state = inGroup && save ? await (deps.loadState || loadState)() : null;
  const match = state && nextLinedUp(state, deps.now ? new Date(deps.now).getTime() : Date.now());
  // "/rollpit 1" / "/rollpit đội 2": the admin records a toss already made, no new coin
  const set = /\b([12])\b/.exec(String(body).replace(ROLLPIT_COMMAND, ''));
  if (set) {
    if (!isAdminSender(message.from)) return { text: `Chỉ admin mới đặt đội mặc áo pitch được. Gõ /rollpit để bốc nha 🎽` };
    if (!match) return { text: 'Chưa có trận sắp đá nào đã chia đội để đặt áo pitch nha.' };
    const next = { ...match, pitchTeam: Number(set[1]) };
    try {
      await save({ ...state, matches: state.matches.map((x) => (x.id === match.id ? next : x)), version: (state.version || 0) + 1, updatedAt: new Date().toISOString() });
    } catch (err) {
      console.error('[zalo-webhook] could not save the pitch bibs');
      return { text: 'Mình chưa lưu được lúc này, bạn thử lại sau nha.' };
    }
    const text = `Trận ${whenText(match.date)}: Đội ${next.pitchTeam} mặc áo pitch 🎽`;
    return { text, photo: `/api/lineup?m=${encodeURIComponent(match.id)}&n=${Date.now()}`, fallback: text };
  }
  // one toss per match: later ones are not accepted (the admin can still correct it with "/rollpit 1|2")
  if (match && match.pitchTeam) {
    const text = `Trận ${whenText(match.date)} đã bốc rồi: Đội ${match.pitchTeam} mặc áo pitch 🎽`;
    return { text, photo: `/api/lineup?m=${encodeURIComponent(match.id)}&n=${Date.now()}`, fallback: text };
  }
  const f = pitchFlips(deps.rand);
  let note = '';
  if (match) {
    try {
      await save({ ...state, matches: state.matches.map((x) => (x.id === match.id ? { ...x, pitchTeam: pitchResult(f).winner } : x)), version: (state.version || 0) + 1, updatedAt: new Date().toISOString() });
    } catch (err) {
      console.error('[zalo-webhook] could not save the pitch bibs');
      note = '\n(Chưa lưu được vào đội hình, gõ /rollpit lại sau nha)';
    }
  }
  const text = pitchAnswer(f) + note;
  return { text: note.trim(), photo: `/api/pitch?f=${f}`, fallback: text };
}

/** Decides what to do with an event. Returns { chatId, text } to send, or null to ignore. */
async function handleEvent(event, deps = {}) {
  const dedupe = deps.dedupe || ((id) => hitLimit('zalo-event', id, DEDUPE));
  const message = event && event.message;
  if (!event || event.event_name !== 'message.text.received' || !message || typeof message !== 'object') return null;

  const text = str(message.text, 1000);
  const chatId = str(message.chat && message.chat.id, 100);
  const messageId = str(message.message_id, 100);
  if (!text || !chatId || !messageId) return null;

  // Never answer bots (including ourselves) to avoid reply loops.
  const botId = (process.env.ZALO_BOT_ID || '').trim();
  const from = message.from || {};
  if (from.is_bot === true || (botId && str(from.id) === botId)) return null;

  // Not addressed to the bot: stay silent without touching the dedupe store or the data.
  // "/g 4>6" is a command: it works with or without the @mention
  if (!GOALS_COMMAND.test(text) && !MVP_COMMAND.test(text) && !ROLLTEAM_COMMAND.test(text) && !ROLLPIT_COMMAND.test(text) && !ADD_COMMAND.test(text) && !REMOVE_COMMAND.test(text) && !GOAL_HELP.test(text) && !isBotMentioned(message)) return null;

  // Burn the dedupe slot before doing any work, so repeated deliveries cost nothing.
  const first = await dedupe(messageId);
  if (!first.allowed) return null;

  // "@Bot id": the Zalo API has no member list, so each person can ask the bot for their own id
  const { command } = parse(text);
  if (['id', 'idcuatoi', 'idzalo', 'zaloid', 'toiid', 'myid'].includes(command)) {
    const who = str(from.display_name, 80) || 'Bạn';
    return { chatId, text: `🆔 ${who}
Zalo ID: ${str(from.id, 100) || '(không có)'}` };
  }

  // "7 đã đóng quỹ": update the fund's paid list first (questions like "Hùng đóng quỹ chưa" are not matched)
  const { body } = parse(text);
  if (loginCodeIn(body) || logoutIntent(body)) return { chatId, text: await websiteLogin(body, message, deps) };
  // "img con mèo": one random Unsplash photo for the keyword
  const keyword = imageKeyword(body);
  if (keyword !== null) {
    if (keyword) {
      const limit = await (deps.imageLimit || (() => hitLimit('zalo-image', 'all', IMAGE_SEARCHES)))();
      if (!limit.allowed) return { chatId, text: 'Mình tìm ảnh nhiều quá rồi, đợi một lát rồi thử lại nha 🖼️' };
    }
    return { chatId, ...(await imageAnswer(keyword, { fetchImpl: deps.fetchImpl, random: deps.random, key: deps.unsplashKey })) };
  }
  // the old ways of rolling the teams / the pitch bibs are gone (now /rollteam and /rollpit): say nothing to them
  { const t = normalize0(body); if ((/\b(random|ngau nhien|xao tron|xao|tron)\b/.test(t) && /\bdoi hinh\b/.test(t)) || (/\bpitch\b/.test(t) && /\b(doi nao|ai|mac|ao)\b/.test(t))) return null; }
  if (goldIntent(body)) return { chatId, text: await goldAnswer({ fetchImpl: deps.fetchImpl, now: deps.now }) };
  // "nhắc Hùng đóng quỹ" must be checked before the payment flow below (it also contains "đóng quỹ")
  if (nudgeIntent(body)) return { chatId, ...(await nudgeMember(body, message, deps)) };
  if (keeperIntent(body)) return { chatId, text: await setKeepers(body, message, deps) };
  if (GOAL_HELP.test(body) || (GOALS_COMMAND.test(body) && !goalIntent(body))) return { chatId, text: GOAL_USAGE };
  if (MVP_COMMAND.test(body)) return { chatId, ...(await voteMvp(body, message, deps)) };
  if (ADD_COMMAND.test(body) || REMOVE_COMMAND.test(body)) return { chatId, ...(await changePlayers(body, message, deps)) };
  if (goalIntent(body)) { const goal = await addGoal(body, message, deps); if (goal) return { chatId, ...goal }; }
  if (scheduleIntent(body)) return { chatId, text: await createScheduledMatch(body, message, deps) };
  // "tôi là Kane": links only when it names a member, otherwise it is an ordinary sentence
  if (selfIntro(body) && resolveTarget(await (deps.loadState || loadState)(), body).target) return { chatId, text: await linkZaloName(body, message, deps) };
  if (linkIntent(body)) return { chatId, text: await linkZaloName(body, message, deps) };
  if (addFundIntent(body)) return { chatId, text: await recordFundPayment(body, message, deps, 'add') };
  if (confirmIntent(body)) return { chatId, text: await recordFundPayment(body, message, deps, 'confirm') };
  if (paidIntent(body)) return { chatId, text: await recordFundPayment(body, message, deps, 'paid') };

  // "/rollteam": reshuffle the players of the upcoming match (nothing is saved); no upcoming match -> say so
  if (randomLineupIntent(body)) {
    const state = await (deps.loadState || loadState)();
    const match = upcomingMatch(state, deps.now ? new Date(deps.now).getTime() : Date.now());
    if (!match) return { chatId, text: 'Hiện chưa có trận sắp tới nào nên mình chưa /rollteam được. Tạo lịch trận trước rồi nhắn lại nha 📅' };
    const when = [whenText(match.date), match.location].filter(Boolean).join(' · ');
    // the admin and the members named in ZALO_LINEUP_MEMBERS (default: song-toan) run the random; it is saved into the match
    const hosts = (process.env.ZALO_LINEUP_MEMBERS || 'song-toan').split(',').map((x) => x.trim()).filter(Boolean);
    const me = verifiedMember(state, message.from);
    const admin = isAdminSender(message.from) || !!(me && hosts.includes(me.id));
    // anyone else only learns whether the teams are already split (and sees them)
    if (!admin) {
      const sizes = (match.teams || []).map((t) => t.length);
      if (sizes.length === 2 && sizes.some(Boolean)) {
        const text = `Trận ${when} đã chia đội rồi ✅ (Đội 1: ${sizes[0]} người, Đội 2: ${sizes[1]} người)`;
        return { chatId, text, photo: `/api/lineup?m=${encodeURIComponent(match.id)}`, fallback: text };
      }
      return { chatId, text: `Trận ${when} chưa chia đội. ${[(process.env.ZALO_ADMIN_NAME || '').trim() || ADMIN_DEFAULT, ...(state.members || []).filter((m) => hosts.includes(m.id)).map((m) => m.zaloName || m.name)].join(' hoặc ')} sẽ chia đội bằng lệnh /rollteam nha 🙏` };
    }
    // one goalkeeper per team must be known first: the admin tells the bot their shirt numbers
    const pool = playersOf(state, match);
    // goalkeepers named in this very message win over the saved ones (and are not saved: a random is only a preview)
    const named = keeperNumbers(body);
    const st = named.length ? { ...state, members: (state.members || []).map((m) => ({ ...m, keeper: named.includes(m.number) })) } : state;
    const keepers = (st.members || []).filter((m) => m.keeper && pool.includes(m.id));
    if (pool.length && keepers.length < 2) {
      const noOne = named.filter((n) => !(st.members || []).some((m) => m.number === n && pool.includes(m.id)));
      // say who they are: a member who exists but is not attending, or a number nobody wears
      const who = (n) => { const m = (state.members || []).find((x) => x.number === n); return m ? `${m.name} (số ${n}) không tham gia trận này` : `không ai mặc số ${n}`; };
      const why = noOne.length ? `\n⚠️ ${noOne.map(who).join('; ')}.` : '';
      return { chatId, text: `Chưa đủ thủ môn để random (cần 2 người, mỗi đội một, đang có ${keepers.length} trong danh sách tham gia).${why}\nBạn nhắn cho mình, ví dụ: "thủ môn là số 7 và 88" hoặc /rollteam GK(7,88) 🧤` };
    }
    const teams = randomTeams(st, match, deps.rand);
    if (!teams) return { chatId, text: `Trận ${when} chưa có ai tham gia để random. Điểm danh người đá ở thẻ trận trên website rồi nhắn lại nha.` };
    // "/rollteam" alone is only a demo; "/rollteam --save" (admin, group chat) saves the teams into the match
    const group = (process.env.ZALO_GROUP_CHAT_ID || '').trim();
    const save = deps.saveState || (getBackend() ? saveState : null);
    const preview = !/(^|\s)--save\b/i.test(String(body)) || !save || !group || chatId !== group;
    let saved = false;
    if (!preview) {
      try {
        await save({ ...state, matches: state.matches.map((x) => (x.id === match.id ? { ...x, teams } : x)), version: (state.version || 0) + 1, updatedAt: new Date().toISOString() });
        saved = true;
      } catch (err) { console.error('[zalo-webhook] could not save the random teams'); }
    }
    const text = `Đội hình random cho trận ${when} (${saved ? 'đã lưu vào trận ✅' : preview ? 'demo' : 'chưa lưu được, thử lại sau nha'})\n🧤 Thủ môn: ${keepers.map((m) => `${m.name} (số ${m.number})`).join(', ')}`;
    // every random also draws two different club crests and another background
    const rnd = deps.rand || Math.random;
    const crests = [...CREST_IDS].sort(() => rnd() - 0.5).slice(0, 2);
    const bg = BG_KEYS[Math.floor(rnd() * BG_KEYS.length)];
    return { chatId, text, photo: `/api/lineup?m=${encodeURIComponent(match.id)}&x=${teams.map((t) => t.join(',')).join('|')}&l1=${crests[0]}&l2=${crests[1]}&bg=${bg}${preview ? '&demo=1' : ''}`, fallback: text };
  }

  // "show đội hình": send the picture of both teams of the next match
  if (lineupIntent(body)) {
    const state = await (deps.loadState || loadState)();
    const match = nextLinedUp(state, deps.now ? new Date(deps.now).getTime() : Date.now());
    if (!match) return { chatId, text: 'Chưa có trận sắp tới nào được chia đội. Vào tab "Chia đội" trên website chia rồi lưu vào trận nha.' };
    return { chatId, text: `Đội hình ${[whenText(match.date), match.location].filter(Boolean).join(' · ')}`, photo: `/api/lineup?m=${encodeURIComponent(match.id)}` };
  }

  // "đánh giá sức mạnh 2 đội, ai toả sáng": scouting report of the next lined-up match
  if (resultIntent(body)) {
    const st = await (deps.loadState || loadState)();
    if (!namesMember(st, body)) { const photo = resultPhoto(st); return photo ? { chatId, text: '', photo, fallback: resultText(st) } : { chatId, text: resultText(st) }; }
  }
  if (ROLLPIT_COMMAND.test(body)) return { chatId, ...(await rollPitch(body, message, deps)) };
  if (pickIntent(body)) return { chatId, text: pickAnswer(await (deps.loadState || loadState)(), body, deps.now ? new Date(deps.now).getTime() : Date.now()) };
  if (teamIntent(body)) {
    const st = await (deps.loadState || loadState)();
    const at = deps.now ? new Date(deps.now).getTime() : Date.now();
    const text = teamAnswer(st, body, at);
    const m = nextLinedUp(st, at);
    return m && /\bdoi (1|2|mot|hai)\b/.test(norm(body)) ? { chatId, text: '', photo: `/api/lineup?m=${encodeURIComponent(m.id)}&t=${/\bdoi (1|mot)\b/.test(norm(body)) ? 1 : 2}`, fallback: text } : { chatId, text };
  }
  if (placeIntent(body)) return { chatId, text: placeAnswer(await (deps.loadState || loadState)(), body, deps.now ? new Date(deps.now).getTime() : Date.now()) };
  if (matchupIntent(body)) {
    const st = await (deps.loadState || loadState)();
    const at = deps.now ? new Date(deps.now).getTime() : Date.now();
    const text = matchupAnswer(st, body, at);
    const photo = matchupPhoto(st, body, at);
    return photo ? { chatId, text: '', photo, fallback: text } : { chatId, text };
  }

  // "gif" / "gif mèo": a random GIF into the group (own small limit so Giphy is not hammered)
  if (gifIntent(body)) {
    const slow = await (deps.gifLimit || ((key) => hitLimit('zalo-gif', key, GIF_LIMIT)))(chatId);
    if (!slow.allowed) return { chatId, text: 'Từ từ thôi, GIF hết hơi rồi 😅 Đợi chút rồi xin tiếp nha.' };
    const topic = gifTopic(body);
    let gif = null;
    try { gif = await randomGif(gifTag(topic, deps.rand), { fetchImpl: deps.fetchImpl, key: deps.giphyKey }); } catch (err) { console.error('[zalo-webhook] gif failed'); }
    if (gif && gif.missingKey) return { chatId, text: 'Bot chưa được cấp khóa Giphy nên chưa gửi GIF được 🙏' };
    if (!gif) return { chatId, text: `Không tìm được GIF${topic ? ` “${topic}”` : ''}, thử chủ đề khác nha.` };
    return { chatId, text: '', photo: gif.url, fallback: `🎲 GIF ngẫu nhiên${topic ? `: ${topic}` : ''}\n${gif.page}` };
  }

  // asking the same thing again and again (3rd time within the window): no answer, just a tease
  const asker = `${str(from.id, 100) || str(from.display_name, 100)}|${chatId}|${normalize(body)}`;
  const repeat = await (deps.repeat || ((key) => hitLimit('zalo-repeat', key, REPEAT)))(asker);
  if (!repeat.allowed) return { chatId, text: REPEAT_REPLY, photo: REPEAT_PHOTO };

  // everyday questions with a free, exact source (weather, air, lunar calendar, holidays, news, currency, history): no Gemini
  const info = await routeInfo(body, { fetchImpl: deps.fetchImpl, now: deps.now, env: deps.infoEnv, loadState: deps.loadState || loadState });
  if (info) return { chatId, text: info };

  const reply = await replyForMessage(message, { loadState: deps.loadState || loadState, now: deps.now });
  if (!reply) return null;
  // "thông tin <tên>": the member's photo goes along with the profile text
  let photo = '';
  let titlesPic = '';
  let sticker = '';
  try { { const st = await (deps.loadState || loadState)(); sticker = lowFundSticker(body, st, from.display_name, str(from.id, 100), deps.rand); titlesPic = titlesPhoto(body, st, from.display_name, str(from.id, 100)) || shirtPhoto(body, st); photo = titlesPic || lastMatchPhoto(body, st, from.display_name, str(from.id, 100), deps.now ? new Date(deps.now).getTime() : Date.now()) || memberPhoto(body, st, from.display_name, str(from.id, 100)) || rankingPhoto(body, st); } } catch (err) { /* text alone */ }
  // nobody understood the question: the grumpy line comes with a grumpy GIF (short wait, text alone if it fails)
  if (!photo && FALLBACKS.includes(reply)) {
    try {
      const gif = await randomGif(GRUMPY[Math.floor((deps.rand || Math.random)() * GRUMPY.length)], { fetchImpl: deps.fetchImpl, key: deps.giphyKey, timeoutMs: 2500 });
      if (gif && gif.url) return { chatId, text: reply, photo: gif.url, fallback: reply };
    } catch (err) { /* text alone */ }
  }
  // "tôi là ai": the card says it all, no caption (the text only goes out if the picture cannot)
  // someone swears at / insults the bot: its own sticker set
  if (!sticker && INSULT_KINDS.includes(matchBotReply(body).kind)) sticker = pickSticker('insult', deps.rand);
  // a fund question about a member: a sticker goes out after the answer (one for under 50k, another for 50k and up)
  const extra = sticker ? { sticker } : {};
  if (photo && titlesPic) return { chatId, text: '', photo, fallback: reply, ...extra };
  // the leaderboard picture already lists everyone: no text under it (it only goes out if the picture cannot)
  if (photo.startsWith('/api/ranking')) return { chatId, text: '', photo, fallback: reply, ...extra };
  if (photo && isWhoAmI(body)) return { chatId, text: '', photo, fallback: reply, ...extra };
  return photo ? { chatId, text: reply, photo, ...extra } : { chatId, text: reply, ...extra };
}

async function handler(req, res) {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
    if (!secretOk(req)) return send(res, 403, { message: 'Unauthorized' });

    const flood = await hitLimit('zalo-flood', 'webhook', FLOOD);
    if (!flood.allowed) return send(res, 200, { ok: true });

    const event = await readBody(req, MAX_BODY_BYTES);
    if (process.env.ZALO_WEBHOOK_DEBUG === '1' && event && typeof event === 'object') {
      const m = event.message || {};
      // Shape only: field names and chat type, no message content or ids.
      console.log('[zalo-webhook] event', event.event_name, 'keys:', Object.keys(m).join(','), 'chat_type:', m.chat && m.chat.chat_type, 'is_bot:', m.from && m.from.is_bot);
    }

    const action = await handleEvent(event);
    if (action && (process.env.ZALO_BOT_TOKEN || '').trim()) {
      try {
        const base = siteUrl().replace(/\/+$/, '');
        let sent = false;
        if (action.photo && (base || /^https:\/\//.test(action.photo))) {
          try { sent = await sendPhoto(/^https:\/\//.test(action.photo) ? action.photo : `${base}${action.photo}`, action.text, globalThis.fetch, action.chatId); } catch (err) {
            console.error('[zalo-webhook] photo reply failed');
            // Timed out: Zalo already has the request and usually still posts the picture, so no duplicate text
            if (err && err.name === 'AbortError') sent = true;
          }
        }
        if (!sent) await sendText(action.fallback || action.text, globalThis.fetch, action.chatId); // no picture possible: the text alone
        if (action.sticker) {
          try { await sendSticker(action.sticker, globalThis.fetch, action.chatId); } catch (err) { console.error('[zalo-webhook] sticker failed'); }
        }
      } catch (err) {
        console.error('[zalo-webhook] reply failed:', err && err.name === 'AbortError' ? 'timeout' : 'network error');
      }
    }
    // Always 2xx for authenticated events so Zalo does not treat us as down.
    return send(res, 200, { ok: true });
  } catch (err) {
    if (err instanceof RequestError) return send(res, err.status, { error: err.code });
    console.error('[zalo-webhook] unexpected error');
    return send(res, 200, { ok: true });
  }
}

module.exports = handler;
module.exports.handleEvent = handleEvent;
module.exports.lineupIntent = lineupIntent;
module.exports.randomLineupIntent = randomLineupIntent;
module.exports.keeperIntent = keeperIntent;
module.exports.goalIntent = goalIntent;
