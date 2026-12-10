'use strict';

/**
 * Shared pieces of the free information services (weather, air, news, currency, calendar, history):
 *  - vnNow(): the date and time in Asia/Ho_Chi_Minh (Intl, no manual offset);
 *  - fetchData(): request with timeout and a limited retry (network errors, 429 and 5xx only);
 *  - cached(): two-level TTL cache: memory of the instance, then the existing Upstash Redis when configured
 *    (searchQuota.redisStore), so no new infrastructure and nothing paid.
 * Everything fetched here is untrusted data: callers validate the shape and clean text with cleanText().
 *
 * Env (all optional): INFO_CACHE=off disables the cache, INFO_CACHE_SCALE multiplies every TTL (default 1),
 * INFO_TIMEOUT_MS (default 2500) is the time allowed for one request.
 */

const quota = require('./searchQuota');

const DEFAULT_TZ = 'Asia/Ho_Chi_Minh';
const MAX_MEMORY_ENTRIES = 300;
const memory = new Map();

/** Date parts in Vietnam time for `now` (ms). weekday: 0 = Sunday ... 6 = Saturday. */
function vnNow(now = Date.now(), tz = DEFAULT_TZ) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short',
  }).formatToParts(new Date(now)).reduce((acc, p) => { acc[p.type] = p.value; return acc; }, {});
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  const p2 = (n) => String(n).padStart(2, '0');
  const year = Number(parts.year); const month = Number(parts.month); const day = Number(parts.day);
  const hour = Number(parts.hour); const minute = Number(parts.minute);
  return {
    year, month, day, hour, minute, weekday,
    date: { day, month, year },
    clock: `${p2(hour)}:${p2(minute)}`,
    label: `${p2(hour)}:${p2(minute)} ${p2(day)}/${p2(month)}/${year}`,
    iso: `${year}-${p2(month)}-${p2(day)}`,
  };
}

const config = (env = process.env) => ({
  cacheOn: String(env.INFO_CACHE || 'on').trim().toLowerCase() !== 'off',
  scale: Math.max(0, Number(env.INFO_CACHE_SCALE) || 1),
  timeoutMs: Math.max(500, Math.min(6000, parseInt(env.INFO_TIMEOUT_MS, 10) || 2500)),
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class ProviderError extends Error {
  constructor(provider, reason) { super(`${provider}: ${reason}`); this.provider = provider; this.reason = reason; }
}

/**
 * GET with timeout and at most `retries` extra tries. Resolves to parsed JSON, or to text when `as: 'text'`.
 * Throws ProviderError (never leaks the URL, which may contain the user's words).
 */
async function fetchData(provider, url, { fetchImpl = globalThis.fetch, as = 'json', headers = {}, retries = 1, env = process.env } = {}) {
  if (typeof fetchImpl !== 'function') throw new ProviderError(provider, 'no fetch');
  const { timeoutMs } = config(env);
  let last = 'error';
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, { signal: ctl.signal, headers: { 'User-Agent': 'royal-soccer-zalo-bot/1.0', ...headers } });
      if (res.ok) return as === 'text' ? await res.text() : await res.json();
      last = res.status === 429 ? 'rate limited' : `HTTP ${res.status}`;
      if (res.status !== 429 && res.status < 500) throw new ProviderError(provider, last); // 4xx: retrying will not help
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      last = err && err.name === 'AbortError' ? 'timeout' : 'network error';
    } finally {
      clearTimeout(timer);
    }
    if (attempt < retries) await sleep(150);
  }
  throw new ProviderError(provider, last);
}

/** Cache of produced values: memory first, then Redis (if configured). `ttl` is in seconds. */
async function cached(key, ttl, producer, { env = process.env, now = Date.now(), store } = {}) {
  const cfg = config(env);
  const seconds = Math.round(ttl * cfg.scale);
  if (!cfg.cacheOn || seconds <= 0) return producer();

  const hit = memory.get(key);
  if (hit && hit.until > now) return hit.value;

  let redis = store;
  if (redis === undefined) { try { redis = quota.redisStore(); } catch (err) { redis = null; } }
  if (redis) {
    try {
      const raw = await redis.get(`info:${key}`);
      if (raw) { const value = JSON.parse(raw); memory.set(key, { value, until: now + seconds * 1000 }); return value; }
    } catch (err) { /* the cache is only an optimisation */ }
  }

  const value = await producer();
  if (memory.size >= MAX_MEMORY_ENTRIES) memory.delete(memory.keys().next().value);
  memory.set(key, { value, until: now + seconds * 1000 });
  if (redis) { try { await redis.set(`info:${key}`, JSON.stringify(value), seconds); } catch (err) { /* ignore */ } }
  return value;
}

const clearCache = () => memory.clear();

/** Text from an external source made safe to repeat in the group: no control chars, no @mentions, bounded. */
function cleanText(value, max = 200) {
  return String(value || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/@/g, '')
    .replace(/Ð/g, 'Đ').replace(/ð/g, 'đ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

module.exports = { vnNow, fetchData, cached, clearCache, cleanText, isNum, ProviderError, config, DEFAULT_TZ };
