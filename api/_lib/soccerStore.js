'use strict';

/**
 * Storage + validation for the /soccer team page.
 *
 * The whole page state is one small JSON document. On Vercel it lives in
 * Upstash Redis (same credentials as the chat rate limiter). Locally, without
 * Redis, it is kept in .data/soccer.json so it survives dev-server restarts.
 * Deployed without Redis the page is read-only (seed data).
 */

const fs = require('fs');
const path = require('path');
const { getRedisConfig } = require('./rateLimit');
const seed = require('../../src/soccer/seed.json');
const { migrate, monthOfTime, MONTH } = require('./fundModel');

const KEY = 'soccer:state';
const LOCAL_FILE = path.join(__dirname, '..', '..', '.data', 'soccer.json');

const LIMITS = { members: 40, months: 36, expenses: 300, deposits: 4000, pending: 200, matches: 200, teams: 4, costs: 20, venues: 30, venueImages: 4, videos: 200, videoLinks: 20 };

class ValidationError extends Error {}

const fail = (msg) => { throw new ValidationError(msg); };
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

function str(v, max, field, { optional = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (optional) return '';
    fail(`${field} is required`);
  }
  if (typeof v !== 'string') fail(`${field} must be a string`);
  const s = v.replace(/[\u0000-\u001f]/g, '').trim();
  if (!s && !optional) fail(`${field} is required`);
  if (s.length > max) fail(`${field} is too long`);
  return s;
}

function parseVenue(v, i) {
  const at = `venues[${i}]`;
  if (!isObj(v)) fail(`${at} is invalid`);
  const images = v.images === undefined ? [] : v.images;
  if (!Array.isArray(images) || images.length > LIMITS.venueImages) fail(`${at}.images is invalid`);
  const clean = images.map((x, k) => avatarUrl(x, `${at}.images[${k}]`)).filter(Boolean);
  const roadmap = roadmapUrl(v.roadmap, `${at}.roadmap`);
  return {
    id: id(v.id, `${at}.id`),
    name: str(v.name, 120, `${at}.name`),
    address: str(v.address, 200, `${at}.address`, { optional: true }),
    mapUrl: v.mapUrl ? httpsUrl(v.mapUrl, `${at}.mapUrl`) : '',
    ...(clean.length ? { images: clean } : {}),
    ...(roadmap ? { roadmap } : {}),
  };
}

/** Route map of a pitch: an uploaded photo, an https URL, or one of the bundled /images/venues/*.webp maps. */
function roadmapUrl(v, field) {
  const s = str(v, 400, field, { optional: true });
  if (s && !/^\/images\/venues\/[a-z0-9-]+\.webp$/.test(s)) return avatarUrl(s, field);
  return s;
}

function httpsUrl(v, field) {
  const s = str(v, 800, field);
  if (!/^https:\/\//i.test(s)) fail(`${field} must be an https URL`);
  return s;
}

const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);

function youtubeUrl(v, field) {
  const s = httpsUrl(v, field);
  let host = '';
  try { host = new URL(s).hostname.toLowerCase(); } catch (err) { fail(`${field} is not a valid URL`); }
  if (!YT_HOSTS.has(host)) fail(`${field} must be a YouTube link`);
  return s;
}

