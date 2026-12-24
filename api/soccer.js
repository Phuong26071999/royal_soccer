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
 * Logging in with a code confirmed by the Zalo bot (see _lib/auth.js); GET also answers { me, login }:
 * POST { action: "login_start" }          -> 200 { code, expiresAt, expiresIn } + sc_login cookie (this browser only)
 * POST { action: "login_status" }         -> 200 { status: pending|confirmed|expired, member? }
 * POST { action: "login_finish", accept } -> 200 { me } + sc_session cookie (accept=false throws the code away)
 * POST { action: "logout" }               -> 200 { ok }
 * POST { action: "zalo_link", memberId, op: approve|unlink } (admin PIN) -> 200 { member, version }
 * POST { action: "member_logout", memberId } (admin PIN) -> 200 { ok }: ends every session of that member
 *
 * Anyone can read and edit members, teams and the schedule. Changes to the
 * fund (payments, fee, expenses) need the admin PIN (SOCCER_ADMIN_PIN env var);
 * the server checks this by comparing the fund before and after, so it can't
 * be bypassed from the client. Failed PIN attempts and writes are rate limited.
 */

const { RequestError, send, getClientIp, readBody, assertJsonRequest } = require('./_lib/http');
const { hitLimit, redisEnvNames } = require('./_lib/rateLimit');
const { requireAdmin, adminPin } = require('./_lib/adminAuth');
const { ValidationError, logScore, withLogTotals, validateState, keepServerFields, hideRankVotes, publicState, loadState, saveState, getBackend, parseSheet, videoForSheet, loadHighlights, saveHighlights } = require('./_lib/soccerStore');
const { defaultKv } = require('./_lib/kv');
const auth = require('./_lib/auth');

const { notifyMatchChanges, sendReminder, sendFundReminder, unpaidMembers, vnMonth } = require('./_lib/zaloNotify');

const MAX_BODY_BYTES = 128 * 1024;
// Open edits are unauthenticated, so cap them per client to stop spam.
// One Zalo reminder per match per window, and a per-client cap, so the button can't spam the group.
const REMIND_MATCH_LIMIT = { limit: 1, windowSeconds: 10 * 60 };
const REMIND_CLIENT_LIMIT = { limit: 10, windowSeconds: 60 * 60 };
const WRITE_LIMIT = { limit: 120, windowSeconds: 10 * 60 };
// new login codes per client (each one is kept for 2 minutes)
const LOGIN_START_LIMIT = { limit: 10, windowSeconds: 10 * 60 };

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
  not_linked: 'This member has not linked a Zalo account yet.',
  conflict: 'Someone else saved changes first. The latest data has been loaded.',
  storage_error: 'Could not reach the database. Please try again.',
  internal_error: 'Something went wrong. Please try again later.',
  login_expired: 'The login code expired. Get a new one.',
  login_pending: 'The code has not been confirmed by the bot yet.',
  login_denied: 'This login is no longer allowed. Get a new code.',
};

function sendError(res, status, code, extra = {}, headers) {
  send(res, status, { error: { code, message: MESSAGES[code] || MESSAGES.internal_error, ...extra } }, headers);
}

/** Snapshot of the fund account (deposits, waiting requests, expenses, monthly fee), used to detect fund changes. */
function fundKey(s) {
  // fixed field order, so the same data always gives the same key
  const pick = (items, keys) => [...(items || [])].sort((x, y) => String(x.id).localeCompare(String(y.id))).map((x) => keys.map((k) => x[k] ?? ''));
  const money = ['id', 'memberId', 'amount', 'month', 'at', 'note'];
  return JSON.stringify([s.fundFee, pick(s.deposits, money), pick(s.pending, money), pick(s.expenses, ['id', 'date', 'note', 'amount', 'matchId'])]);
}

/** The goal log (without its derived commentary), the per-player stats and the MVP of every match: changing them from the site needs the admin login. */
function logKey(s) {
  return JSON.stringify([...(s.matches || [])].sort((x, y) => String(x.id).localeCompare(String(y.id))).map((m) => [m.id, (m.goalLog || []).map(({ note, ...e }) => e), m.stats || {}, m.mvp || '']));
}

const memberIdOf = (body) => {
  const id = typeof body.memberId === 'string' ? body.memberId : '';
  if (!/^[a-z0-9-]{1,40}$/.test(id)) throw new RequestError(400, 'invalid_request');
  return id;
};

