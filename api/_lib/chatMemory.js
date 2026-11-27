'use strict';

/**
 * Short conversation memory for the AI replies: the last few turns per (chat, user), kept for 30 minutes.
 *
 * Uses the Upstash Redis the project already has (same env detection as rateLimit.js, no new service). Without
 * Redis it falls back to per-instance memory, so context may be lost between serverless instances; that only
 * makes the AI forget earlier turns, it never breaks a reply. Only chat text is stored (no names, no ids in
 * clear: the key is a hash), and only turns the AI itself answered.
 */

const crypto = require('crypto');
const { getRedisConfig } = require('./rateLimit');

const MAX_MESSAGES = 6; // 3 exchanges
const TTL_SECONDS = 30 * 60;
const MAX_TEXT = 400;
const TIMEOUT_MS = 1500;

const memory = new Map(); // key -> { items: [{role, text}], expiresAt }

const keyOf = (chatId, userId) => {
  const salt = process.env.RATE_LIMIT_SALT || 'royal-soccer';
  return `zalo:ctx:${crypto.createHash('sha256').update(`${salt}:${chatId}:${userId}`).digest('hex').slice(0, 24)}`;
};

const enabled = () => String(process.env.GEMINI_CONTEXT || 'true').toLowerCase() !== 'false';

async function redisPipeline(redis, commands) {
  const response = await fetch(`${redis.url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${redis.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Upstash responded ${response.status}`);
  return response.json();
}

/** [{ role: 'user' | 'model', text }] oldest first; [] when there is none or storage is unavailable. */
async function loadContext(chatId, userId, now = Date.now()) {
  if (!enabled()) return [];
  const key = keyOf(chatId, userId);
  const redis = getRedisConfig();
  if (redis) {
    try {
      const [res] = await redisPipeline(redis, [['LRANGE', key, '0', '-1']]);
      return (res.result || []).map((s) => JSON.parse(s)).filter((x) => x && (x.role === 'user' || x.role === 'model') && typeof x.text === 'string');
    } catch (err) {
      console.error('[zalo-ai] context store unavailable (continuing without context)');
      return [];
    }
  }
  const entry = memory.get(key);
  if (!entry || entry.expiresAt <= now) return [];
  return entry.items;
}

/** Appends one user message and the AI answer to the context. Never throws. */
async function saveTurn(chatId, userId, userText, modelText, now = Date.now()) {
  if (!enabled()) return;
  const items = [
    { role: 'user', text: String(userText).slice(0, MAX_TEXT) },
    { role: 'model', text: String(modelText).slice(0, MAX_TEXT) },
  ];
  const key = keyOf(chatId, userId);
  const redis = getRedisConfig();
  if (redis) {
    try {
      await redisPipeline(redis, [
        ['RPUSH', key, ...items.map((i) => JSON.stringify(i))],
        ['LTRIM', key, String(-MAX_MESSAGES), '-1'],
        ['EXPIRE', key, String(TTL_SECONDS)],
      ]);
    } catch (err) {
      console.error('[zalo-ai] could not save context');
    }
    return;
  }
  if (memory.size > 500) {
    for (const [k, v] of memory) if (v.expiresAt <= now) memory.delete(k);
  }
  const old = (memory.get(key) || { items: [], expiresAt: 0 });
  const prev = old.expiresAt > now ? old.items : [];
  memory.set(key, { items: [...prev, ...items].slice(-MAX_MESSAGES), expiresAt: now + TTL_SECONDS * 1000 });
}

function resetMemoryContext() {
  memory.clear();
}

module.exports = { loadContext, saveTurn, resetMemoryContext, MAX_MESSAGES };
