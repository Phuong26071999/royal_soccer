'use strict';

/**
 * /api/soccer — Vercel Serverless Function for the /soccer team page.
 *
 * GET                       -> 200 { state, writable, fundPin, highlights }
 * POST { action: "verify" } -> 200 { ok: true } when the X-Admin-Pin header is correct
 * POST { action: "highlights", sheet } (admin PIN) -> 200 { ok, videoId, matchId, score, goals }
 *                             goal-tracker publishes the goals of a match (see parseSheet); the video entry is
 *                             the one holding its YouTube links, and the sheet's score replaces the match score.
 * PUT  { version, state }   -> 200 { state } (saved), 409 { state } if someone saved first
 *
 * Anyone can read and edit members, teams and the schedule. Changes to the
 * fund (payments, fee, expenses) need the admin PIN (SOCCER_ADMIN_PIN env var);
 * the server checks this by comparing the fund before and after, so it can't
 * be bypassed from the client. Failed PIN attempts and writes are rate limited.
 */

const crypto = require('crypto');
const { RequestError, send, getClientIp, readBody, assertJsonRequest } = require('./_lib/http');
const { hitLimit, redisEnvNames } = require('./_lib/rateLimit');
const { ValidationError, validateState, loadState, saveState, getBackend, parseSheet, videoForSheet, loadHighlights, saveHighlights } = require('./_lib/soccerStore');

const { notifyMatchChanges, sendReminder, sendFundReminder, unpaidMembers, vnMonth } = require('./_lib/zaloNotify');

const MAX_BODY_BYTES = 128 * 1024;
const PIN_LIMIT = { limit: 5, windowSeconds: 15 * 60 };
// Open edits are unauthenticated, so cap them per client to stop spam.
// One Zalo reminder per match per window, and a per-client cap, so the button can't spam the group.
const REMIND_MATCH_LIMIT = { limit: 1, windowSeconds: 10 * 60 };
const REMIND_CLIENT_LIMIT = { limit: 10, windowSeconds: 60 * 60 };
const WRITE_LIMIT = { limit: 120, windowSeconds: 10 * 60 };

const MESSAGES = {
  method_not_allowed: 'Method not allowed.',
  forbidden_origin: 'Requests from this origin are not allowed.',
  unsupported_media_type: 'Content-Type must be application/json.',
  payload_too_large: 'The request is too large.',
  invalid_json: 'The request body is not valid JSON.',
  invalid_request: 'Invalid request.',
  read_only: 'Editing is not set up on this deployment.',
  fund_locked: 'Fund changes need the admin PIN.',
  rate_limited: 'Too many changes. Please wait a moment.',
  wrong_pin: 'Wrong PIN.',
  not_found: 'Match not found.',
  video_not_found: 'No video entry has these YouTube links. Add them in the Video tab first.',
  zalo_not_configured: 'Zalo notifications are not set up.',
  zalo_failed: 'Could not send the Zalo message.',
  remind_cooldown: 'A reminder was just sent.',
  all_paid: 'Everyone has paid this month.',
  pin_locked: 'Too many wrong PINs. Try again later.',
  conflict: 'Someone else saved changes first. The latest data has been loaded.',
  storage_error: 'Could not reach the database. Please try again.',
  internal_error: 'Something went wrong. Please try again later.',
};

function sendError(res, status, code, extra = {}, headers) {
  send(res, status, { error: { code, message: MESSAGES[code] || MESSAGES.internal_error, ...extra } }, headers);
}

const sha = (value) => crypto.createHash('sha256').update(String(value)).digest();
const adminPin = () => (process.env.SOCCER_ADMIN_PIN || '').trim();

/** Snapshot of the fund account (deposits, waiting requests, expenses, monthly fee), used to detect fund changes. */
function fundKey(s) {
  // fixed field order, so the same data always gives the same key
  const pick = (items, keys) => [...(items || [])].sort((x, y) => String(x.id).localeCompare(String(y.id))).map((x) => keys.map((k) => x[k] ?? ''));
  const money = ['id', 'memberId', 'amount', 'month', 'at', 'note'];
  return JSON.stringify([s.fundFee, pick(s.deposits, money), pick(s.pending, money), pick(s.expenses, ['id', 'date', 'note', 'amount', 'matchId'])]);
}

/** Throws unless the request carries the admin PIN; failures are rate limited. */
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

