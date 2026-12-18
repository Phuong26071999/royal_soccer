'use strict';

/**
 * Keyword replies for the Zalo bot ("@Bot David Truong help").
 * Pure functions, no I/O: easy to test and to extend. To add a command, add an
 * entry to COMMANDS (key = what people type, accents/case/spaces ignored).
 */

/** Lowercase, strip Vietnamese accents (đ -> d) and everything except letters/digits. */
function normalize(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

const botName = () => (process.env.ZALO_BOT_NAME || 'Bot David Truong').trim();
const siteUrl = () => {
  const explicit = (process.env.ZALO_SITE_URL || '').trim();
  if (explicit) return explicit;
  const vercel = (process.env.VERCEL_PROJECT_PRODUCTION_URL || '').trim();
  return vercel ? `https://${vercel}` : '';
};

/** key -> { aliases, reply }. Replies are functions so they read env at call time. */
const COMMANDS = {
  help: {
    aliases: ['trogiup', 'huongdan', 'lenh', 'menu'],
    reply: () => require('./zaloSmartReplies').helpText({ websiteUrl: siteUrl() }),
  },
  lichhen: {
    aliases: ['lich', 'lichda', 'lichhendabong'],
    reply: () => (siteUrl() ? `📅 Xem lịch đá tại:\n${siteUrl()}` : '📅 Chưa cấu hình địa chỉ website (ZALO_SITE_URL).'),
  },
  website: {
    aliases: ['web', 'trang', 'link'],
    reply: () => (siteUrl() ? `🌐 Website:\n${siteUrl()}` : '🌐 Chưa cấu hình địa chỉ website (ZALO_SITE_URL).'),
  },
  lienhe: {
    aliases: ['contact', 'hotline', 'sdt'],
    reply: () => `📞 Liên hệ:\n${(process.env.ZALO_CONTACT_INFO || '').trim() || 'Chưa cấu hình thông tin liên hệ (ZALO_CONTACT_INFO).'}`,
  },
};

/** True when the message addresses the bot: contains "@<bot name>" (accents/case/spacing ignored). */
function isMentioned(text) {
  const name = normalize(botName());
  const flat = String(text || '');
  const at = flat.indexOf('@');
  if (!name || at === -1) return false;
  return normalize(flat.slice(at)).startsWith(name);
}

/** Text after removing "@<bot name>" (works with any spacing/accents the user typed). */
function stripMention(text) {
  const str = String(text || '');
  const target = normalize(botName());
  const at = str.indexOf('@');
  if (at === -1) return str;
  // Walk forward until the normalized text typed after '@' covers the bot name.
  let acc = '';
  let i = at + 1;
  while (i < str.length && acc.length < target.length) {
    acc += normalize(str[i]);
    i += 1;
  }
  return `${str.slice(0, at)} ${str.slice(i)}`;
}

/**
 * Is the bot mentioned? Zalo's docs do not describe mention metadata, so this is defensive:
 *  1. If the message carries a mention-like array (any field named *mention* / *entit*), the
 *     bot counts as mentioned only when an item references the bot (ZALO_BOT_ID, or its name).
 *  2. With no such metadata, fall back to "@<bot name>" in the text.
 * Run with ZALO_WEBHOOK_DEBUG=1 to see which fields a real group message carries.
 */
function isBotMentioned(message) {
  const botId = (process.env.ZALO_BOT_ID || '').trim();
  const name = normalize(botName());
  const lists = Object.keys(message || {})
    .filter((k) => /mention|entit/i.test(k) && Array.isArray(message[k]));
  if (lists.length) {
    return lists.some((k) => message[k].some((item) => {
      const raw = JSON.stringify(item || {});
      return (botId && raw.includes(botId)) || normalize(raw).includes(name);
    }));
  }
  return isMentioned(message && message.text);
}

/** Fixed commands first (exact keyword), otherwise the friendly smart replies. */
function replyFor(text) {
  if (!isMentioned(text)) return null;
  return answer(text).text;
}

/** Strips the mention and returns { body, command } where command is a fixed keyword hit, if any. */
function parse(rawText) {
  const { stripBotMention } = require('./zaloSmartReplies');
  const body = stripMention(stripBotMention(rawText, [botName()]));
  const command = normalize(body);
  return { body, command, hit: Object.keys(COMMANDS).find((key) => key === command || COMMANDS[key].aliases.includes(command)) };
}

/** Synchronous answer from fixed keywords and the friendly rules (no live data). */
function answer(rawText) {
  const { getBotReply } = require('./zaloSmartReplies');
  const { body, command, hit } = parse(rawText);
  const text = !command ? COMMANDS.help.reply() : hit ? COMMANDS[hit].reply()
    : getBotReply(body, { websiteUrl: siteUrl(), contactInfo: (process.env.ZALO_CONTACT_INFO || '').trim() });
  return { text, body };
}

/**
 * Reply for a webhook message, or null (stay silent) when the bot is not mentioned.
 * Order: fixed keywords, then answers from the real data (deps.loadState), then the friendly rules.
 * If the data cannot be loaded the bot still answers from the friendly rules.
 */
async function replyForMessage(message, deps = {}) {
  if (!message || !isBotMentioned(message)) return null;
  const { command, hit, body } = parse(message.text);
  let loadedState = null;
  if (command && !hit && typeof deps.loadState === 'function') {
    try {
      const { dataReply } = require('./zaloData');
      loadedState = await deps.loadState();
      const found = dataReply(body, loadedState, {
        senderName: message.from && message.from.display_name,
        senderId: message.from && message.from.id != null ? String(message.from.id).slice(0, 100) : '',
        websiteUrl: siteUrl(),
        now: deps.now,
      });
      if (found) return found;
    } catch (err) {
      console.error('[zalo-bot] could not read data for the reply');
    }
  }
  if (!command || hit) return answer(message.text).text; // bare mention -> help, fixed keyword -> its reply

  // Friendly keyword rules next. A strong match answers right away and never costs an AI call.
  const matched = matchedRule(body);
  if (matched.matched && !matched.weak) return matched.reply;

  // No keyword matched (or only a broad one did): let the AI answer if it is configured, with the rule's
  // reply (or the generic fallback line) as the safety net when the AI cannot.
  try {
    const ai = deps.ai || require('./zaloAi');
    let siteContext = '';
    if (loadedState && (GROUP_AI_RULES.has(matched.kind) || GROUP_DATA_HINT.test(normalize(body)))) {
      const { buildSiteContext } = require('./zaloData');
      siteContext = buildSiteContext(loadedState, deps.now);
    }
    const out = await ai.aiReply(body, {
      chatId: message.chat && message.chat.id,
      userId: message.from && message.from.id,
      canned: matched.reply,
      ...(siteContext ? { siteContext } : {}),
      fetchImpl: deps.fetchImpl,
    });
    if (out) return out;
  } catch (err) {
    console.error('[zalo-bot] AI fallback failed');
  }
  return matched.reply;
}

const GROUP_AI_RULES = new Set(['schedule', 'appointment', 'teams', 'fund', 'attendance', 'venue', 'score', 'bring', 'late', 'absent']);
const GROUP_DATA_HINT = /(tran|lich|san|quy|doi|da|bong|thanhvien|ghiban|kientao|tiso|tyso|mvp|video|diemdanh|tien|sodu|web|giai)/;

/** Result of the friendly keyword rules: { matched, weak, reply }. */
function matchedRule(body) {
  const { matchBotReply } = require('./zaloSmartReplies');
  return matchBotReply(body, { websiteUrl: siteUrl(), contactInfo: (process.env.ZALO_CONTACT_INFO || '').trim() });
}

module.exports = { siteUrl, normalize, isMentioned, isBotMentioned, replyFor, replyForMessage, parse };
