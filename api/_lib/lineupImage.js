'use strict';

/**
 * Lineup picture for the Zalo bot: both teams of one match as a PNG.
 * buildLineupSvg() is pure (tested); renderJpg() needs @resvg/resvg-js and, for Vietnamese text in the site's
 * look, the font file api/_lib/fonts/BarlowCondensed-Bold.ttf (falls back to system fonts when it is missing).
 */

const fs = require('fs');
const { crestHref } = require('./crests');
const { tallyOf, FIELD_KEYS } = require('./soccerStore');
const path = require('path');

const TEAM_SIZE = 5;
const byTier = (a, b) => (b.tier || 0) - (a.tier || 0);
const SLACK = 4;   // how far from the evenest split a deal may still be picked (criteria gap points)
const GK_INDEX = 4;   // the 5th starter stands in goal (same slot as the pitch on the website)
const W = 1080;
const TIER = { 5: 'S', 4: 'A', 3: 'B', 2: 'C', 1: 'D' };
const TIER_COLOR = { 5: '#ffd84a', 4: '#7be0a3', 3: '#e8ede9', 2: '#d9a066', 1: '#9aa6a0' };
const DAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

// Backgrounds (api/_lib/bg/*.jpg) and how much black goes over each so the white text stays readable.
const BACKGROUNDS = {
  'stadium-blue': 0.35, 'stadium-red': 0.4, 'halftone-red': 0.5, 'streak-red': 0.65,
  'pattern-grey': 0.7, 'shards-navy': 0.2, 'swirl-navy': 0.15,
  floodlight: 0.2, 'dark-arena': 0.2, 'brush-green': 0.35, 'spikes-blue-red': 0.45, 'clash-red-blue': 0.55,
};
const BG_KEYS = Object.keys(BACKGROUNDS);

/** Same match -> same background; a different match usually gets another one. */
function backgroundKeyFor(matchId, wanted) {
  if (wanted && BACKGROUNDS[wanted] !== undefined) return wanted;
  const hash = Array.from(String(matchId || '')).reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return BG_KEYS[hash % BG_KEYS.length];
}

const LOGO = (() => {
  try { return `data:image/png;base64,${fs.readFileSync(path.join(__dirname, 'bg', 'xsofts.png')).toString('base64')}`; } catch (err) { return ''; }
})();