function parseVideo(v, i) {
  const at = `videos[${i}]`;
  if (!isObj(v)) fail(`${at} is invalid`);
  const date = str(v.date, 10, `${at}.date`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(`${at}.date is invalid`);
  if (!Array.isArray(v.links) || v.links.length > LIMITS.videoLinks) fail(`${at}.links is invalid`);
  return {
    id: id(v.id, `${at}.id`),
    title: str(v.title, 120, `${at}.title`),
    date,
    ...(v.matchId ? { matchId: id(v.matchId, `${at}.matchId`) } : {}),
    ...(v.venueId ? { venueId: id(v.venueId, `${at}.venueId`) } : {}),
    ...(v.venueName ? { venueName: str(v.venueName, 120, `${at}.venueName`, { optional: true }) } : {}),
    links: v.links.map((l, k) => youtubeUrl(l, `${at}.links[${k}]`)),
  };
}

function matchAttendees(v, i, knownId) {
  if (!Array.isArray(v) || v.length > LIMITS.members) fail(`matches[${i}].attendees is invalid`);
  return [...new Set(v.map((x, k) => knownId(x, `matches[${i}].attendees[${k}]`)))];
}

/** Goals/assists per member for one match: {memberId: {g, a}}; all-zero entries are dropped. */
function matchStats(v, i, knownId) {
  if (!isObj(v) || Object.keys(v).length > LIMITS.members) fail(`matches[${i}].stats is invalid`);
  const out = {};
  for (const [key, s] of Object.entries(v)) {
    if (!isObj(s)) fail(`matches[${i}].stats.${key} is invalid`);
    const g = s.g === undefined || s.g === null ? 0 : int(s.g, 0, 99, `matches[${i}].stats.${key}.g`);
    const a = s.a === undefined || s.a === null ? 0 : int(s.a, 0, 99, `matches[${i}].stats.${key}.a`);
    if (g || a) out[knownId(key, `matches[${i}].stats.${key}`)] = { g, a };
  }
  return out;
}

/** The goal reports of one match, each with its time and who sent it; entries naming a removed member are dropped. */
function matchGoalLog(v, ids) {
  if (!Array.isArray(v)) return [];
  return v.filter((e) => isObj(e) && (ids.has(e.scorer) || (!e.scorer && ids.has(e.assist))) && typeof e.at === 'string' && !Number.isNaN(Date.parse(e.at)))
    .slice(-200)
    .map((e) => ({ at: e.at.slice(0, 30), ...(e.scorer ? { scorer: e.scorer } : {}), ...(e.og === true ? { og: true } : {}), ...(ids.has(e.assist) ? { assist: e.assist } : {}), by: typeof e.by === 'string' ? e.by.slice(0, 60) : '' }));
}

/** Votes for the man of the match: { voterMemberId: votedMemberId } (the bot's /mvp); unknown members are dropped. */
function mvpVotesOf(v, ids) {
  const votes = Object.fromEntries(Object.entries(v).filter(([a, b]) => ids.has(a) && ids.has(b) && a !== b));
  return Object.keys(votes).length ? { mvpVotes: votes } : {};
}

function matchCosts(v, i) {
  if (!Array.isArray(v) || v.length > LIMITS.costs) fail(`matches[${i}].costs is invalid`);
  return v.map((c, k) => {
    if (!isObj(c)) fail(`matches[${i}].costs[${k}] is invalid`);
    return {
      id: id(c.id, `matches[${i}].costs[${k}].id`),
      note: str(c.note, 60, `matches[${i}].costs[${k}].note`, { optional: true }),
      amount: int(c.amount, 0, 1000000000, `matches[${i}].costs[${k}].amount`),
    };
  });
}

function int(v, min, max, field) {
  if (!Number.isInteger(v) || v < min || v > max) fail(`${field} must be an integer between ${min} and ${max}`);
  return v;
}

function id(v, field) {
  const s = str(v, 40, field);
  if (!/^[a-z0-9-]+$/.test(s)) fail(`${field} has invalid characters`);
  return s;
}

// Uploaded photos are served by /api/soccer-avatar (see saveAvatar below).
const UPLOADED_AVATAR = /^\/api\/soccer-avatar\?id=[a-z0-9-]+&v=\d{1,15}$/;

function avatarUrl(v, field) {
  const s = str(v, 400, field, { optional: true });
  if (s && !/^https:\/\//i.test(s) && !UPLOADED_AVATAR.test(s)) fail(`${field} must be an https URL or an uploaded photo`);
  return s;
}

/** The customised player figure (skin, hair, face, tattoo); anything invalid drops the whole thing (= automatic look). */
function characterLook(v) {
  if (!isObj(v)) return undefined;
  const hex = (x) => typeof x === 'string' && /^#[0-9a-fA-F]{6}$/.test(x);
  const idx = (x, max) => Number.isInteger(x) && x >= 0 && x <= max;
  const opt = (x) => (hex(x) ? x.toLowerCase() : ''); // optional kit colour: '' = derived from the club colour
  if (!hex(v.skin) || !hex(v.hairColor) || !idx(v.hair, 42) || !idx(v.face, 13)) return undefined;
  return { skin: v.skin.toLowerCase(), hairColor: v.hairColor.toLowerCase(), hair: v.hair, face: v.face, eyeColor: hex(v.eyeColor) ? v.eyeColor.toLowerCase() : '#5a3416', glasses: idx(v.glasses, 3) ? v.glasses : 0, tattoo: idx(v.tattoo, 5) ? v.tattoo : 0,
    jersey: idx(v.jersey, 8) ? v.jersey : 8, collar: idx(v.collar, 2) ? v.collar : 0, sleeve: idx(v.sleeve, 2) ? v.sleeve : 1,
    primary: opt(v.primary), secondary: opt(v.secondary), accent: opt(v.accent), shorts: opt(v.shorts), socks: opt(v.socks), boots: opt(v.boots),
    armband: idx(v.armband, 3) ? v.armband : 0, wristband: opt(v.wristband), gloves: idx(v.gloves, 2) ? v.gloves : 0,
    pose: ['idle', 'ready', 'ballControl', 'hips', 'crossed', 'run', 'dribble', 'shoot', 'celebrate', 'captain', 'keeper'].includes(v.pose) ? v.pose : 'ballControl',
    platform: ['led', 'grass', 'plain'].includes(v.platform) ? v.platform : 'led',
    env: ['stadium', 'studio', 'pitch', 'night', 'locker', 'none'].includes(v.env) ? v.env : 'stadium' };
}

/** Shirt number 0-99, or null when not set. */
function shirtNumber(v, field) {
  if (v === undefined || v === null || v === '') return null;
  return int(v, 0, 99, field);
}

/** A payment into the fund (see fundModel.js). Unknown members are rejected for deposits and dropped for pending requests. */
function parseMoneyEntry(e, at, knownId, { strict }) {
  if (!isObj(e)) fail(`${at} is invalid`);
  const when = str(e.at, 40, `${at}.at`, { optional: true });
  if (when && Number.isNaN(Date.parse(when))) fail(`${at}.at is invalid`);
  const month = when ? monthOfTime(when) : str(e.month, 7, `${at}.month`);
  if (!MONTH.test(month)) fail(`${at}.month is invalid`);
  const note = str(e.note, 120, `${at}.note`, { optional: true });
  return {
    id: id(e.id, `${at}.id`),
    memberId: strict ? knownId(e.memberId, `${at}.memberId`) : id(e.memberId, `${at}.memberId`),
    amount: int(e.amount, 0, 1000000000, `${at}.amount`),
    month,
    ...(when ? { at: new Date(Date.parse(when)).toISOString() } : {}),
    ...(note ? { note } : {}),
  };
}

function parseDeposits(list, knownId) {
  if (!Array.isArray(list) || list.length > LIMITS.deposits) fail('deposits is invalid');
  const out = list.map((e, i) => parseMoneyEntry(e, `deposits[${i}]`, knownId, { strict: true }));
  if (new Set(out.map((d) => d.id)).size !== out.length) fail('deposits have duplicate ids');
  return out;
}

function parsePending(list, memberIds) {
  if (!Array.isArray(list)) fail('pending is invalid');
  const known = (v) => memberIds.has(v);
  const out = list.slice(0, LIMITS.pending).map((e, i) => parseMoneyEntry(e, `pending[${i}]`, null, { strict: false })).filter((e) => known(e.memberId));
  return out.filter((e, i) => out.findIndex((x) => x.id === e.id) === i);
}

function parseExpenses(list) {
  if (!Array.isArray(list) || list.length > LIMITS.expenses) fail('expenses is invalid');
  return list.map((e, k) => {
    const at = `expenses[${k}]`;
    if (!isObj(e)) fail(`${at} is invalid`);
    const date = str(e.date, 10, `${at}.date`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(`${at}.date is invalid`);
    return {
      id: id(e.id, `${at}.id`),
      date,
      note: str(e.note, 120, `${at}.note`),
      amount: int(e.amount, 0, 1000000000, `${at}.amount`),
      ...(e.matchId ? { matchId: id(e.matchId, `${at}.matchId`) } : {}),
    };
  });
}

/** One member, validated (shared by the full state save and the per-member update). */
function parseMember(m, i) {
  if (!isObj(m)) fail(`members[${i}] is invalid`);
  const memberId = id(m.id, `members[${i}].id`);
  // Older saves may still carry a "role" field; it is no longer used and is dropped here.
  const member = {
    id: memberId,
    name: str(m.name, 60, `members[${i}].name`),
    zaloName: typeof m.zaloName === 'string' ? m.zaloName.trim().slice(0, 60) : '',
    keeper: m.keeper === true,   // likes to play in goal: team splits give each team one such player
    zaloId: typeof m.zaloId === 'string' ? m.zaloId.trim().slice(0, 100) : '',   // set by the bot's "lk zalo", not editable on the site
    // the admin approved this Zalo link on the website: only then can the member log in to the site with the bot code
    ...(m.zaloVerified === true && typeof m.zaloId === 'string' && m.zaloId.trim() ? { zaloVerified: true } : {}),
    number: shirtNumber(m.number, `members[${i}].number`),
    tier: int(m.tier, 1, 5, `members[${i}].tier`),
    goals: int(m.goals, 0, 9999, `members[${i}].goals`),
    assists: m.assists === undefined || m.assists === null ? 0 : int(m.assists, 0, 9999, `members[${i}].assists`),
    avatar: avatarUrl(m.avatar, `members[${i}].avatar`),
    club: typeof m.club === 'string' && /^[a-z0-9-]{1,30}$/.test(m.club) ? m.club : '',
    clubName: typeof m.clubName === 'string' ? m.clubName.trim().slice(0, 40) : '',
    clubLogo: avatarUrl(m.clubLogo, `members[${i}].clubLogo`),
    avatarShape: ['circle', 'rounded', 'square', 'hex'].includes(m.avatarShape) ? m.avatarShape : '',
    character: characterLook(m.character),
    clubColor: typeof m.clubColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(m.clubColor) ? m.clubColor.toLowerCase() : '',
    titles: parseTitles(m.titles),
    ...rankVotesOf(m.rankVotes),
  };
  // the team's vote decides the rank shown everywhere (card, team split, bot) once enough people have scored the member
  const { avg } = tallyOf(member, 'all');
  if (avg) member.tier = Math.round(avg);
  return member;
}

/** Count of votes on one key ('all' = the overall rank), and their average from RANK_MIN_VOTES on. */
function tallyOf(member, key) {
  const tiers = Object.values(member.rankVotes || {}).map((given) => (key === 'all' ? overallOf(given) : given[key])).filter(Boolean);
  return { n: tiers.length, ...(tiers.length >= RANK_MIN_VOTES ? { avg: tiers.reduce((a, b) => a + b, 0) / tiers.length } : {}) };
}

/** The criteria a member is scored on (the page lists the same keys, see utils RANK_CRITERIA); the overall rank comes out of them. */
const RANK_KEYS = ['stamina', 'iq', 'shoot', 'pass', 'defend', 'build', 'skill', 'gk'];
// goalkeeping is voted too but only places and balances the keepers in a team split: it is not part of the overall rank
const FIELD_KEYS = RANK_KEYS.filter((key) => key !== 'gk');
const isRank = (t) => Number.isInteger(t) && t >= 1 && t <= 5;

/** Peer rank votes {voter: {key: 1..5 = D..S}}; written only through applyRankVote. */
function rankVotesOf(input) {
  const votes = Object.entries(isObj(input) ? input : {}).slice(0, 500)
    .map(([voter, given]) => [voter, Object.fromEntries(Object.entries(isObj(given) ? given : {}).filter(([key, t]) => RANK_KEYS.includes(key) && isRank(t)))])
    .filter(([voter, given]) => VOTER.test(voter) && Object.keys(given).length);
  return votes.length ? { rankVotes: Object.fromEntries(votes) } : {};
}

/** One vote per voter, member and criterion, never for yourself; tier 0 takes it back. The official tier is not touched. */
function applyRankVote(member, { tier, voter, key }) {
  if (typeof voter !== 'string' || !VOTER.test(voter)) fail('voter is invalid');
  if (voter === member.id) fail('you cannot rank yourself');
  if (!RANK_KEYS.includes(key)) fail('unknown criterion');
  if (tier !== 0 && !isRank(tier)) fail('tier must be 0-5');
  const { rankVotes = {}, ...rest } = member;
  const { [key]: _old, ...mine } = rankVotes[voter] || {};
  return parseMember({ ...rest, rankVotes: { ...rankVotes, [voter]: tier ? { ...mine, [key]: tier } : mine } }, 0);
}

// the team's average is only told from this many votes on: below it, it would give away who voted what
const RANK_MIN_VOTES = 3;

/** One voter's overall rank: the rounded average of the criteria, only once all of them are scored. */
function overallOf(given) {
  if (!FIELD_KEYS.every((key) => given[key])) return undefined;
  return FIELD_KEYS.reduce((sum, key) => sum + given[key], 0) / FIELD_KEYS.length;   // unrounded: rounding each voter first can drop a whole rank
}

/** What leaves the server: who voted what stays here; the page gets, per criterion, the count, the average and the viewer's own vote. */
function hideRankVotes(member, viewer = '') {
  const { rankVotes, ...rest } = member;
  const rank = {};
  for (const key of ['all', ...RANK_KEYS]) {
    const tally = tallyOf(member, key);
    if (!tally.n) continue;
    const own = (rankVotes || {})[viewer];
    const mine = own && (key === 'all' ? Math.round(overallOf(own) || 0) : own[key]);
    rank[key] = { ...tally, ...(mine ? { mine } : {}) };
  }
  return Object.keys(rank).length ? { ...rest, rank } : rest;
}
const publicState = (state, viewer) => ({ ...state, members: (state.members || []).map((m) => hideRankVotes(m, viewer)) });

const MAX_TITLES = 12;
// a logged-in member's id (or, on older votes, a random id of the browser)
const VOTER = /^[a-z0-9-]{1,40}$/;

/** Renamed titles (lowercase old → new): votes on the old name move to the new one, nothing else changes. */
const RENAMED_TITLES = { 'thú đẻo': 'đi bộ dưỡng sinh' };
function renameTitles(titles) {
  if (!Array.isArray(titles)) return titles;
  const out = [];
  for (const t of titles) {
    const to = t && typeof t.text === 'string' && RENAMED_TITLES[t.text.trim().toLowerCase()];
    if (!to) { out.push(t); continue; }
    const same = titles.find((o) => o && typeof o.text === 'string' && o.text.trim().toLowerCase() === to);
    if (same) same.votes = [...new Set([...(same.votes || []), ...(t.votes || [])])];
    else out.push({ ...t, text: to });
  }
  return out;
}

/** Fun titles ("vua tốc độ") with the voters behind each one; written only through applyTitleVote. */
function parseTitles(input) {
  input = renameTitles(input);
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const t of input.slice(0, MAX_TITLES)) {
    if (!isObj(t) || typeof t.text !== 'string') continue;
    const text = t.text.trim().replace(/\s+/g, ' ').slice(0, 30);
    const votes = Array.isArray(t.votes) ? [...new Set(t.votes.filter((v) => typeof v === 'string' && VOTER.test(v)))].slice(0, 500) : [];
    if (text && votes.length && !out.some((o) => o.text.toLowerCase() === text.toLowerCase())) out.push({ text, votes });
  }
  return out;
}

/** One voter, one vote per member: voting a title moves the voter's vote there; on=false takes it back. */
function applyTitleVote(member, { title, voter, on }) {
  if (typeof voter !== 'string' || !VOTER.test(voter)) fail('voter is invalid');
  const text = typeof title === 'string' ? title.trim().replace(/\s+/g, ' ') : '';
  if (text.length < 2 || text.length > 30) fail('title must be 2-30 characters');
  const key = text.toLowerCase();
  const titles = (member.titles || []).map((t) => ({ text: t.text, votes: t.votes.filter((v) => v !== voter || (on && t.text.toLowerCase() === key)) }));
  if (on) {
    const found = titles.find((t) => t.text.toLowerCase() === key);
    if (found) { if (!found.votes.includes(voter)) found.votes.push(voter); }
    else if (titles.filter((t) => t.votes.length).length >= MAX_TITLES) fail('too many titles for this member');
    else titles.push({ text, votes: [voter] });
  }
  return parseMember({ ...member, titles: titles.filter((t) => t.votes.length) }, 0);
}

/** Takes back every title vote cast by this voter (emergency logout). Returns { state, removed }. */
function removeVotesBy(state, voter) {
  let removed = 0;
  const members = (state.members || []).map((member) => {
    let m = member;
    if (m.rankVotes && m.rankVotes[voter]) {
      const { [voter]: _gone, ...rankVotes } = m.rankVotes;
      removed += 1;
      m = { ...m, rankVotes };
    }
    if (!(m.titles || []).some((t) => t.votes.includes(voter))) return m;
    const titles = m.titles.map((t) => {
      if (t.votes.includes(voter)) removed += 1;
      return { ...t, votes: t.votes.filter((v) => v !== voter) };
    }).filter((t) => t.votes.length);
    return { ...m, titles };
  });
  return { state: removed ? { ...state, members } : state, removed };
}

/**
 * Fields only the server writes: the Zalo link (bot + admin approval) and the title votes (vote endpoint).
 * A full-state save from the page keeps the saved values, so nobody can forge a link or a vote by editing the request.
 */
function keepServerFields(clean, current) {
  const byId = new Map((current.members || []).map((m) => [m.id, m]));
  return {
    ...clean,
    members: clean.members.map((m) => {
      const { zaloId, zaloVerified, titles, rankVotes, rank, ...rest } = m;
      const was = byId.get(m.id);
      return { ...rest, zaloId: (was && was.zaloId) || '', ...(was && was.zaloVerified ? { zaloVerified: true } : {}), titles: (was && was.titles) || [], ...(was && was.rankVotes ? { rankVotes: was.rankVotes } : {}) };
    }),
  };
}

/** Fields the per-member update may change (never the id). */
const MEMBER_FIELDS = ['name', 'keeper', 'number', 'tier', 'goals', 'assists', 'avatar', 'club', 'clubName', 'clubLogo', 'avatarShape', 'character', 'clubColor'];

/** Applies a partial change to one member and returns the validated member. Throws ValidationError for bad values. */
function applyMemberPatch(existing, patch) {
  if (!isObj(patch)) fail('patch must be an object');
  const next = { ...existing };
  for (const key of MEMBER_FIELDS) if (Object.prototype.hasOwnProperty.call(patch, key)) next[key] = patch[key];
  return parseMember(next, 0);
}

/** Returns a clean copy of the client's state or throws ValidationError. */
function validateState(input) {
  if (!isObj(input)) fail('state must be an object');
  const { members, matches, venues = [], videos = [], poster, ...fundInput } = migrate(input);

  if (!Array.isArray(members) || members.length > LIMITS.members) fail('members must be an array');
  const memberIds = new Set();
  const cleanMembers = members.map((m, i) => {
    const clean = parseMember(m, i);
    if (memberIds.has(clean.id)) fail(`members[${i}].id is duplicated`);
    memberIds.add(clean.id);
    return clean;
  });
  const knownId = (v, field) => {
    const s = id(v, field);
    if (!memberIds.has(s)) fail(`${field} is not a member`);
    return s;
  };

  const cleanDeposits = parseDeposits(fundInput.deposits, knownId);
  const cleanPending = parsePending(fundInput.pending, memberIds)
    .filter((p) => !cleanDeposits.some((d) => d.memberId === p.memberId && d.month === p.month));
  const cleanExpenses = parseExpenses(fundInput.expenses);
  const fundFee = int(fundInput.fundFee, 0, 100000000, 'fundFee');

  if (!Array.isArray(venues) || venues.length > LIMITS.venues) fail('venues must be an array');
  const cleanVenues = venues.map((v, i) => parseVenue(v, i));
  if (!Array.isArray(videos) || videos.length > LIMITS.videos) fail('videos must be an array');
  const cleanVideos = videos.map((v, i) => parseVideo(v, i));
  if (new Set(cleanVideos.map((v) => v.id)).size !== cleanVideos.length) fail('videos have duplicate ids');
  if (new Set(cleanVenues.map((v) => v.id)).size !== cleanVenues.length) fail('venues have duplicate ids');

  if (!Array.isArray(matches) || matches.length > LIMITS.matches) fail('matches must be an array');
  const cleanMatches = matches.map((m, i) => {
    if (!isObj(m)) fail(`matches[${i}] is invalid`);
    const date = str(m.date, 25, `matches[${i}].date`);
    if (Number.isNaN(Date.parse(date))) fail(`matches[${i}].date is invalid`);
    if (!Array.isArray(m.teams) || m.teams.length > LIMITS.teams) fail(`matches[${i}].teams is invalid`);
    return {
      id: id(m.id, `matches[${i}].id`),
      date,
      location: str(m.location, 120, `matches[${i}].location`),
      ...(m.address ? { address: str(m.address, 200, `matches[${i}].address`, { optional: true }) } : {}),
      ...(m.mapUrl ? { mapUrl: httpsUrl(m.mapUrl, `matches[${i}].mapUrl`) } : {}),
      ...(m.venueId ? { venueId: id(m.venueId, `matches[${i}].venueId`) } : {}),
      note: str(m.note, 200, `matches[${i}].note`, { optional: true }),
      score: str(m.score, 20, `matches[${i}].score`, { optional: true }),
      teams: m.teams.map((team, t) => {
        if (!Array.isArray(team) || team.length > LIMITS.members) fail(`matches[${i}].teams[${t}] is invalid`);
        return team.map((v, k) => knownId(v, `matches[${i}].teams[${t}][${k}]`));
      }),
      ...(m.attendees === undefined ? {} : { attendees: matchAttendees(m.attendees, i, knownId) }),
      ...(m.costs === undefined ? {} : { costs: matchCosts(m.costs, i) }),
      ...(m.stats === undefined ? {} : { stats: matchStats(m.stats, i, knownId) }),
      ...(m.mvp ? { mvp: knownId(m.mvp, `matches[${i}].mvp`) } : {}),
      ...(isObj(m.mvpVotes) ? mvpVotesOf(m.mvpVotes, memberIds) : {}),
      ...(m.pitchTeam === 1 || m.pitchTeam === 2 ? { pitchTeam: m.pitchTeam } : {}),
      ...(Array.isArray(m.goalLog) && m.goalLog.length ? { goalLog: matchGoalLog(m.goalLog, memberIds) } : {}),
    };
  });

  const slug = (v, field) => {
    if (v === undefined || v === '') return '';
    if (typeof v !== 'string' || !/^[a-z0-9-]{1,40}$/.test(v)) fail(`${field} is invalid`);
    return v;
  };
  const cleanPoster = poster === undefined ? undefined
    : (isObj(poster) ? { bg: slug(poster.bg, 'poster.bg'), logo1: slug(poster.logo1, 'poster.logo1'), logo2: slug(poster.logo2, 'poster.logo2') } : fail('poster is invalid'));

  return {
    ...(cleanPoster ? { poster: cleanPoster } : {}),
    members: cleanMembers,
    deposits: cleanDeposits,
    pending: cleanPending,
    expenses: cleanExpenses,
    fundFee,
    venues: cleanVenues,
    videos: cleanVideos,
    matches: cleanMatches,
  };
}

async function redisCommand(redis, command) {
  const response = await fetch(redis.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${redis.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw new Error(`Upstash responded ${response.status}`);
  const data = await response.json();
  if (data.error) throw new Error(`Upstash error: ${data.error}`);
  return data.result;
}

/** Where state is stored in this environment; null means read-only. */
function getBackend(env = process.env) {
  const redis = getRedisConfig(env);
  if (redis) return { type: 'redis', redis };
  if (!env.VERCEL) return { type: 'file' };
  return null;
}

/** The tier follows the vote as it is now, not as it was at the member's last save (the criteria of the overall rank can change). */
function votedTier(member) {
  const { avg } = tallyOf(member, 'all');
  return avg ? { ...member, tier: Math.round(avg) } : member;
}

async function loadState(env = process.env) {
  const backend = getBackend(env);
  let raw = null;
  if (backend && backend.type === 'redis') raw = await redisCommand(backend.redis, ['GET', KEY]);
  if (backend && backend.type === 'file' && fs.existsSync(LOCAL_FILE)) raw = fs.readFileSync(LOCAL_FILE, 'utf8');
  const state = migrate(raw ? JSON.parse(raw) : JSON.parse(JSON.stringify(seed)));
  // Older saves: drop the removed "role" field and default the shirt number.
  state.members = (state.members || []).map(({ role, ...m }) => votedTier({ ...m, number: m.number ?? null, ...(Array.isArray(m.titles) ? { titles: renameTitles(m.titles) } : {}) }));
  if (!Array.isArray(state.venues)) state.venues = [];
  if (!Array.isArray(state.videos)) state.videos = [];
  // the score always follows the goal log
  state.matches = (state.matches || []).map((m) => withLogTotals(m, state.members));
  return state;
}

/* ---------- uploaded profile photos (kept out of the main state) ---------- */

const AVATAR_KEY = (memberId) => `soccer:avatar:${memberId}`;
const AVATAR_DIR = path.join(path.dirname(LOCAL_FILE), 'avatars');
// Photos are small JPEGs (a few KB); animated GIFs are stored as uploaded, up to 400 KB.
const MAX_AVATAR_BYTES = 400 * 1024;
const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

/** Checks a "data:image/...;base64,..." string and returns { type, data }. */
function parseAvatarDataUrl(value) {
  const match = typeof value === 'string' && value.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
  if (!match || !AVATAR_TYPES.includes(match[1])) fail('photo must be a JPEG, PNG, WebP or GIF image');
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > MAX_AVATAR_BYTES) fail('photo is too large');
  if (match[1] === 'image/gif' && !bytes.subarray(0, 4).toString('latin1').startsWith('GIF8')) fail('photo is not a valid GIF');
  return { type: match[1], data: match[2] };
}

async function saveAvatar(memberId, photo, env = process.env) {
  const backend = getBackend(env);
  if (!backend) throw new Error('No storage configured');
  const json = JSON.stringify(photo);
  if (backend.type === 'redis') {
    await redisCommand(backend.redis, ['SET', AVATAR_KEY(memberId), json]);
  } else {
    fs.mkdirSync(AVATAR_DIR, { recursive: true });
    fs.writeFileSync(path.join(AVATAR_DIR, `${memberId}.json`), json);
  }
}

async function loadAvatar(memberId, env = process.env) {
  const backend = getBackend(env);
  let raw = null;
  if (backend && backend.type === 'redis') raw = await redisCommand(backend.redis, ['GET', AVATAR_KEY(memberId)]);
  const file = path.join(AVATAR_DIR, `${memberId}.json`);
  if (backend && backend.type === 'file' && fs.existsSync(file)) raw = fs.readFileSync(file, 'utf8');
  return raw ? JSON.parse(raw) : null;
}

/* ---------- goal highlights from goal-tracker (kept out of the main state) ---------- */

// One "sheet" per video entry: the goals of that match, the clip around each one and the score, in match time.
// Time on video k = match time + videos[k].offset. The videos themselves stay on YouTube.
const HIGHLIGHTS_KEY = 'soccer:highlights';
const HIGHLIGHTS_FILE = path.join(path.dirname(LOCAL_FILE), 'highlights.json');
const SHEET_LIMITS = { videos: 4, goals: 100, clip: 300, duration: 6 * 3600, note: 5000 };
const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/** The YouTube video id of a link, or ''. */
function youtubeIdOf(link) {
  let url;
  try { url = new URL(String(link).trim()); } catch (err) { return ''; }
  const host = url.hostname.replace(/^www\.|^m\./, '');
  let found = '';
  if (host === 'youtu.be') found = url.pathname.split('/')[1] || '';
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    found = url.pathname === '/watch' ? url.searchParams.get('v') || '' : (url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/) || [])[1] || '';
  }
  return YT_ID.test(found) ? found : '';
}

/** Multi-line text (line breaks kept, other control characters dropped); '' when missing. */
function noteText(v, max, field) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string') fail(`${field} must be a string`);
  const s = v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f]/g, '').trim();
  if (s.length > max) fail(`${field} is too long`);
  return s;
}

