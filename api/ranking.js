'use strict';

/** GET /api/ranking?t=goals|assists — the leaderboard picture (JPEG) the Zalo bot sends for "ranking top goals". */

const { send } = require('./_lib/http');
const { loadState } = require('./_lib/soccerStore');
const { renderJpg, loadBackground } = require('./_lib/lineupImage');
const { buildRankingSvg, rowsOf } = require('./_lib/rankingImage');

async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: { code: 'method_not_allowed' } }, { Allow: 'GET' });
  try {
    const kind = new URL(req.url, 'http://x').searchParams.get('t') === 'assists' ? 'assists' : 'goals';
    const state = await loadState();
    const poster = state.poster || {};
    const jpg = renderJpg(buildRankingSvg({ kind, rows: rowsOf({ ...state, funds: state.funds || [] }, kind), background: poster.bg ? loadBackground(poster.bg) : null }));
    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Length', String(jpg.length));
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.end(jpg);
  } catch (err) {
    console.error('[ranking] error:', err && err.message);
    return send(res, 500, { error: { code: 'ranking_error' } });
  }
}

module.exports = handler;
