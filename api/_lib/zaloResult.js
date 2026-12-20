'use strict';

/** "Show kết quả trận": the latest match that has a score or stats entered, as text and as a picture (/api/result). */

const { norm, findMembers } = require('./zaloData');
const { whenText } = require('./lineupImage');

/** "show kết quả trận", "xem tỉ số trận", "kết quả trận vừa rồi"... */
const resultIntent = (body) => {
  const t = norm(body);
  return !/\b(du doan|du toan|doan|tien tri|tran toi|sap toi|ngay mai)\b/.test(t) && /\b(ket qua|ti so|ty so)\b/.test(t) && /\btran\b/.test(t);
};

const parseScore = (s) => { const m = /(\d+)\s*[-–:]\s*(\d+)/.exec(String(s || '')); return m ? [Number(m[1]), Number(m[2])] : null; };

/** Latest match (by date) with a score or per-player stats; optional id. */
function pickResult(state, matchId) {
  const has = (m) => m.score || (m.stats && Object.keys(m.stats).length);
  const list = (state.matches || []).filter((m) => (matchId ? m.id === matchId : has(m)));
  return [...list].sort((a, b) => b.date.localeCompare(a.date))[0] || null;
}

/** { match, score: [a, b] | null, teams: [{ name, count }], scorers: [{ name, team, g, a }], mvp } or null. */
function resultData(state, matchId) {
  const match = pickResult(state, matchId);
  if (!match) return null;
  const byId = new Map((state.members || []).map((m) => [m.id, m]));
  const teamOf = (id) => (match.teams || []).findIndex((ids) => ids.includes(id)) + 1;
  const scorers = Object.entries(match.stats || {})
    .map(([id, s]) => ({ id, name: (byId.get(id) || {}).name, team: teamOf(id), g: s.g || 0, a: s.a || 0 }))
    .filter((r) => r.name && r.g + r.a > 0)
    .sort((x, y) => y.g - x.g || y.a - x.a)
    ;
  const star = match.mvp && byId.get(match.mvp);
  const mvp = star ? { name: star.name, team: teamOf(star.id), number: star.number, g: ((match.stats || {})[star.id] || {}).g || 0, a: ((match.stats || {})[star.id] || {}).a || 0, member: star } : null;
  const teams = [0, 1].map((i) => ({ name: `Đội ${i + 1}`, count: ((match.teams || [])[i] || []).length }));
  return { match, score: parseScore(match.score), teams, scorers, mvp };
}

/** No MVP chosen yet but votes were cast through /mvp: who leads. */
function leaderLine(state, match) {
  const count = new Map();
  Object.values(match.mvpVotes || {}).forEach((id) => count.set(id, (count.get(id) || 0) + 1));
  const top = [...count.entries()].sort((x, y) => y[1] - x[1])[0];
  const m = top && (state.members || []).find((x) => x.id === top[0]);
  return m ? `🏆 MVP đang dẫn: ${m.name} (${top[1]} phiếu)` : null;
}

function resultText(state) {
  const d = resultData(state);
  if (!d) return 'Chưa có trận nào được nhập tỉ số hay thành tích trên website nha 🙌';
  const { match, score } = d;
  const verdict = !score ? '' : score[0] === score[1] ? ' (hòa)' : ` (Đội ${score[0] > score[1] ? 1 : 2} thắng)`;
  return [
    `🏁 KẾT QUẢ ${[whenText(match.date), match.location].filter(Boolean).join(' · ')}`,
    score ? `🔢 Đội 1 ${score[0]} - ${score[1]} Đội 2${verdict}` : (match.goalLog && match.goalLog.length ? '🔢 Chưa có tỉ số (chia đội để tính từ các bàn đã ghi)' : '🔢 Chưa có tỉ số'),
    d.mvp ? `👑 MVP: ${d.mvp.name}` : leaderLine(state, match),
    d.scorers.length ? `⚽ ${d.scorers.map((r) => `${r.name} ${r.g}b${r.a ? `+${r.a}kt` : ''}`).join(', ')}` : null,
  ].filter(Boolean).join('\n');
}

/** Picture URL, '' when there is nothing to show. */
const resultPhoto = (state) => { const d = resultData(state); return d ? `/api/result?m=${encodeURIComponent(d.match.id)}` : ''; };

/** True when the question names a member (then it is that member's question, not the match result). */
const namesMember = (state, body) => findMembers(state, norm(body)).length > 0;

/** Poster data for the MVP vote standings of one match: { heading, sub, rows: [{ label, note, n, held }] } or null without votes. */
function mvpView(state, matchId) {
  const match = (state.matches || []).find((m) => m.id === matchId);
  if (!match) return null;
  const count = new Map();
  Object.values(match.mvpVotes || {}).forEach((id) => count.set(id, (count.get(id) || 0) + 1));
  // a chosen MVP always heads the list, with or without votes
  const ranked = [...count.entries()].sort((x, y) => y[1] - x[1]);
  if (match.mvp) ranked.unshift([match.mvp, count.get(match.mvp) || 0]);
  const rows = ranked.filter(([id], i) => ranked.findIndex((r) => r[0] === id) === i).slice(0, 3).map(([id, n], i) => {
    const m = (state.members || []).find((x) => x.id === id);
    const side = (match.teams || []).findIndex((ids) => ids.includes(id));
    return m && { label: m.name, note: [m.number != null ? `Số ${m.number}` : '', side >= 0 ? `Đội ${side + 1}` : ''].filter(Boolean).join(' · '), n, held: i === 0 };
  }).filter(Boolean);
  if (!rows.length) return null;
  const pool = new Set((match.attendees && match.attendees.length ? match.attendees : (match.teams || []).flat()));
  const waiting = [...pool].map((id) => (state.members || []).find((x) => x.id === id)).filter((m) => m && (m.zaloId || m.zaloName) && !(match.mvpVotes || {})[m.id]).map((m) => m.name);
  const left = waiting.length;
  const sub = match.mvp ? 'Đã chốt MVP' : left ? `Còn ${left} người chưa vote` : 'Mọi người đã vote';
  return { kicker: match.mvp ? 'NGƯỜI HÙNG TRẬN ĐẤU' : 'BÌNH CHỌN', extra: !match.mvp && left ? { title: `Chưa vote (${left})`, names: waiting } : null, heading: 'MVP', sub: `${whenText(match.date)} · ${sub}`, rows };
}

module.exports = { mvpView, resultIntent, resultData, resultText, resultPhoto, namesMember };