function num(v, min, max, field) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) fail(`${field} must be a number between ${min} and ${max}`);
  return Math.round(v * 10) / 10;
}

/** Checks a sheet sent by goal-tracker; the score is counted again from the goals. */
function parseSheet(input) {
  if (!isObj(input)) fail('sheet must be an object');
  if (input.version !== 1) fail('sheet.version must be 1');
  const duration = num(input.duration, 1, SHEET_LIMITS.duration, 'sheet.duration');
  if (!Array.isArray(input.videos) || !input.videos.length || input.videos.length > SHEET_LIMITS.videos) fail('sheet.videos is invalid');
  const videos = input.videos.map((v, k) => {
    if (!isObj(v) || typeof v.youtubeId !== 'string' || !YT_ID.test(v.youtubeId)) fail(`sheet.videos[${k}].youtubeId is invalid`);
    // Goal timestamps in this video's own time, ready to post on YouTube (description or comment).
    const note = noteText(v.youtubeNote, SHEET_LIMITS.note, `sheet.videos[${k}].youtubeNote`);
    return {
      youtubeId: v.youtubeId,
      offset: num(v.offset, -SHEET_LIMITS.duration, SHEET_LIMITS.duration, `sheet.videos[${k}].offset`),
      duration: num(v.duration, 1, SHEET_LIMITS.duration, `sheet.videos[${k}].duration`),
      ...(note ? { youtubeNote: note } : {}),
    };
  });
  if (new Set(videos.map((v) => v.youtubeId)).size !== videos.length) fail('sheet.videos has duplicates');
  const teams = isObj(input.teams) ? input.teams : {};
  if (!Array.isArray(input.goals) || input.goals.length > SHEET_LIMITS.goals) fail('sheet.goals is invalid');
  const score = { A: 0, B: 0 };
  const goals = input.goals.map((g, i) => {
    const at = `sheet.goals[${i}]`;
    if (!isObj(g) || (g.team !== 'A' && g.team !== 'B')) fail(`${at}.team must be A or B`);
    const start = num(g.start, 0, duration, `${at}.start`);
    const end = num(g.end, 0, duration, `${at}.end`);
    if (end <= start || end - start > SHEET_LIMITS.clip) fail(`${at} must end after it starts, at most ${SHEET_LIMITS.clip}s later`);
    return { team: g.team, start, end };
  }).sort((a, b) => a.start - b.start).map((g, i) => {
    score[g.team] += 1;
    return { n: i + 1, ...g, score: `${score.A}-${score.B}` };
  });
  const when = typeof input.publishedAt === 'string' && !Number.isNaN(Date.parse(input.publishedAt)) ? new Date(input.publishedAt) : new Date();
  return {
    version: 1,
    publishedAt: when.toISOString(),
    videos,
    duration,
    teams: { A: str(teams.A, 40, 'sheet.teams.A', { optional: true }) || 'Đội A', B: str(teams.B, 40, 'sheet.teams.B', { optional: true }) || 'Đội B' },
    score,
    goals,
  };
}

