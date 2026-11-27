'use strict';

/**
 * Application-level daily budget for Google Search grounding.
 *
 * This is OUR cap, not Google's quota:
 *  - Ours resets at midnight Asia/Ho_Chi_Minh (the key carries the Vietnam date) and counts "search units".
 *  - Google's own quota resets on its own schedule (midnight Pacific, i.e. 14:00-15:00 in Vietnam) and is
 *    enforced on Google's side. If Google answers 429 we stop searching for a while (block flag below).
 *
 * Storage: the project's Upstash Redis (same detection as rateLimit.js). It is shared by every serverless
 * instance, unlike a module variable. When Redis is not configured or unreachable the budget CANNOT be tracked,
 * so reserve() refuses: the bot never searches without being able to count (fail closed).
 *
 * Atomic reservation: reserve() does INCRBY first (atomic in Redis) and only then looks at the result. Two
 * messages arriving together can never both take the last unit: one sees count <= limit, the other sees
 * count > limit and gives its units back with DECRBY. settle() later replaces the reservation by the usage
 * the API response reports.
 */

const { getRedisConfig } = require('./rateLimit');

const TIMEOUT_MS = 1500;
const KEY_TTL_SECONDS = 2 * 24 * 3600;

/** "YYYY-MM-DD" in Vietnam time (UTC+7): the day the application cap belongs to. */
const vnDate = (now = Date.now()) => new Date(now + 7 * 3600 * 1000).toISOString().slice(0, 10);

const usedKey = (now) => `zalo:search:used:${vnDate(now)}`;
const BLOCK_KEY = 'zalo:search:blocked';

function redisStore(redis = getRedisConfig()) {
  if (!redis) return null;
  const run = async (commands) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(`${redis.url}/pipeline`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${redis.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(commands),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Upstash responded ${response.status}`);
      const results = await response.json();
      for (const entry of results) if (!entry || entry.error) throw new Error('Upstash command failed');
      return results.map((entry) => entry.result);
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    async incrBy(key, n, ttl) { const [value] = await run([['INCRBY', key, String(n)], ['EXPIRE', key, String(ttl)]]); return Number(value); },
    async get(key) { const [value] = await run([['GET', key]]); return value === null || value === undefined ? null : String(value); },
    async set(key, value, ttl) { await run([['SET', key, String(value), 'EX', String(ttl)]]); },
  };
}

/** Same interface in memory. For tests only: a module variable is NOT a reliable counter on Vercel. */
function memoryStore() {
  const data = new Map();
  return {
    async incrBy(key, n) { const next = (Number(data.get(key)) || 0) + n; data.set(key, next); return next; },
    async get(key) { return data.has(key) ? String(data.get(key)) : null; },
    async set(key, value) { data.set(key, String(value)); },
    data,
  };
}

/**
 * Takes `units` from today's budget.
 * @returns {Promise<{ok: true, units: number, key: string, used: number} | {ok: false, reason: 'exhausted'|'blocked'|'unavailable', used?: number}>}
 */
async function reserve({ limit, units = 1, store = redisStore(), now = Date.now() }) {
  if (!store) return { ok: false, reason: 'unavailable' };
  const key = usedKey(now);
  try {
    if (await store.get(BLOCK_KEY)) return { ok: false, reason: 'blocked' };
    const used = await store.incrBy(key, units, KEY_TTL_SECONDS);
    if (used > limit) {
      await store.incrBy(key, -units, KEY_TTL_SECONDS); // give the units back: this request did not get them
      return { ok: false, reason: 'exhausted', used: Math.min(used - units, limit) };
    }
    return { ok: true, units, key, used };
  } catch (err) {
    console.error('[zalo-search] quota store unavailable, search skipped');
    return { ok: false, reason: 'unavailable' };
  }
}

/** Replaces a reservation by the real usage (0 gives everything back). Never throws. */
async function settle(reservation, actualUnits, { store = redisStore() } = {}) {
  if (!reservation || !reservation.ok || !store) return;
  const delta = Math.max(0, Math.round(actualUnits)) - reservation.units;
  if (!delta) return;
  try {
    await store.incrBy(reservation.key, delta, KEY_TTL_SECONDS);
  } catch (err) {
    console.error('[zalo-search] could not settle search usage (the reservation stays counted)');
  }
}

/** Stops searching for `seconds` (Google refused: its quota is used up, or search is not available for this key). */
async function block(seconds, { store = redisStore() } = {}) {
  if (!store) return;
  try {
    await store.set(BLOCK_KEY, '1', seconds);
  } catch (err) {
    console.error('[zalo-search] could not store the search block');
  }
}

/** Today's usage (for diagnostics and tests). */
async function usage({ store = redisStore(), now = Date.now() } = {}) {
  if (!store) return null;
  try {
    return Number(await store.get(usedKey(now))) || 0;
  } catch (err) {
    return null;
  }
}

module.exports = { reserve, settle, block, usage, redisStore, memoryStore, vnDate, usedKey, BLOCK_KEY };
