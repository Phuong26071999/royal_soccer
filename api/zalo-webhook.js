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
const { sendText, sendPhoto } = require('./_lib/zaloNotify');
const { replyForMessage, isBotMentioned, parse, siteUrl, normalize } = require('./_lib/zaloBot');
const { loadState, saveState, getBackend } = require('./_lib/soccerStore');
const { scheduleIntent, createMatch } = require('./_lib/zaloSchedule');
const { upcomingMatch, nextLinedUp, randomTeams, whenText } = require('./_lib/lineupImage');
const { goldIntent, goldAnswer } = require('./_lib/zaloGold');
const { imageKeyword, imageAnswer } = require('./_lib/zaloImage');
const { routeInfo } = require('./_lib/infoRouter');
const { nudgeIntent, planNudge } = require('./_lib/zaloNudge');
const { memberPhoto, rankingPhoto, lastMatchPhoto, titlesPhoto, shirtPhoto, isWhoAmI, norm } = require('./_lib/zaloData');
const { gifIntent, gifTopic, gifTag, randomGif, GRUMPY } = require('./_lib/zaloGif');
const { matchupIntent, matchupAnswer, matchupPhoto, placeIntent, placeAnswer, pickIntent, pickAnswer, pitchIntent, pitchAnswer, pitchFlips, teamIntent, teamAnswer } = require('./_lib/zaloMatchup');
const { resultIntent, resultText, resultPhoto, namesMember } = require('./_lib/zaloResult');
const { FALLBACKS } = require('./_lib/zaloSmartReplies');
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

/** "random đội hình", "xáo trộn đội hình": reshuffle the lineup of the upcoming match. */
const randomLineupIntent = (body) => { const t = normalize(body); return t.includes('doihinh') && /random|ngaunhien|xaotron|xao|tron/.test(t); };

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
  if (!isBotMentioned(message)) return null;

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
  if (goldIntent(body)) return { chatId, text: await goldAnswer({ fetchImpl: deps.fetchImpl, now: deps.now }) };
  // "nhắc Hùng đóng quỹ" must be checked before the payment flow below (it also contains "đóng quỹ")
  if (nudgeIntent(body)) return { chatId, ...(await nudgeMember(body, message, deps)) };
  if (scheduleIntent(body)) return { chatId, text: await createScheduledMatch(body, message, deps) };
  // "tôi là Kane": links only when it names a member, otherwise it is an ordinary sentence
  if (selfIntro(body) && resolveTarget(await (deps.loadState || loadState)(), body).target) return { chatId, text: await linkZaloName(body, message, deps) };
  if (linkIntent(body)) return { chatId, text: await linkZaloName(body, message, deps) };
  if (addFundIntent(body)) return { chatId, text: await recordFundPayment(body, message, deps, 'add') };
  if (confirmIntent(body)) return { chatId, text: await recordFundPayment(body, message, deps, 'confirm') };
  if (paidIntent(body)) return { chatId, text: await recordFundPayment(body, message, deps, 'paid') };

  // "random đội hình": reshuffle the players of the upcoming match (nothing is saved); no upcoming match -> say so
  if (randomLineupIntent(body)) {
    const state = await (deps.loadState || loadState)();
    const match = upcomingMatch(state, deps.now ? new Date(deps.now).getTime() : Date.now());
    if (!match) return { chatId, text: 'Hiện chưa có trận sắp tới nào nên mình chưa random đội hình được. Tạo lịch trận trước rồi nhắn lại nha 📅' };
    const when = [whenText(match.date), match.location].filter(Boolean).join(' · ');
    const teams = randomTeams(state, match, deps.rand);
    if (!teams) return { chatId, text: `Trận ${when} chưa có ai tham gia để random. Điểm danh người đá ở thẻ trận trên website rồi nhắn lại nha.` };
    const text = `Đội hình random cho trận ${when} (chưa lưu, chốt trên website nha)`;
    return { chatId, text, photo: `/api/lineup?m=${encodeURIComponent(match.id)}&x=${teams.map((t) => t.join(',')).join('|')}`, fallback: text };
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
  if (pitchIntent(body)) { const f = pitchFlips(); const text = pitchAnswer(f); return { chatId, text: '', photo: `/api/pitch?f=${f}`, fallback: text }; }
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
  const info = await routeInfo(body, { fetchImpl: deps.fetchImpl, now: deps.now, env: deps.infoEnv });
  if (info) return { chatId, text: info };

  const reply = await replyForMessage(message, { loadState: deps.loadState || loadState, now: deps.now });
  if (!reply) return null;
  // "thông tin <tên>": the member's photo goes along with the profile text
  let photo = '';
  let titlesPic = '';
  try { { const st = await (deps.loadState || loadState)(); titlesPic = titlesPhoto(body, st, from.display_name, str(from.id, 100)) || shirtPhoto(body, st); photo = titlesPic || lastMatchPhoto(body, st, from.display_name, str(from.id, 100), deps.now ? new Date(deps.now).getTime() : Date.now()) || memberPhoto(body, st, from.display_name, str(from.id, 100)) || rankingPhoto(body, st); } } catch (err) { /* text alone */ }
  // nobody understood the question: the grumpy line comes with a grumpy GIF (short wait, text alone if it fails)
  if (!photo && FALLBACKS.includes(reply)) {
    try {
      const gif = await randomGif(GRUMPY[Math.floor((deps.rand || Math.random)() * GRUMPY.length)], { fetchImpl: deps.fetchImpl, key: deps.giphyKey, timeoutMs: 2500 });
      if (gif && gif.url) return { chatId, text: reply, photo: gif.url, fallback: reply };
    } catch (err) { /* text alone */ }
  }
  // "tôi là ai": the card says it all, no caption (the text only goes out if the picture cannot)
  if (photo && titlesPic) return { chatId, text: '', photo, fallback: reply };
  if (photo && isWhoAmI(body)) return { chatId, text: '', photo, fallback: reply };
  return photo ? { chatId, text: reply, photo } : { chatId, text: reply };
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