/** The video entry whose links hold every video of the sheet, or undefined. */
function videoForSheet(state, sheet) {
  return (state.videos || []).find((v) => {
    const ids = new Set(v.links.map(youtubeIdOf));
    return sheet.videos.every((x) => ids.has(x.youtubeId));
  });
}

/** Every saved sheet, by video entry id. */
async function loadHighlights(env = process.env) {
  const backend = getBackend(env);
  if (backend && backend.type === 'redis') {
    const flat = (await redisCommand(backend.redis, ['HGETALL', HIGHLIGHTS_KEY])) || [];
    const out = {};
    for (let i = 0; i + 1 < flat.length; i += 2) out[flat[i]] = JSON.parse(flat[i + 1]);
    return out;
  }
  if (backend && backend.type === 'file' && fs.existsSync(HIGHLIGHTS_FILE)) return JSON.parse(fs.readFileSync(HIGHLIGHTS_FILE, 'utf8'));
  return {};
}

async function saveHighlights(videoId, sheet, env = process.env) {
  const backend = getBackend(env);
  if (!backend) throw new Error('No storage configured');
  if (backend.type === 'redis') {
    await redisCommand(backend.redis, ['HSET', HIGHLIGHTS_KEY, videoId, JSON.stringify(sheet)]);
  } else {
    const all = await loadHighlights(env);
    all[videoId] = sheet;
    fs.mkdirSync(path.dirname(HIGHLIGHTS_FILE), { recursive: true });
    fs.writeFileSync(HIGHLIGHTS_FILE, JSON.stringify(all));
  }
}

