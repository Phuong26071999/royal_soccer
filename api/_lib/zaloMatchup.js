'use strict';

/**
 * "@Bot đánh giá sức mạnh 2 đội, cầu thủ nào toả sáng, Thầy Quân liệu có té tiếp": a short scouting report of the next
 * lined-up match from the real data (tiers + career goals/assists), with a light tease for any member named in the question.
 */

const { norm, careerOf } = require('./zaloData');
const { pickMatch, whenText } = require('./lineupImage');

/** Asks to rate / compare the two teams or to name who will shine. */
const matchupIntent = (body) => {
  const t = norm(body);
  return (/\b(danh gia|so sanh|soi keo|nhan dinh|phan tich|du doan)\b/.test(t) && /\b(doi|suc manh|keo|tran)\b/.test(t)) || /\btoa sang\b/.test(t) || /\bsuc manh (2|hai) doi\b/.test(t);
};

const label = (n) => (n >= 4.2 ? 'rất mạnh' : n >= 3.4 ? 'khá' : n >= 2.6 ? 'tầm trung' : 'còn non');

/** Members of the match teams whose name shows up in the question ("Thầy Quân" -> Quân). Longest name first, then a last-word match. */
function mentioned(body, rows) {
  const t = ` ${norm(body)} `;
  const full = rows.filter((r) => t.includes(` ${norm(r.m.name)} `));
  if (full.length) return full;
  return rows.filter((r) => { const w = norm(r.m.name).split(' ').pop(); return w.length > 2 && t.includes(` ${w} `); });
}

function matchupAnswer(state, body, now = Date.now()) {
  const match = pickMatch(state, now);
  if (!match) return 'Chưa có trận nào được chia đội nên mình chưa đánh giá được 🙏 Vào tab “Chia đội” chia rồi lưu vào trận nha.';
  const byId = new Map((state.members || []).map((m) => [m.id, m]));
  const teams = match.teams.map((ids, i) => {
    const rows = ids.map((id) => byId.get(id)).filter(Boolean).map((m) => ({ m, c: careerOf(state, m), tier: m.tier || 3 }));
    const power = rows.length ? rows.reduce((s, r) => s + r.tier, 0) / rows.length : 0;
    const star = [...rows].sort((a, b) => b.tier - a.tier || (b.c.goals + b.c.assists) - (a.c.goals + a.c.assists))[0];
    return { name: `Đội ${i + 1}`, rows, power, star, goals: rows.reduce((s, r) => s + r.c.goals, 0) };
  });
  const [a, b] = teams;
  const gap = a.power - b.power;
  const verdict = Math.abs(gap) < 0.15 ? 'Hai đội ngang cơ, kèo này cân tới phút cuối 🔥'
    : `${gap > 0 ? a.name : b.name} nhỉnh hơn về trình độ (chênh ${Math.abs(gap).toFixed(1)} điểm), nhưng bóng tròn mà, chưa biết trước đâu 😉`;
  const line = (t) => `• ${t.name}: ${t.rows.length} người, trình độ TB ${t.power.toFixed(1)}/5 (${label(t.power)}), tổng ${t.goals} bàn sự nghiệp${t.star ? `. Ngôi sao: ${t.star.m.name}${t.star.c.goals ? ` (${t.star.c.goals} bàn, ${t.star.c.assists} kiến tạo)` : ''}` : ''}`;
  const all = teams.flatMap((t) => t.rows.map((r) => ({ ...r, team: t.name })));
  const hot = [...all].sort((x, y) => (y.c.goals + y.c.assists) - (x.c.goals + x.c.assists) || y.tier - x.tier).slice(0, 3).filter((r) => r.c.goals + r.c.assists > 0);
  const named = mentioned(body, all).slice(0, 2).map((r) => {
    const risky = r.tier <= 2 ? 'Nghe nói giò còn đang lên, té là chuyện bình thường' : r.tier >= 4 ? 'Trình độ cao thế này chắc ít té, trừ khi sân trơn' : 'Té hay không tùy hôm đó sân có trơn không';
    return `😏 ${r.m.name} (${r.team}): ${risky}. Nhớ buộc dây giày kỹ nha!`;
  });
  return [
    `📊 Soi kèo ${[whenText(match.date), match.location].filter(Boolean).join(' · ')}`,
    line(a), line(b), verdict,
    hot.length ? `🌟 Dễ toả sáng: ${hot.map((r) => `${r.m.name} (${r.team})`).join(', ')}` : null,
    ...named,
  ].filter(Boolean).join('\n').slice(0, 1800);
}

module.exports = { matchupIntent, matchupAnswer };
