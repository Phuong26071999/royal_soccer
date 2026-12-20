'use strict';

/** GET /api/result[?m=<match id>] — the match-result picture (JPEG) the Zalo bot sends for "show kết quả trận". */

const { send } = require('./_lib/http');
const { loadState } = require('./_lib/soccerStore');
const { renderJpg, randomBackground, whenText } = require('./_lib/lineupImage');
const { buildResultSvg } = require('./_lib/resultImage');
const { resultData, mvpView } = require('./_lib/zaloResult');
const { crestHref } = require('./_lib/crests');
const { buildTitlesSvg } = require('./_lib/titlesImage');
const { titlesView, titlesTarget } = require('./_lib/zaloData');

function sendJpg(res, jpg) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Content-Length', String(jpg.length));
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.end(jpg);
}

async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: { code: 'method_not_allowed' } }, { Allow: 'GET' });
  try {
    const q = new URL(req.url, 'http://x').searchParams;
    const id = q.get('m') || undefined;
    const state = await loadState();
    if (q.has('titles')) {
      // the fun-titles poster shares this endpoint (the host's function count is limited): ?titles=all | <member id> | t&q=<title>
      const k = q.get('titles');
      const target = k === 'all' ? { kind: 'all' } : k === 't' ? titlesTarget(state, String(q.get('q') || '').toLowerCase()) : { kind: 'member', id: k };
      if (target.kind === 'member' && !state.members.some((m) => m.id === target.id)) return send(res, 404, { error: { code: 'no_member' } });
      const view = titlesView(state, target);
      if (!view.rows.length) return send(res, 404, { error: { code: 'no_titles' } });
      return sendJpg(res, renderJpg(buildTitlesSvg({ ...view, background: randomBackground() })));
    }
    if (q.has('mvp')) {
      // the MVP vote standings poster shares this endpoint too: ?mvp=<match id>
      const view = mvpView(state, q.get('mvp'));
      if (!view) return send(res, 404, { error: { code: 'no_votes' } });
      return sendJpg(res, renderJpg(buildTitlesSvg({ ...view, background: randomBackground() })));
    }
    const d = resultData(state, id);
    if (!d) return send(res, 404, { error: { code: 'no_result' } });
    const poster = state.poster || {};
    // ?g=<scorer id>[&a=<assist id>]: the "goal just scored" version of the poster
    const who = (k) => { const m = state.members.find((x) => x.id === q.get(k)); return m ? { name: m.name, number: m.number } : null; };
    const goal = who('g') ? { id: q.get('g'), scorer: who('g'), assist: who('a') } : null;
    const jpg = renderJpg(buildResultSvg({
      when: whenText(d.match.date),
      place: d.match.location,
      teams: d.teams.map((t, i) => ({ name: t.name, logo: crestHref(poster[`logo${i + 1}`]) })),
      score: d.score,
      scorers: d.scorers,
      mvp: d.mvp,
      goal: goal && { ...goal, count: ((d.scorers.find((r) => r.id === goal.id)) || { g: 1 }).g },
      background: randomBackground(),
    }));
    return sendJpg(res, jpg);
  } catch (err) {
    console.error('[result] error:', err && err.message);
    return send(res, 500, { error: { code: 'result_error' } });
  }
}

module.exports = handler;