async function saveState(state, env = process.env) {
  const backend = getBackend(env);
  if (!backend) throw new Error('No storage configured');
  const json = JSON.stringify(state);
  if (backend.type === 'redis') {
    await redisCommand(backend.redis, ['SET', KEY, json]);
  } else {
    fs.mkdirSync(path.dirname(LOCAL_FILE), { recursive: true });
    fs.writeFileSync(LOCAL_FILE, json);
  }
}

/**
 * The score of a match is counted from its goal log (the bot's /g reports): one point for the scorer's team, an own goal
 * for the other team. Returns "A-B", or null when no logged goal can be placed in a team (then the stored score stays).
 */
function logScore(match) {
  const v = [0, 0];
  let counted = 0;
  ((match && match.goalLog) || []).forEach((e) => {
    const team = e.scorer ? ((match.teams) || []).findIndex((ids) => ids.includes(e.scorer)) : -1;
    if (team < 0) return;
    v[e.og ? 1 - team : team] += 1;
    counted += 1;
  });
  return counted ? `${v[0]}-${v[1]}` : null;
}

/** Goals (g) and assists (a) per member counted from a goal log; own goals are nobody's goal. */
function logStats(match) {
  const out = {};
  const add = (id, key) => { if (!id) return; out[id] = out[id] || { g: 0, a: 0 }; out[id][key] += 1; };
  ((match && match.goalLog) || []).forEach((e) => { if (!e.og) add(e.scorer, 'g'); add(e.assist, 'a'); });
  return out;
}

