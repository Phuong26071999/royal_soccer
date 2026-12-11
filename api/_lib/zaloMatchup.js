'use strict';

/**
 * "@Bot đánh giá sức mạnh 2 đội, cầu thủ nào toả sáng, Thầy Quân liệu có té tiếp": a short scouting report of the next
 * lined-up match from the real data (tiers + career goals/assists), with a light tease for any member named in the question.
 */

const { norm, careerOf, findMembers } = require('./zaloData');
const { nextLinedUp, whenText } = require('./lineupImage');
const { pitchResult } = require('./pitchImage');

/** Asks to rate / compare the two teams or to name who will shine. */
const matchupIntent = (body) => {
  const t = norm(body);
  return (/\b(danh gia|so sanh|soi keo|nhan dinh|phan tich|du doan)\b/.test(t) && /\b(doi|suc manh|keo|tran)\b/.test(t)) || /\b(soi|so) keo\b/.test(t) || /\btoa sang\b/.test(t) || /\bsuc manh (2|hai) doi\b/.test(t);
};

const powerLabel = (n) => (n >= 4.2 ? 'rất mạnh' : n >= 3.4 ? 'khá' : n >= 2.6 ? 'tầm trung' : 'còn non');

/** Members of the match teams whose name shows up in the question ("Thầy Quân" -> Quân). Longest name first, then a last-word match. */
function mentioned(body, rows) {
  const t = ` ${norm(body)} `;
  const full = rows.filter((r) => t.includes(` ${norm(r.m.name)} `));
  if (full.length) return full;
  return rows.filter((r) => { const w = norm(r.m.name).split(' ').pop(); return w.length > 2 && t.includes(` ${w} `); });
}

/** The numbers behind the report: { match, teams: [{ name, rows, power, star, goals }], gap, hot, named, verdict, tease } or null without a lined-up match. */
function matchupData(state, body = '', now = Date.now(), whoIds = null) {
  const match = nextLinedUp(state, now);
  if (!match) return null;
  const byId = new Map((state.members || []).map((m) => [m.id, m]));
  const teams = match.teams.map((ids, i) => {
    const rows = ids.map((id) => byId.get(id)).filter(Boolean).map((m) => ({ m, c: careerOf(state, m), tier: m.tier || 3 }));
    const power = rows.length ? rows.reduce((s, r) => s + r.tier, 0) / rows.length : 0;
    const star = [...rows].sort((x, y) => y.tier - x.tier || (y.c.goals + y.c.assists) - (x.c.goals + x.c.assists))[0];
    return { name: `Đội ${i + 1}`, rows, power, star, goals: rows.reduce((sum, r) => sum + r.c.goals, 0) };
  });
  const all = teams.flatMap((t) => t.rows.map((r) => ({ ...r, team: t.name })));
  const hot = [...all].sort((x, y) => (y.c.goals + y.c.assists) - (x.c.goals + x.c.assists) || y.tier - x.tier).slice(0, 3).filter((r) => r.c.goals + r.c.assists > 0);
  const named = (whoIds ? all.filter((r) => whoIds.includes(r.m.id)) : mentioned(body, all)).slice(0, 2);
  const gap = teams[0].power - teams[1].power;
  const verdict = Math.abs(gap) < 0.15 ? 'Hai đội ngang cơ, kèo này cân tới phút cuối 🔥'
    : `${gap > 0 ? teams[0].name : teams[1].name} nhỉnh hơn về trình độ (chênh ${Math.abs(gap).toFixed(1)} điểm), nhưng bóng tròn mà, chưa biết trước đâu 😉`;
  const tease = (r) => (r.tier <= 2 ? 'Nghe nói giò còn đang lên, té là chuyện bình thường' : r.tier >= 4 ? 'Trình độ cao thế này chắc ít té, trừ khi sân trơn' : 'Té hay không tùy hôm đó sân có trơn không');
  return { match, teams, gap, hot, named, verdict, tease };
}

