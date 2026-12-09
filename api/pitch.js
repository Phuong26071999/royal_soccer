'use strict';

/** GET /api/pitch?f=1010011 — the coin-toss picture (JPEG) the Zalo bot sends for "đội nào mặc áo pitch". */

const { send } = require('./_lib/http');
const { renderJpg, randomBackground } = require('./_lib/lineupImage');
const { buildPitchSvg } = require('./_lib/pitchImage');

function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: { code: 'method_not_allowed' } }, { Allow: 'GET' });
  try {
    const f = new URL(req.url, 'http://x').searchParams.get('f') || '';
    if (!/^[01]{7}$/.test(f)) return send(res, 400, { error: { code: 'bad_flips' } });
    const jpg = renderJpg(buildPitchSvg({ flips: f, background: randomBackground() }));
    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Length', String(jpg.length));
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.end(jpg);
  } catch (err) {
    console.error('[pitch] error:', err && err.message);
    return send(res, 500, { error: { code: 'pitch_error' } });
  }
}

module.exports = handler;
