'use strict';

/** GET /api/matchup?who=<id,id> — the scouting picture (JPEG) the Zalo bot sends for "đánh giá sức mạnh 2 đội". */

const { send } = require('./_lib/http');
const { loadState } = require('./_lib/soccerStore');
const { renderJpg, randomBackground, whenText } = require('./_lib/lineupImage');
const { buildMatchupSvg } = require('./_lib/matchupImage');
const { matchupData, powerLabel } = require('./_lib/zaloMatchup');
const { crestHref } = require('./_lib/crests');

async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: { code: 'method_not_allowed' } }, { Allow: 'GET' });
  try {
    const who = (new URL(req.url, 'http://x').searchParams.get('who') || '').split(',').filter(Boolean).slice(0, 2);
    const state = await loadState();
    const d = matchupData(state, '', Date.now(), who);
    if (!d) return send(res, 404, { error: { code: 'no_match' } });
    const poster = state.poster || {};
    const jpg = renderJpg(buildMatchupSvg({
      when: whenText(d.match.date),
      place: d.match.location,
      teams: d.teams.map((t, i) => ({
        name: t.name, power: t.power, label: powerLabel(t.power), count: t.rows.length, goals: t.goals,
        star: t.star ? t.star.m.name : '-', logo: crestHref(poster[`logo${i + 1}`]), lead: Math.abs(d.gap) >= 0.15 && (d.gap > 0) === (i === 0),
      })),
      verdict: d.verdict,
      hot: d.hot.map((r) => ({ name: r.m.name, team: r.team, g: r.c.goals, a: r.c.assists })),
      named: d.named.map((r) => ({ name: r.m.name, team: r.team, text: d.tease(r) })),
      background: randomBackground(),
    }));
    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Length', String(jpg.length));
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.end(jpg);
  } catch (err) {
    console.error('[matchup] error:', err && err.message);
    return send(res, 500, { error: { code: 'matchup_error' } });
  }
}

module.exports = handler;