function matchupAnswer(state, body, now = Date.now()) {
  const d = matchupData(state, body, now);
  if (!d) return 'Chưa có trận sắp tới nào được chia đội nên mình chưa đánh giá được 🙏 Vào tab “Chia đội” chia rồi lưu vào trận nha.';
  const [a, b] = d.teams;
  const line = (t) => `• ${t.name}: ${t.rows.length} người, trình độ TB ${t.power.toFixed(1)}/5 (${powerLabel(t.power)}), tổng ${t.goals} bàn sự nghiệp${t.star ? `. Ngôi sao: ${t.star.m.name}${t.star.c.goals ? ` (${t.star.c.goals} bàn, ${t.star.c.assists} kiến tạo)` : ''}` : ''}`;
  return [
    `📊 Soi kèo ${[whenText(d.match.date), d.match.location].filter(Boolean).join(' · ')}`,
    line(a), line(b), d.verdict,
    d.hot.length ? `🌟 Dễ toả sáng: ${d.hot.map((r) => `${r.m.name} (${r.team})`).join(', ')}` : null,
    ...d.named.map((r) => `😏 ${r.m.name} (${r.team}): ${d.tease(r)}. Nhớ buộc dây giày kỹ nha!`),
  ].filter(Boolean).join('\n').slice(0, 1800);
}

/** URL of the picture for a question (the members named in it ride along as ?who=), '' when there is no lined-up match. */
function matchupPhoto(state, body, now = Date.now()) {
  const d = matchupData(state, body, now);
  if (!d) return '';
  const who = d.named.map((r) => encodeURIComponent(r.m.id)).join(',');
  return `/api/matchup${who ? `?who=${who}` : ''}`;
}

/** "David vào đội nào sẽ hợp lí hơn": which team a member would balance best. */
const placeIntent = (body) => {
  const t = norm(body);
  return (/\bdoi nao\b/.test(t) && /\b(vao|o|xep|hop|nen|can bang|on)\b/.test(t)) || /\bdoi nao( vay| the| ha| z)?\s*\??$/.test(t) || (/\bdoi [12]\b/.test(t) && /\b(hop|nen|can bang|on)\b/.test(t));
};

function placeAnswer(state, body, now = Date.now()) {
  const match = nextLinedUp(state, now);
  if (!match) return 'Chưa có trận sắp tới nào được chia đội nên mình chưa gợi ý được 🙏 Vào tab “Chia đội” chia rồi lưu vào trận nha.';
  const input = norm(body);
  const num = /\bso (\d{1,3})\b/.exec(input);
  // "David số 30": the shirt number tells apart members with the same name
  const who = (num && (state.members || []).find((m) => String(m.number) === num[1])) || findMembers(state, input)[0];
  const asked = /\bdoi ([12])\b/.exec(input);
  if (!who) return 'Bạn nói rõ tên cầu thủ giúp mình nha, ví dụ “Hùng vào đội nào hợp lí hơn” 🙂';
  const byId = new Map((state.members || []).map((m) => [m.id, m]));
  const tier = who.tier || 3;
  const teams = match.teams.map((ids, i) => {
    const others = ids.filter((id) => id !== who.id).map((id) => byId.get(id)).filter(Boolean);
    return { name: `Đội ${i + 1}`, n: others.length, sum: others.reduce((s, m) => s + (m.tier || 3), 0), has: ids.includes(who.id) };
  });
  const avg = (t, plus) => (t.sum + (plus ? tier : 0)) / ((t.n + (plus ? 1 : 0)) || 1);
  // put him in team k: how far apart are the averages, and how uneven are the head counts
  const option = (k) => ({
    team: teams[k], gap: Math.abs(avg(teams[k], true) - avg(teams[1 - k], false)), size: Math.abs(teams[k].n + 1 - teams[1 - k].n),
  });
  const best = [option(0), option(1)].sort((x, y) => x.size - y.size || x.gap - y.gap)[0];
  const here = teams.find((t) => t.has);
  const stats = teams.map((t) => `${t.name}: ${t.n} người, TB ${avg(t, false).toFixed(1)}/5`).join(' | ');
  const askedTeam = asked && teams[Number(asked[1]) - 1];
  const ending = askedTeam
    ? (askedTeam === best.team ? `Đúng rồi, ${askedTeam.name} hợp với ${who.name} hơn 👍` : `Chưa chắc, ${best.team.name} mới cân hơn cho ${who.name} 🤔`)
    : here
    ? (here === best.team ? `Hiện ${who.name} đang ở ${here.name}, vậy là hợp lí rồi 👍` : `Hiện ${who.name} đang ở ${here.name}, nhưng sang ${best.team.name} sẽ cân hơn 🔄`)
    : `Gợi ý: cho ${who.name} vào ${best.team.name} 👉`;
  return `⚖️ ${who.name} (trình độ ${tier}/5), không tính ${who.name}:
${stats}
Chênh lệch sau khi xếp vào ${best.team.name}: ${best.gap.toFixed(1)} điểm.
${ending}`;
}

