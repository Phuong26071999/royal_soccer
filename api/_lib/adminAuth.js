'use strict';

const crypto = require('crypto');
const { RequestError, getClientIp } = require('./http');
const { hitLimit } = require('./rateLimit');
const { getBackend } = require('./soccerStore');

const PIN_LIMIT = { limit: 5, windowSeconds: 15 * 60 };

const sha = (value) => crypto.createHash('sha256').update(String(value)).digest();
const adminPin = () => (process.env.SOCCER_ADMIN_PIN || '').trim();

/** Throws unless the request carries the admin PIN (X-Admin-Pin header); failures are rate limited. */
async function requireAdmin(req) {
  const expected = adminPin();
  if (!expected || !getBackend()) throw new RequestError(403, expected ? 'read_only' : 'fund_locked');

  const ip = getClientIp(req);
  const room = await hitLimit('soccer-pin', ip, { ...PIN_LIMIT, peek: true });
  if (!room.allowed) throw Object.assign(new RequestError(429, 'pin_locked'), { retryAfter: room.retryAfter });

  const given = String(req.headers['x-admin-pin'] || '').trim();
  if (!given || !crypto.timingSafeEqual(sha(given), sha(expected))) {
    await hitLimit('soccer-pin', ip, PIN_LIMIT);
    throw new RequestError(401, 'wrong_pin');
  }
}

module.exports = { requireAdmin, adminPin };
