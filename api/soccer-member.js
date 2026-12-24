'use strict';

/**
 * /api/soccer-member — update ONE member of the /soccer team page.
 *
 * PATCH (or POST/PUT) { id, patch: { name?, number?, tier?, goals?, assists?, avatar?, club?, clubName?, clubLogo?, avatarShape?, character?, clubColor? } }
 *   -> 200 { member, version }
 *
 * POST { id, vote: { title, on } } -> same reply: adds (on) or removes the vote of the LOGGED-IN member (session cookie,
 *   see _lib/auth.js) for a fun title of that member. 401 login_required without a session.
 *
 * POST { id, rankVote: 0..5, key } -> same reply: the logged-in member's D..S score for that member (0 takes it back)
 *   on one criterion: stamina, iq, shoot, pass, defend, build, skill, gk. The overall rank is worked out from all of them.
 *
 * Changing `tier` needs the admin PIN (X-Admin-Pin header).
 *
 * Only the named member changes: the patch is validated and merged onto the latest saved member, everything else
 * (other members, matches, funds…) is left exactly as it is. So editing a player never overwrites, or conflicts with,
 * someone else's changes elsewhere. Open to everyone like other member edits, rate limited per client.
 */

const { RequestError, send, getClientIp, readBody, assertJsonRequest } = require('./_lib/http');
const { hitLimit } = require('./_lib/rateLimit');
const { requireAdmin } = require('./_lib/adminAuth');
const { ValidationError, applyMemberPatch, applyTitleVote, applyRankVote, hideRankVotes, loadState, saveState, getBackend } = require('./_lib/soccerStore');
const { defaultKv } = require('./_lib/kv');
const { currentMember } = require('./_lib/auth');

const MAX_BODY_BYTES = 16 * 1024;
const WRITE_LIMIT = { limit: 120, windowSeconds: 10 * 60 };
// scoring the whole team is 4 taps a member, and teammates often share one wifi address; these need a login anyway
const RANK_LIMIT = { limit: 1000, windowSeconds: 10 * 60 };

const MESSAGES = {
  method_not_allowed: 'Method not allowed.',
  forbidden_origin: 'Requests from this origin are not allowed.',
  unsupported_media_type: 'Content-Type must be application/json.',
  payload_too_large: 'The request is too large.',
  invalid_json: 'The request body is not valid JSON.',
  invalid_request: 'Invalid request.',
  not_found: 'Member not found.',
  read_only: 'Editing is not set up on this deployment.',
  rate_limited: 'Too many changes. Please wait a moment.',
  fund_locked: 'Changing a tier needs the admin PIN.',
  wrong_pin: 'Wrong PIN.',
  pin_locked: 'Too many wrong PINs. Try again later.',
  storage_error: 'Could not reach the database. Please try again.',
  login_required: 'Log in to vote.',
};

function sendError(res, status, code, extra = {}, headers) {
  send(res, status, { error: { code, message: MESSAGES[code] || MESSAGES.storage_error, ...extra } }, headers);
}

async function handler(req, res) {
  try {
    if (!['PATCH', 'POST', 'PUT'].includes(req.method)) return sendError(res, 405, 'method_not_allowed', {}, { Allow: 'PATCH, POST, PUT' });
    if (!getBackend()) throw new RequestError(403, 'read_only');
    assertJsonRequest(req, MAX_BODY_BYTES);
    const body = await readBody(req, MAX_BODY_BYTES);
    const memberId = body && typeof body.id === 'string' ? body.id : '';
    if (!/^[a-z0-9-]{1,40}$/.test(memberId) || !(body.vote && typeof body.vote === 'object') && !(body.rankVote !== undefined) && (!body.patch || typeof body.patch !== 'object' || Array.isArray(body.patch))) throw new RequestError(400, 'invalid_request');

    const writes = body.rankVote !== undefined
      ? await hitLimit('soccer-rank', getClientIp(req), RANK_LIMIT)
      : await hitLimit('soccer-write', getClientIp(req), WRITE_LIMIT);
    if (!writes.allowed) throw Object.assign(new RequestError(429, 'rate_limited'), { retryAfter: writes.retryAfter });

    const current = await loadState();
    const existing = current.members.find((m) => m.id === memberId);
    if (!existing) throw new RequestError(404, 'not_found');
    // A member's tier is their rating: only the admin PIN may change it
    const voting = body.vote || body.rankVote !== undefined;
    if (!voting && 'tier' in body.patch && body.patch.tier !== existing.tier) await requireAdmin(req);
    let voter = '';
    if (voting) {
      // one vote per logged-in member: the voter is whoever the session belongs to, never a value sent by the page
      const me = await currentMember({ kv: defaultKv(), req, state: current });
      if (!me) throw new RequestError(401, 'login_required');
      voter = me.id;
    }
    const member = body.vote ? applyTitleVote(existing, { title: body.vote.title, voter, on: body.vote.on !== false })
      : body.rankVote !== undefined ? applyRankVote(existing, { tier: body.rankVote, key: body.key, voter })
        : applyMemberPatch(existing, body.patch);
    const next = { ...current, version: current.version + 1, updatedAt: new Date().toISOString(), members: current.members.map((m) => (m.id === memberId ? member : m)) };
    await saveState(next);
    return send(res, 200, { member: hideRankVotes(member, voter), version: next.version });
  } catch (err) {
    if (err instanceof RequestError) {
      const headers = err.retryAfter ? { 'Retry-After': String(err.retryAfter) } : undefined;
      return sendError(res, err.status, err.code, {}, headers);
    }
    if (err instanceof ValidationError) return sendError(res, 400, 'invalid_request', { detail: err.message });
    console.error('[soccer-member] storage or unexpected error:', err);
    return sendError(res, 503, 'storage_error');
  }
}

module.exports = handler;