/** "Chọn ra 2 hoặc 3 người trong team đi lấy cơm": pick random members from the whole member list. */
const pickIntent = (body) => {
  const t = norm(body);
  return (/\b(chon|random|boc|bat|rut|cu)\b/.test(t) && /\b\d+( hoac \d+)? nguoi\b/.test(t)) || /\b(lay com|mua com|di mua com|dat com|lay nuoc|mua nuoc|di mua nuoc)\b/.test(t);
};

function pickAnswer(state, body, now = Date.now(), rand = Math.random) {
  const t = norm(body);
  const nums = [...t.matchAll(/\b(\d{1,2})\b/g)].map((m) => Number(m[1])).filter((n) => n > 0);
  const lo = nums.length ? Math.min(nums[0], nums[1] || nums[0]) : 2;
  const hi = nums.length ? Math.max(nums[0], nums[1] || nums[0]) : 2;
  const pool = state.members || [];
  if (!pool.length) return 'Chưa có thành viên nào để chọn 🙏';
  const n = Math.min(pool.length, lo + Math.floor(rand() * (hi - lo + 1)));
  const left = [...pool];
  const picked = [];
  while (picked.length < n) picked.push(left.splice(Math.floor(rand() * left.length), 1)[0]);
  const task = /\b(lay nuoc|mua nuoc|di mua nuoc)\b/.test(t) ? 'đi lấy nước 🥤' : /\b(lay com|mua com|di mua|dat com)\b/.test(t) ? 'đi lấy cơm 🍚' : 'được chọn 🎲';
  return `🎲 Bốc ngẫu nhiên ${n}/${pool.length} người: ${picked.map((m) => m.name).join(', ')} ${task}`;
}

/** "Đội nào mặc áo pitch": flip a coin 7 times (heads = Đội 1, tails = Đội 2), the majority wears the pitch bibs. */
const pitchIntent = (body) => { const t = norm(body); return /\bpitch\b/.test(t) && /\b(doi nao|ai|mac|ao|tung|boc|chon)\b/.test(t); };

/** Random toss as 'T' + 7 flips: T = team ('1'|'2') that owns heads, flips '1' = heads. */
const pitchFlips = (rand = Math.random) => (rand() < 0.5 ? '1' : '2') + Array.from({ length: 7 }, () => (rand() < 0.5 ? '1' : '0')).join('');

function pitchAnswer(f) {
  const { headsTeam, flips, heads, tails, winner } = pitchResult(f);
  return `🪙 Ngửa = Đội ${headsTeam}, Sấp = Đội ${3 - headsTeam}
Tung 7 lần: ${[...flips].map((c) => (c === '1' ? 'Ngửa' : 'Sấp')).join(' · ')}
Ngửa ${heads} - Sấp ${tails}
👕 Đội ${winner} mặc áo pitch!`;
}

/** "Đội 2 là đội nào" / "đội 1 gồm ai": who is in a numbered team of the next lined-up match. */
const teamIntent = (body) => /\bdoi (\d+|mot|hai|ba) (la doi nao|la ai|gom ai|gom nhung ai|co ai|co nhung ai|la nhung ai)\b/.test(norm(body));

function teamAnswer(state, body, now = Date.now()) {
  const match = nextLinedUp(state, now);
  if (!match) return 'Chưa có trận sắp tới nào được chia đội nên mình chưa trả lời được 🙏 Vào tab “Chia đội” chia rồi lưu vào trận nha.';
  const byId = new Map((state.members || []).map((m) => [m.id, m]));
  const names = (ids) => ids.map((id) => byId.get(id)).filter(Boolean).map((m) => m.name);
  const w = /\bdoi (\d+|mot|hai|ba)\b/.exec(norm(body))[1];
  const k = ({ mot: 1, hai: 2, ba: 3 }[w] || Number(w)) - 1;
  if (!match.teams[k]) return `Trận này chỉ có ${match.teams.length} đội thôi, làm gì có Đội ${k + 1} 😅`;
  const list = names(match.teams[k] || []);
  return `👥 Đội ${k + 1} (${list.length} người) ${[whenText(match.date), match.location].filter(Boolean).join(' · ')}:
${list.join(', ') || 'chưa có ai'}`;
}

module.exports = { teamIntent, teamAnswer, pitchIntent, pitchAnswer, pitchFlips, pickIntent, pickAnswer, matchupIntent, matchupAnswer, matchupData, matchupPhoto, powerLabel, placeIntent, placeAnswer };