/** { href: data URI, dim } for a background key, or null when the file is missing (a plain gradient is used then). */
function loadBackground(key) {
  try {
    const file = path.join(__dirname, 'bg', `${key}.jpg`);
    return { href: `data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}`, dim: BACKGROUNDS[key] };
  } catch (err) {
    return null;
  }
}

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** "2026-12-09T18:00" -> "18:00, Thứ Tư, 09/12/2026" (plain string maths, no timezone involved). */
function whenText(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(String(date || ''));
  if (!m) return '';
  const day = DAYS[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
  return `${m[4]}, ${day}, ${m[3]}/${m[2]}/${m[1]}`;
}

/** team = { name, members: [{ name, number, tier }] }: the first TEAM_SIZE are starters, the rest are subs. */
function buildLineupSvg({ title = 'GAME DAY', tag = 'ĐỘI HÌNH', when = '', place = '', teams, background = null, demo = false }) {
  const rows = Math.max(...teams.map((t) => t.members.length), 1);
  const top = 290;
  const rowH = 84;
  const footerY = top + 70 + rows * rowH + 26;
  const H = footerY + 130;
  const colW = 480;
  const single = teams.length === 1; // one team: centred column, no VS
  const xs = single ? [(W - colW) / 2] : [48, W - 48 - colW];
  const accents = ['#c6f432', '#f2f5f2'];

  const row = (m, x, y, small, gk = false) => {
    const h = small ? 54 : 70;
    const r = small ? 22 : 30;
    const tier = m.tier && TIER[m.tier];
    const base = y + h / 2 + (small ? 10 : 13);
    return `<g>
      <rect x="${x}" y="${y}" width="${colW}" height="${h}" rx="14" fill="rgba(6,18,12,.72)"/>
      <circle cx="${x + 18 + r}" cy="${y + h / 2}" r="${r}" fill="#0b1a14" stroke="rgba(255,255,255,.25)" stroke-width="2"/>
      <text x="${x + 18 + r}" y="${base}" text-anchor="middle" font-size="${small ? 26 : 34}" fill="#fff">${esc(m.number == null ? '–' : m.number)}</text>
      <text x="${x + 18 + r * 2 + 16}" y="${base}" font-size="${small ? 30 : 38}" fill="#fff" letter-spacing="1">${esc(String(m.name || '').toUpperCase())}</text>
      ${gk ? `<rect x="${x + colW - 122}" y="${y + 17}" width="62" height="36" rx="9" fill="#c6f432"/><text x="${x + colW - 91}" y="${y + 44}" text-anchor="middle" font-size="28" fill="#0b1a14" letter-spacing="1">GK</text>` : ''}
      ${tier ? `<text x="${x + colW - 22}" y="${base}" text-anchor="end" font-size="${small ? 30 : 38}" fill="${TIER_COLOR[m.tier]}">${tier}</text>` : ''}
    </g>`;
  };

  const column = (t, i) => {
    const x = xs[i];
    // one list, no starters/subs split: the goalkeeper first, everyone else by tier
    const gk = t.members[GK_INDEX];
    const list = gk ? [gk, ...t.members.filter((m) => m !== gk).sort(byTier)] : [...t.members].sort(byTier);
    let y = top + 70;
    // outer edges: logo + name on the left for team 1, mirrored for team 2, so the middle is free for "VS"
    const left = i === 0;
    const nx = left ? x + (t.logo ? 88 : 0) : x + colW - (t.logo ? 88 : 0);
    let out = `<text x="${nx}" y="${top + 38}" text-anchor="${left ? 'start' : 'end'}" font-size="64" fill="${t.accent || accents[i]}" letter-spacing="2">${esc(String(t.name).toUpperCase())}</text>`;
    if (t.logo) out += `<image href="${t.logo}" x="${left ? x : x + colW - 72}" y="${top - 22}" width="72" height="72" preserveAspectRatio="xMidYMid meet"/>`;
    if (t.pitch) {
      // the side that drew the pitch bibs (/rollpit): a bib badge next to its name
      const px = left ? x + (t.logo ? 322 : 234) : x + colW - (t.logo ? 322 : 234);
      out += `<g transform="translate(${px} ${top + 18})"><rect x="-92" y="-24" width="184" height="48" rx="24" fill="#ff8a1f"/><text y="11" text-anchor="middle" font-size="32" fill="#1a0d00" letter-spacing="3">ÁO PITCH</text></g>`;
    }
    list.forEach((m, k) => { out += row(m, x, y, false, k === 0 && !!gk); y += rowH; });
    return out;
  };

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Barlow Condensed, Arial, sans-serif" font-weight="700">
  <defs><linearGradient id="tg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#8fb4cf"/></linearGradient><linearGradient id="tg2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eaff7a"/><stop offset="1" stop-color="#8ccf12"/></linearGradient><radialGradient id="glow"><stop offset="0" stop-color="#5cc8ff" stop-opacity=".5"/><stop offset="1" stop-color="#5cc8ff" stop-opacity="0"/></radialGradient><filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="14"/></filter><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#123524"/><stop offset="1" stop-color="#07130d"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  ${background ? `<image href="${background.href}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>
  <rect width="${W}" height="${H}" fill="#000" fill-opacity="${background.dim}"/>` : ''}
${LOGO ? `<circle cx="88" cy="88" r="190" fill="url(#glow)"/>
  <image href="${LOGO}" x="8" y="8" width="160" height="160" filter="url(#soft)" opacity=".3"/>
  <clipPath id="lg"><rect x="36" y="36" width="104" height="104" rx="24"/></clipPath><image href="${LOGO}" x="36" y="36" width="104" height="104" clip-path="url(#lg)"/>` : ''}
  <g transform="skewX(-10) translate(${W / 2 + 26} 0)" font-size="124" letter-spacing="10" text-anchor="middle">
    <text y="156" fill="#c6f432" opacity=".55" filter="url(#soft)">${esc(title)}</text>
    <text x="7" y="163" fill="none" stroke="#c6f432" stroke-width="2" opacity=".55">${esc(title)}</text>
    <text y="156" stroke="rgba(0,0,0,.45)" stroke-width="3" paint-order="stroke">${title.split(' ').map((word, i) => `<tspan fill="url(#${i ? 'tg2' : 'tg1'})">${esc(word)}${i ? '' : ' '}</tspan>`).join('')}</text>
  </g>
  <polygon points="${W / 2 - 150},186 ${W / 2 + 170},186 ${W / 2 + 150},194 ${W / 2 - 170},194" fill="#c6f432"/>
  <text x="${W / 2}" y="240" text-anchor="middle" font-size="30" fill="rgba(255,255,255,.8)" letter-spacing="14">${esc(tag)}</text>
  ${single ? '' : `<line x1="${W / 2}" y1="${top + 6}" x2="${W / 2}" y2="${footerY - 12}" stroke="rgba(255,255,255,.12)" stroke-width="2"/>
  <g transform="translate(${W / 2} ${top + 28})"><circle r="36" fill="#0b1a14" stroke="#c6f432" stroke-width="3"/><text y="14" text-anchor="middle" font-size="40" fill="#c6f432" transform="skewX(-10)">VS</text></g>`}
  <line x1="48" y1="${footerY}" x2="${W - 48}" y2="${footerY}" stroke="rgba(198,244,50,.5)" stroke-width="2"/>
  <text x="${W / 2}" y="${footerY + 52}" text-anchor="middle" font-size="44" fill="#c6f432" letter-spacing="3">${esc(when)}</text>
  <text x="${W / 2}" y="${footerY + 96}" text-anchor="middle" font-size="34" fill="#fff" letter-spacing="2">${esc(place)}</text>
  ${teams.map(column).join('\n  ')}
${demo ? `<g transform="translate(${W - 130} 92) rotate(8)"><rect x="-100" y="-38" width="200" height="76" rx="16" fill="rgba(0,0,0,.55)" stroke="#ff6b5a" stroke-width="6"/><text y="21" text-anchor="middle" font-size="60" fill="#ff6b5a" letter-spacing="10">DEMO</text></g>` : ''}
</svg>`;
}

function renderJpg(svg) {
  const { Resvg } = require('@resvg/resvg-js');   // lazy: the rest of the API does not need it
  const jpeg = require('jpeg-js');
  const font = path.join(__dirname, 'fonts', 'BarlowCondensed-Bold.ttf');
  const hasFont = fs.existsSync(font);
  const img = new Resvg(svg, {
    font: { fontFiles: hasFont ? [font] : [], loadSystemFonts: !hasFont, defaultFontFamily: hasFont ? 'Barlow Condensed' : 'Arial' },
  }).render();
  // the sheet is fully opaque, so raw RGBA goes straight into the JPEG encoder
  return jpeg.encode({ data: img.pixels, width: img.width, height: img.height }, 88).data;
}

/** The match to show: the next one (from 3h before kick-off) that has both teams, else the latest one that has. */
function pickMatch(state, now = Date.now(), matchId) {
  const withTeams = (state.matches || []).filter((m) => Array.isArray(m.teams) && m.teams.length === 2 && m.teams.some((t) => t.length));
  if (matchId) return withTeams.find((m) => m.id === matchId) || null;
  const at = (m) => new Date(`${m.date}+07:00`).getTime();
  const upcoming = withTeams.filter((m) => at(m) >= now - 3 * 3600 * 1000).sort((a, b) => at(a) - at(b));
  if (upcoming.length) return upcoming[0];
  return [...withTeams].sort((a, b) => at(b) - at(a))[0] || null;
}

/** The nearest unfinished match that already has teams (never a past one); null when none. */
function nextLinedUp(state, now = Date.now()) {
  const withTeams = { ...state, matches: (state.matches || []).filter((m) => Array.isArray(m.teams) && m.teams.length === 2 && m.teams.some((t) => t.length)) };
  return upcomingMatch(withTeams, now);
}

/** The nearest match that has not finished yet (started less than 3 hours ago, or later), with or without teams; null when none. */
function upcomingMatch(state, now = Date.now()) {
  const at = (m) => new Date(`${m.date}+07:00`).getTime();
  return (state.matches || []).filter((m) => at(m) >= now - 3 * 3600 * 1000).sort((a, b) => at(a) - at(b))[0] || null;
}

/** Who plays: the match's attendance (Điểm danh) when it has one, else whoever is already placed in its teams. */
function playersOf(state, match) {
  const known = new Set((state.members || []).map((m) => m.id));
  return [...new Set(match.attendees && match.attendees.length ? match.attendees : (match.teams || []).flat())].filter((id) => known.has(id));
}

/**
 * Reshuffles the players already placed in the match's two teams: strongest tier first, each player to the team
 * with fewer players, then lower total tier (ties random). Of 200 such deals, the ones that best respect the keeper and
 * S rules compete on how even the voted criteria are; one of the (up to 10) near-evenest is picked. Returns [[ids], [ids]], or null when nobody is placed.
 */
function randomTeams(state, match, rand = Math.random) {
  const tier = new Map((state.members || []).map((m) => [m.id, m.tier]));
  const ids = playersOf(state, match);
  if (!ids.length) return null;
  // S players who were teammates in the latest match before this one are kept apart when possible: best of 200 tries
  const together = lastSTeams(state, match);
  const keeper = new Set((state.members || []).filter((m) => m.keeper).map((m) => m.id));
  const kept = (teams) => { const k = teams.map((t) => t.filter((id) => keeper.has(id)).length); return Math.max(...k) - Math.min(...k) > 1 || (ids.filter((id) => keeper.has(id)).length >= 2 && Math.min(...k) === 0) ? 1000 : 0; };
  const repeats = (teams) => kept(teams) + together.reduce((n, g) => n + teams.reduce((c, t) => { const k = g.filter((id) => t.includes(id)).length; return c + (k * (k - 1)) / 2; }, 0), 0);
  const gapOf = criteriaGapOf(state);
  const tried = Array.from({ length: 200 }, () => {
    const teams = shuffleSplit(ids, tier, rand);
    return { teams, broken: repeats(teams), gap: gapOf(teams), key: teams.map((t) => [...t].sort().join()).sort().join('|') };
  }).sort((a, b) => a.broken - b.broken || a.gap - b.gap);
  const top = tried.filter((c, i) => c.broken === tried[0].broken && c.gap <= tried[0].gap + SLACK && tried.findIndex((o) => o.key === c.key) === i).slice(0, 10);
  const best = top[Math.floor(rand() * top.length)].teams;
  // in goal (the 5th starter, GK_INDEX): the team's keeper, else its best voted GK among the starters
  const inGoal = goalkeeperFinder(state);
  best.forEach((t) => { const k = t.indexOf(inGoal(t)); if (k >= 0 && t.length > GK_INDEX) [t[k], t[GK_INDEX]] = [t[GK_INDEX], t[k]]; });
  return best;
}

/** Same choice as goalkeeperOf in src/soccer/teamSplit.ts: a keeper (wherever they stand in the list) first, else the best voted GK of the starters who is not an S player; undefined when nobody is either. */
function goalkeeperFinder(state) {
  const keeper = new Set((state.members || []).filter((m) => m.keeper).map((m) => m.id));
  const gk = new Map((state.members || []).map((m) => [m.id, tallyOf(m, 'gk').avg ?? 0]));
  const star = new Set((state.members || []).filter((m) => m.tier === 5).map((m) => m.id));
  const bestOf = (ids) => [...ids].sort((a, b) => (star.has(a) ? 1 : 0) - (star.has(b) ? 1 : 0) || gk.get(b) - gk.get(a))[0];
  return (team) => {
    const named = team.filter((id) => keeper.has(id));
    if (named.length) return bestOf(named);
    const best = bestOf(team.slice(0, TEAM_SIZE));
    return gk.get(best) > 0 ? best : undefined;
  };
}

/** Same measure as criteriaGap in src/soccer/teamSplit.ts: per-criterion gaps, the overall gap, player-by-player gaps in stamina and overall, and the two in goal. */
function criteriaGapOf(state) {
  const scores = new Map((state.members || []).map((m) => {
    const all = tallyOf(m, 'all').avg ?? m.tier ?? 3;
    return [m.id, { all, by: FIELD_KEYS.map((key) => tallyOf(m, key).avg ?? all) }];
  }));
  return (teams) => {
    const gap = (score) => {
      const sums = teams.map((t) => t.reduce((sum, id) => sum + score(scores.get(id)), 0));
      return Math.max(...sums) - Math.min(...sums);
    };
    const pairs = (score) => {
      const ranked = teams.map((t) => t.map((id) => score(scores.get(id))).sort((a, b) => b - a));
      return ranked[0].slice(0, Math.min(...ranked.map((r) => r.length))).reduce((total, _, i) => {
        const at = ranked.map((r) => r[i]);
        return total + Math.max(...at) - Math.min(...at);
      }, 0);
    };
    const matched = pairs((s) => s.all) + pairs((s) => s.by[FIELD_KEYS.indexOf('stamina')]);
    const keeperOf = goalkeeperFinder(state);
    const vote = new Map((state.members || []).map((m) => [m.id, tallyOf(m, 'gk').avg ?? 0]));
    const inGoal = teams.map((t) => vote.get(keeperOf(t)) ?? 0);
    return FIELD_KEYS.reduce((total, key, i) => total + gap((s) => s.all) + gap((s) => s.by[i]), FIELD_KEYS.length * (matched + Math.max(...inGoal) - Math.min(...inGoal)));
  };
}

/** S players (tier 5) of each team in the latest match with teams before `match`: the groups of 2+ who played together. */
function lastSTeams(state, match) {
  const prev = (state.matches || [])
    .filter((m) => m.id !== match.id && m.date < match.date && Array.isArray(m.teams) && m.teams.length === 2 && m.teams.some((t) => t.length))
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!prev) return [];
  const s = new Set((state.members || []).filter((m) => m.tier === 5).map((m) => m.id));
  const played = prev.attendees ? new Set(prev.attendees) : null;
  return prev.teams.map((t) => t.filter((id) => s.has(id) && (!played || played.has(id)))).filter((g) => g.length > 1);
}

