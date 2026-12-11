'use strict';

/**
 * Tiny key/value store with expiry, for short-lived records (login codes, sessions).
 * Same storage as the page data: Upstash Redis when configured, else .data/kv.json locally.
 * Deployed without Redis there is no store (null) and logging in is off.
 * Values are JSON. memoryKv() is an in-process store for tests.
 */

const fs = require('fs');
const path = require('path');
const { getBackend, redisCommand } = require('./soccerStore');

const KV_FILE = path.join(__dirname, '..', '..', '.data', 'kv.json');

function redisKv(redis) {
  return {
    async get(key) {
      const raw = await redisCommand(redis, ['GET', key]);
      return raw ? JSON.parse(raw) : null;
    },
    /** nx: only when the key does not exist yet. Returns true when written. */
    async set(key, value, ttlSeconds, { nx = false } = {}) {
      const cmd = ['SET', key, JSON.stringify(value), 'EX', String(Math.max(1, Math.ceil(ttlSeconds)))];
      if (nx) cmd.push('NX');
      return (await redisCommand(redis, cmd)) === 'OK';
    },
    async del(key) {
      await redisCommand(redis, ['DEL', key]);
    },
  };
}

/** Keys with an expiry time, kept in a plain object (memory) or a JSON file (local dev). */
function mapKv(read, write, now = () => Date.now()) {
  const live = (all, key) => {
    const e = all[key];
    if (e && e.exp > now()) return e;
    if (e) delete all[key];
    return null;
  };
  return {
    async get(key) {
      const e = live(read(), key);
      return e ? JSON.parse(JSON.stringify(e.v)) : null;
    },
    async set(key, value, ttlSeconds, { nx = false } = {}) {
      const all = read();
      if (nx && live(all, key)) return false;
      all[key] = { v: JSON.parse(JSON.stringify(value)), exp: now() + ttlSeconds * 1000 };
      write(all);
      return true;
    },
    async del(key) {
      const all = read();
      delete all[key];
      write(all);
    },
  };
}

function fileKv() {
  const read = () => {
    try { return JSON.parse(fs.readFileSync(KV_FILE, 'utf8')); } catch (err) { return {}; }
  };
  const write = (all) => {
    fs.mkdirSync(path.dirname(KV_FILE), { recursive: true });
    fs.writeFileSync(KV_FILE, JSON.stringify(all));
  };
  return mapKv(read, write);
}

function memoryKv(now) {
  const all = {};
  return mapKv(() => all, () => {}, now);
}

/** The store for this environment, or null (deployed without Redis). */
function defaultKv(env = process.env) {
  const backend = getBackend(env);
  if (!backend) return null;
  return backend.type === 'redis' ? redisKv(backend.redis) : fileKv();
}

module.exports = { defaultKv, memoryKv };