const LOGIN_ACTIONS = {
  async login_start(req, res) {
    const client = await hitLimit('soccer-login', getClientIp(req), LOGIN_START_LIMIT);
    if (!client.allowed) throw Object.assign(new RequestError(429, 'rate_limited'), { retryAfter: client.retryAfter });
    const out = await auth.startLogin({ kv: defaultKv(), req });
    return send(res, 200, { code: out.code, expiresAt: out.expiresAt, expiresIn: out.expiresIn }, { 'Set-Cookie': out.cookies });
  },
  async login_status(req, res) {
    return send(res, 200, await auth.loginStatus({ kv: defaultKv(), req, state: await loadState() }));
  },
  async login_finish(req, res, body) {
    const out = await auth.finishLogin({ kv: defaultKv(), req, state: await loadState(), accept: body.accept === true });
    return send(res, 200, { me: out.me }, { 'Set-Cookie': out.cookies });
  },
  async logout(req, res) {
    const out = await auth.logout({ kv: defaultKv(), req });
    return send(res, 200, { ok: true }, { 'Set-Cookie': out.cookies });
  },
  /** The admin approves a member's Zalo link (needed to log in), or removes it (also ends their sessions). */
  async zalo_link(req, res, body) {
    await requireAdmin(req);
    const memberId = memberIdOf(body);
    if (body.op !== 'approve' && body.op !== 'unlink') throw new RequestError(400, 'invalid_request');
    const current = await loadState();
    const existing = current.members.find((m) => m.id === memberId);
    if (!existing) throw new RequestError(404, 'not_found');
    if (body.op === 'approve' && !existing.zaloId) throw new RequestError(409, 'not_linked');
    const { zaloVerified, ...rest } = existing;
    const member = body.op === 'approve' ? { ...rest, zaloVerified: true } : { ...rest, zaloId: '', zaloName: '' };
    const next = { ...current, version: current.version + 1, updatedAt: new Date().toISOString(), members: current.members.map((m) => (m.id === memberId ? member : m)) };
    await saveState(next);
    if (body.op === 'unlink') await auth.revokeMember(defaultKv(), memberId);
    return send(res, 200, { member: hideRankVotes(member), version: next.version });
  },
  async member_logout(req, res, body) {
    await requireAdmin(req);
    await auth.revokeMember(defaultKv(), memberIdOf(body));
    return send(res, 200, { ok: true });
  },
};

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
      const kv = defaultKv();
      let me = null;
      try { const member = await auth.currentMember({ kv, req, state }); me = member ? auth.publicMember(member) : null; } catch (err) { console.error('[soccer] could not read the session'); }
      const body = { state: publicState(state, me && me.id), highlights, writable, fundPin: writable && Boolean(adminPin()), storage: backend ? backend.type : 'none', login: Boolean(kv), me };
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
      if (typeof body.action === 'string' && LOGIN_ACTIONS[body.action]) return await LOGIN_ACTIONS[body.action](req, res, body);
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
    const current = await loadState();
    // the Zalo link and the title votes are written only by the bot / the vote endpoint, never by a full save
    const clean = keepServerFields(validateState(body.state), current);
    // the viewer's own rank votes come back with the state (no session, or no login store: none)
    const viewer = await auth.currentMember({ kv: defaultKv(), req, state: current }).then((m) => (m ? m.id : ''), () => '');
    if (body.version !== current.version) {
      return sendError(res, 409, 'conflict', { state: publicState(current, viewer) });
    }
    if (fundKey(clean) !== fundKey(current) || logKey(clean) !== logKey(current)) {
      await requireAdmin(req);
    } else {
      const writes = await hitLimit('soccer-write', getClientIp(req), WRITE_LIMIT);
      if (!writes.allowed) throw Object.assign(new RequestError(429, 'rate_limited'), { retryAfter: writes.retryAfter });
    }
    // the Zalo link belongs to the bot ("tôi là …"): a site save keeps what is stored, never what the client sent
    const linked = new Map(current.members.map((m) => [m.id, m]));
    clean.members = clean.members.map((m) => ({ ...m, zaloName: (linked.get(m.id) || {}).zaloName || '', zaloId: (linked.get(m.id) || {}).zaloId || '' }));
    // the score is not editable from the site: it is counted from the goal log (so are the goals and assists of that match), else it keeps the stored value (a new match starts empty)
    const before = new Map(current.matches.map((m) => [m.id, m]));
    clean.matches = clean.matches.map((m) => { const { mvpVotes, pitchTeam, ...rest } = m; const was = before.get(m.id) || {}; return { ...rest, ...(was.mvpVotes ? { mvpVotes: was.mvpVotes } : {}), ...(was.pitchTeam ? { pitchTeam: was.pitchTeam } : {}) }; }).map((m) => withLogTotals({ ...m, score: logScore(m) || (before.has(m.id) ? before.get(m.id).score || '' : '') }, clean.members));
    const next = { version: current.version + 1, updatedAt: new Date().toISOString(), ...clean };
    await saveState(next);
    // Saved for real: announce created/deleted matches. Never throws, never blocks the save result.
    await notifyMatchChanges(current.matches, next.matches);
    return send(res, 200, { state: publicState(next, viewer) });
  } catch (err) {
    if (err instanceof RequestError) {
      const headers = { ...(err.retryAfter ? { 'Retry-After': String(err.retryAfter) } : {}), ...(err.cookies ? { 'Set-Cookie': err.cookies } : {}) };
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