/**
 * A short commentary for each logged goal (aligned with the log): who opened the score, a brace / hat-trick, an equaliser,
 * the lead going up or being cut. "" when the goal's team is not known (no teams, or an assist-only report).
 */
function goalComments(match, members = []) {
  const nameOf = (id) => { const m = members.find((x) => x.id === id); return m ? m.name : ''; };
  const log = (match && match.goalLog) || [];
  const teams = (match && match.teams) || [];
  const side = (id) => teams.findIndex((ids) => ids.includes(id));
  const v = [0, 0];
  const own = {};
  const NAMES = ['Đội 1', 'Đội 2'];
  return log.map((e) => {
    const t = e.scorer ? side(e.scorer) : -1;
    if (t < 0) return '';
    const s = e.og ? 1 - t : t; // the side that gets the point
    const us0 = v[s];
    const them = v[1 - s];
    v[s] += 1;
    const us = us0 + 1;
    const out = [];
    if (!e.og) {
      own[e.scorer] = (own[e.scorer] || 0) + 1;
      const n = own[e.scorer];
      const who = nameOf(e.scorer) ? ` của ${nameOf(e.scorer)}` : '';
      if (n === 2) out.push(`Cú đúp${who}!`);
      else if (n === 3) out.push(`Hat-trick${who}!`);
      else if (n === 4) out.push(`Poker${who}!`);
      else if (n >= 5) out.push(`${nameOf(e.scorer) || 'Anh ấy'} ${n} bàn rồi, quá đỉnh!`);
    }
    const name = NAMES[s];
    if (us0 + them === 0) out.push(`${name} mở tỉ số`);
    else if (us0 < them && us === them) out.push(`${name} gỡ hòa ${us}-${them}`);
    else if (us0 === them) out.push(`${name} vươn lên dẫn ${us}-${them}`);
    else if (us0 > them) out.push(`${name} nới rộng cách biệt lên ${us - them} bàn`);
    else out.push(`${name} rút ngắn còn ${them - us} bàn`);
    return out.join(' · ');
  });
}

/** A match that has a goal log takes its score and its per-player stats from it (the log is the truth). */
function withLogTotals(match, members = []) {
  if (!match || !Array.isArray(match.goalLog) || !match.goalLog.length) return match;
  const sc = logScore(match);
  const notes = goalComments(match, members);
  return { ...match, stats: logStats(match), ...(sc ? { score: sc } : {}), goalLog: match.goalLog.map((e, i) => (notes[i] ? { ...e, note: notes[i] } : e)) };
}

module.exports = {
  tallyOf,
  RANK_KEYS,
  FIELD_KEYS,
  votedTier,
  logScore,
  goalComments,
  logStats,
  withLogTotals,
  ValidationError, validateState, applyMemberPatch, applyTitleVote, applyRankVote, hideRankVotes, publicState, removeVotesBy, keepServerFields, loadState, saveState, getBackend, redisCommand,
  parseAvatarDataUrl, saveAvatar, loadAvatar,
  youtubeIdOf, parseSheet, videoForSheet, loadHighlights, saveHighlights,
};
