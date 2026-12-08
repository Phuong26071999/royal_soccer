'use strict';

/** GET /api/member-card?m=<memberId> — the member's card as a JPEG (what the Zalo bot sends for "thông tin <tên>"). */

const { send } = require('./_lib/http');
const { loadState, loadAvatar } = require('./_lib/soccerStore');
const { renderJpg, loadBackground } = require('./_lib/lineupImage');
const { buildMemberSvg, avatarHref } = require('./_lib/memberCard');
const { careerOf, ledgerOf } = require('./_lib/zaloData');
const { crestHref } = require('./_lib/crests');

async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: { code: 'method_not_allowed' } }, { Allow: 'GET' });
  try {
    const id = new URL(req.url, 'http://x').searchParams.get('m') || '';
    const state = await loadState();
    const member = (state.members || []).find((m) => m.id === id);
    if (!member) return send(res, 404, { error: { code: 'not_found' } });
    const poster = state.poster || {};
    const jpg = renderJpg(buildMemberSvg({
      member,
      ...careerOf(state, member),
      played: ledgerOf({ ...state, funds: state.funds || [] }, member.id).played,
      avatar: await avatarHref(member, { loadAvatar }),
      crest: crestHref(member.club),
      background: poster.bg ? loadBackground(poster.bg) : null,
    }));
    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Length', String(jpg.length));
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.end(jpg);
  } catch (err) {
    console.error('[member-card] error:', err && err.message);
    return send(res, 500, { error: { code: 'card_error' } });
  }
}

module.exports = handler;