function shuffleSplit(ids0, tier, rand) {
  const ids = [...ids0];
  const jitter = new Map(ids.map((id) => [id, rand()]));
  ids.sort((a, b) => tier.get(b) - tier.get(a) || jitter.get(a) - jitter.get(b));
  const teams = [[], []];
  const power = [0, 0];
  ids.forEach((id) => {
    const k = teams[0].length !== teams[1].length ? (teams[0].length < teams[1].length ? 0 : 1) : power[0] !== power[1] ? (power[0] < power[1] ? 0 : 1) : (rand() < 0.5 ? 0 : 1);
    teams[k].push(id);
    power[k] += tier.get(id);
  });
  return teams;
}

function lineupOf(state, match) {
  const byId = new Map((state.members || []).map((m) => [m.id, m]));
  const teams = match.teams.map((ids, i) => ({
    name: `Đội ${i + 1}`,
    members: ids.map((id) => byId.get(id)).filter(Boolean).map((m) => ({ name: m.name, number: m.number, tier: m.tier })),
  }));
  const poster = state.poster || {};
  teams.forEach((t, i) => { t.logo = crestHref(poster[`logo${i + 1}`]); t.pitch = match.pitchTeam === i + 1; });
  return { title: 'GAME DAY', tag: 'ĐỘI HÌNH', when: whenText(match.date), place: [match.location, match.address].filter(Boolean).join(' · '), teams };
}

/** One of the built-in backgrounds, picked at random (the bot's ranking / member / matchup pictures). */
const randomBackground = (rand = Math.random) => loadBackground(BG_KEYS[Math.floor(rand() * BG_KEYS.length)]);

module.exports = { LOGO, esc, backgroundKeyFor, loadBackground, randomBackground, BG_KEYS, buildLineupSvg, renderJpg, pickMatch, upcomingMatch, nextLinedUp, playersOf, randomTeams, lastSTeams, lineupOf, whenText, TEAM_SIZE };