async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      // Highlights are an extra: the page still loads when they can't be read.
      const [state, highlights] = await Promise.all([loadState(), loadHighlights().catch((err) => {
        console.error('[soccer] could not read highlights:', err);
        return {};
      })]);
      const backend = getBackend();
      const writable = Boolean(backend);
      const body = { state, highlights, writable, fundPin: writable && Boolean(adminPin()), storage: backend ? backend.type : 'none' };
      // Setup hint when storage is missing: names only, never values.
      if (!backend) body.redisEnvFound = redisEnvNames();
      return send(res, 200, body);
    }

    if (req.method !== 'POST' && req.method !== 'PUT') {
      return sendError(res, 405, 'method_not_allowed', {}, { Allow: 'GET, POST, PUT' });
    }

    assertJsonRequest(req, MAX_BODY_BYTES);
    const body = await readBody(req, MAX_BODY_BYTES);
    if (!body || typeof body !== 'object') throw new RequestError(400, 'invalid_request');

    if (req.method === 'POST') {
      if (body.action === 'remind') {
        if (!getBackend()) throw new RequestError(403, 'read_only');
        const matchId = typeof body.matchId === 'string' ? body.matchId.slice(0, 80) : '';
        if (!matchId) throw new RequestError(400, 'invalid_request');
        const state = await loadState();
        const match = state.matches.find((m) => m.id === matchId);
        if (!match) throw new RequestError(404, 'not_found');
        const client = await hitLimit('soccer-remind-ip', getClientIp(req), REMIND_CLIENT_LIMIT);
        if (!client.allowed) throw Object.assign(new RequestError(429, 'rate_limited'), { retryAfter: client.retryAfter });
        const once = await hitLimit('soccer-remind', matchId, REMIND_MATCH_LIMIT);
        if (!once.allowed) throw Object.assign(new RequestError(429, 'remind_cooldown'), { retryAfter: once.retryAfter });
        const result = await sendReminder(match, state.members);
        if (result === 'not_configured') throw new RequestError(503, 'zalo_not_configured');
        if (result === 'failed') throw new RequestError(502, 'zalo_failed');
        return send(res, 200, { ok: true });
      }
      if (body.action === 'remind_fund') {
        // Fund data is PIN-protected, so the reminder needs the PIN too.
        await requireAdmin(req);
        const state = await loadState();
        if (!unpaidMembers(state).length) throw new RequestError(409, 'all_paid');
        const client = await hitLimit('soccer-remind-ip', getClientIp(req), REMIND_CLIENT_LIMIT);
        if (!client.allowed) throw Object.assign(new RequestError(429, 'rate_limited'), { retryAfter: client.retryAfter });
        const once = await hitLimit('soccer-remind-fund', 'all', REMIND_MATCH_LIMIT);
        if (!once.allowed) throw Object.assign(new RequestError(429, 'remind_cooldown'), { retryAfter: once.retryAfter });
        const result = await sendFundReminder(state);
        if (result === 'not_configured') throw new RequestError(503, 'zalo_not_configured');
        if (result === 'failed') throw new RequestError(502, 'zalo_failed');
        return send(res, 200, { ok: true });
      }
      if (body.action === 'highlights') {
        await requireAdmin(req);
        const sheet = parseSheet(body.sheet);
        const current = await loadState();
        const video = videoForSheet(current, sheet);
        if (!video) throw new RequestError(404, 'video_not_found');
        await saveHighlights(video.id, sheet);
        const score = `${sheet.score.A}-${sheet.score.B}`;
        const match = video.matchId && current.matches.find((m) => m.id === video.matchId);
        if (match && match.score !== score) {
          const matches = current.matches.map((m) => (m.id === match.id ? { ...m, score } : m));
          await saveState({ ...current, version: current.version + 1, updatedAt: new Date().toISOString(), matches });
        }
        return send(res, 200, { ok: true, videoId: video.id, matchId: match ? match.id : null, score, goals: sheet.goals.length });
      }
      if (body.action !== 'verify') throw new RequestError(400, 'invalid_request');
      await requireAdmin(req);
      return send(res, 200, { ok: true });
    }

    if (!getBackend()) throw new RequestError(403, 'read_only');
    const clean = validateState(body.state);
    const current = await loadState();
    if (body.version !== current.version) {
      return sendError(res, 409, 'conflict', { state: current });
    }
    if (fundKey(clean) !== fundKey(current)) {
      await requireAdmin(req);
    } else {
      const writes = await hitLimit('soccer-write', getClientIp(req), WRITE_LIMIT);
      if (!writes.allowed) throw Object.assign(new RequestError(429, 'rate_limited'), { retryAfter: writes.retryAfter });
    }
    const next = { version: current.version + 1, updatedAt: new Date().toISOString(), ...clean };
    await saveState(next);
    // Saved for real: announce created/deleted matches. Never throws, never blocks the save result.
    await notifyMatchChanges(current.matches, next.matches);
    return send(res, 200, { state: next });
  } catch (err) {
    if (err instanceof RequestError) {
      const headers = err.retryAfter ? { 'Retry-After': String(err.retryAfter) } : undefined;
      return sendError(res, err.status, err.code, {}, headers);
    }
    if (err instanceof ValidationError) {
      return sendError(res, 400, 'invalid_request', { detail: err.message });
    }
    console.error('[soccer] storage or unexpected error:', err);
    return sendError(res, 503, 'storage_error');
  }
}

module.exports = handler;
