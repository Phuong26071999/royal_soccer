const { matchupIntent, matchupAnswer } = require('../../api/_lib/zaloMatchup');

const state = {
  members: [
    { id: 'a', name: 'Hùng', tier: 5, goals: 10, assists: 2 },
    { id: 'b', name: 'Nam', tier: 3 },
    { id: 'c', name: 'Thầy Quân', tier: 2 },
    { id: 'd', name: 'Tú', tier: 3, assists: 5 },
  ],
  matches: [{ id: 'm1', date: '2099-01-01T18:00', location: 'Sân A', teams: [['a', 'b'], ['c', 'd']], stats: {} }],
};

describe('team matchup question', () => {
  it('recognises the question', () => {
    expect(matchupIntent('đánh giá sức mạnh 2 đội, cầu thủ nào toả sáng, Thầy Quân liệu có té tiếp')).toBe(true);
    expect(matchupIntent('trận tới khi nào')).toBe(false);
  });
  it('rates both teams, names the stars and teases the named member', () => {
    const out = matchupAnswer(state, 'đánh giá sức mạnh 2 đội, Thầy Quân liệu có té tiếp', 0);
    expect(out).toContain('Đội 1');
    expect(out).toContain('Đội 2');
    expect(out).toContain('Hùng');
    expect(out).toContain('Thầy Quân');
  });
  it('says so when no match has teams', () => {
    expect(matchupAnswer({ members: [], matches: [] }, 'đánh giá 2 đội')).toContain('Chưa có trận');
  });
});
