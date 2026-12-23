'use strict';

/** /api/lineup[?m=<match id>][&bg=<background name>] — PNG of both teams of a match (the next one by default). Used by the Zalo bot's sendPhoto. */

const { send } = require('./_lib/http');
const { crestHref, CREST_IDS } = require('./_lib/crests');
const { loadState } = require('./_lib/soccerStore');
const { buildLineupSvg, renderJpg, pickMatch, lineupOf, backgroundKeyFor, loadBackground } = require('./_lib/lineupImage');

async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: { code: 'method_not_allowed' } }, { Allow: 'GET' });
  try {
    const params = new URL(req.url, 'http://x').searchParams;
    const id = params.get('m') || undefined;
    const state = await loadState();
    // ?x= (random lineup) works for a match that has no saved teams yet
    const match = params.get('x') && id ? (state.matches || []).find((m) => m.id === id) : pickMatch(state, Date.now(), id);
    if (!match) return send(res, 404, { error: { code: 'not_found' } });
    // ?bg= previews another background; otherwise the style saved on the site, else one picked per match
    const wanted = params.get('bg');
    const bgKey = wanted ? backgroundKeyFor(match.id, wanted) : state.poster ? state.poster.bg : backgroundKeyFor(match.id);
    // ?x=id,id|id,id: show these teams instead of the saved ones (the bot's random lineup; nothing is saved)
    const x = params.get('x');
    if (x) {
      const known = new Set((state.members || []).map((m) => m.id));
      const teams = x.split('|').slice(0, 2).map((side) => side.split(',').filter((id) => known.has(id)));
      if (teams.length === 2) { match.teams = teams; delete match.pitchTeam; } // a new split has not drawn bibs yet
    }
    const data = lineupOf(state, match);
    // ?l1= / ?l2=: club crests for the two teams (the bot's random lineup)
    [params.get('l1'), params.get('l2')].forEach((c, i) => { if (CREST_IDS.includes(c) && data.teams[i]) data.teams[i].logo = crestHref(c); });
    const only = Number(params.get('t'));   // ?t=1|2: just that team
    if (only === 1 || only === 2) data.teams = [{ ...data.teams[only - 1], accent: only === 1 ? '#c6f432' : '#f2f5f2' }];
    const jpg = renderJpg(buildLineupSvg({ ...data, background: loadBackground(bgKey), demo: params.get('demo') === '1' }));
    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Length', String(jpg.length));
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.end(jpg);
  } catch (err) {
    console.error('[lineup] error:', err && err.message);
    return send(res, 500, { error: { code: 'lineup_error' } });
  }
}

module.exports = handler;
