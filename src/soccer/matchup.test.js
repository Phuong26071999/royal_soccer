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
    expect(matchupIntent('so kèo 2 đội')).toBe(true);
    expect(matchupIntent('soi kèo')).toBe(true);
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

describe('matchup picture', () => {
  const { matchupPhoto } = require('../../api/_lib/zaloMatchup');
  const { buildMatchupSvg } = require('../../api/_lib/matchupImage');
  it('links the picture and carries the named member', () => {
    expect(matchupPhoto(state, 'Thầy Quân té tiếp', 0)).toBe('/api/matchup?who=c');
    expect(matchupPhoto({ members: [], matches: [] }, 'x', 0)).toBe('');
  });
  it('draws both teams', () => {
    const svg = buildMatchupSvg({ teams: [{ name: 'Đội 1', power: 4, label: 'rất mạnh', count: 3, goals: 5, star: 'A' }, { name: 'Đội 2', power: 2, label: 'còn non', count: 3, goals: 1, star: 'B' }], verdict: 'x' });
    expect(svg).toContain('SOI');
    expect(svg).toContain('ĐỘI 2');
  });
});

describe('which team fits a member', () => {
  const { placeIntent, placeAnswer } = require('../../api/_lib/zaloMatchup');
  it('recognises the question', () => {
    expect(placeIntent('David vào đội nào sẽ hợp lí hơn')).toBe(true);
    expect(placeIntent('trận tới khi nào')).toBe(false);
    expect(placeIntent('David đội nào')).toBe(true);
    expect(placeIntent('đội nào mạnh hơn')).toBe(false);
  });
  it('suggests the team that balances best', () => {
    const st = { ...state, members: [...state.members, { id: 'e', name: 'David', tier: 5 }] };
    const out = placeAnswer(st, 'David vào đội nào hợp lí hơn', 0);
    expect(out).toContain('David');
    expect(out).toMatch(/Đội [12]/);
  });
  it('asks for a name when none is found', () => {
    expect(placeAnswer(state, 'ai vào đội nào', 0)).toContain('tên');
  });
});

describe('"đội 2 hợp với David số 30 hơn hả"', () => {
  const { placeIntent, placeAnswer } = require('../../api/_lib/zaloMatchup');
  const st = { ...state, members: [...state.members, { id: 'e', name: 'David', number: 30, tier: 5 }, { id: 'f', name: 'David', number: 7, tier: 1 }] };
  it('is recognised and picks the member by shirt number', () => {
    expect(placeIntent('đội 2 hợp với David số 30 hơn hả')).toBe(true);
    const out = placeAnswer(st, 'đội 2 hợp với David số 30 hơn hả', 0);
    expect(out).toContain('trình độ 5/5');
    expect(out).toMatch(/Đúng rồi|Chưa chắc/);
  });
});

describe('"David số 30 trận gần nhất"', () => {
  const { dataReply } = require('../../api/_lib/zaloData');
  const st = {
    members: [{ id: 'e', name: 'David', number: 30, tier: 5 }, { id: 'f', name: 'David', number: 7, tier: 1 }],
    matches: [
      { id: 'm1', date: '2020-01-01T18:00', location: 'Sân A', teams: [['e'], ['f']], score: '3-2', stats: { e: { g: 2, a: 1 } }, mvp: 'e' },
      { id: 'm2', date: '2020-02-01T18:00', location: 'Sân B', teams: [['f'], []], stats: {} },
    ],
  };
  it('reports the latest match that member played', () => {
    const out = dataReply('David số 30 trận gần nhất', st, { now: Date.parse('2021-01-01T00:00:00Z') });
    expect(out).toContain('Sân A');
    expect(out).toContain('2 bàn');
    expect(out).toContain('MVP');
    expect(out).toContain('Đội 1');
  });
});

describe('why is X tier A', () => {
  const { dataReply, memberPhoto } = require('../../api/_lib/zaloData');
  const st = { ...state, funds: [], venues: [], videos: [] };
  it('explains the tier and shows the card', () => {
    const out = dataReply('tại sao Hùng lại hạng A', st, { now: 0 });
    expect(out).toContain('Hạng');
    expect(out).toContain('admin');
    expect(memberPhoto('tại sao Hùng lại hạng A', st)).toContain('/api/member-card?m=a');
  });
});

describe('random pick for the rice run', () => {
  const { pickIntent, pickAnswer } = require('../../api/_lib/zaloMatchup');
  it('recognises and picks 2-3 distinct members', () => {
    expect(pickIntent('Chọn ra 2 hoặc 3 người trong team đi lấy cơm')).toBe(true);
    expect(pickIntent('lấy cơm')).toBe(true);
    expect(pickIntent('lấy nước')).toBe(true);
    expect(pickAnswer(state, 'lấy nước', 0, () => 0)).toContain('lấy nước');
    expect(pickIntent('ai đi lấy cơm đây')).toBe(true);
    expect(pickIntent('trận tới khi nào')).toBe(false);
    const out = pickAnswer(state, 'Chọn ra 2 hoặc 3 người trong team đi lấy cơm', 0, () => 0);
    expect(out).toContain('2/4');
    expect(out).toContain('lấy cơm');
    expect(pickAnswer(state, 'chọn 3 người đi lấy cơm', 0, () => 0.5)).toContain('3/4');
  });
});

describe('coin toss for the pitch bibs', () => {
  const { pitchIntent, pitchAnswer, pitchFlips } = require('../../api/_lib/zaloMatchup');
  it('flips 7 times, heads belongs to a random team, majority wears the bibs', () => {
    expect(pitchIntent('hôm nào đội nào mặc áo pitch')).toBe(true);
    expect(pitchIntent('trận tới khi nào')).toBe(false);
    expect(pitchAnswer('11111111')).toContain('Đội 1 mặc áo pitch');   // team 1 owns heads, 7 heads
    expect(pitchAnswer('21111111')).toContain('Đội 2 mặc áo pitch');   // team 2 owns heads, 7 heads
    expect(pitchAnswer('10000000')).toContain('Đội 2 mặc áo pitch');   // team 1 owns heads, 7 tails
    expect(pitchAnswer('11111111')).toContain('Ngửa 7 - Sấp 0');
    const seen = new Set(Array.from({ length: 60 }, () => pitchFlips()[0]));
    expect(seen.size).toBe(2);
  });
});

describe('pitch picture', () => {
  it('renders a JPEG for a flip string', () => {
    const { renderJpg } = require('../../api/_lib/lineupImage');
    const { buildPitchSvg } = require('../../api/_lib/pitchImage');
    const jpg = renderJpg(buildPitchSvg({ f: '21011001' }));
    expect(jpg.slice(0, 2).toString('hex')).toBe('ffd8');
  });
});

describe('which team is Đội N', () => {
  const { teamIntent, teamAnswer } = require('../../api/_lib/zaloMatchup');
  it('lists the members of the numbered team', () => {
    expect(teamIntent('đội 2 là đội nào')).toBe(true);
    expect(teamIntent('đội 1 gồm ai')).toBe(true);
    expect(teamIntent('đội nào mạnh hơn')).toBe(false);
    expect(teamIntent('đội 3 là đội nào')).toBe(true);
    expect(teamAnswer(state, 'đội 3 là đội nào', 0)).toContain('chỉ có 2 đội');
    const out = teamAnswer(state, 'đội 2 là đội nào', 0);
    expect(out).toContain('Đội 2');
    expect(out).toContain('Thầy Quân');
    expect(out).toContain('Tú');
    expect(out).not.toContain('Hùng');
  });
});

describe('match result picture', () => {
  const { resultIntent, resultText, resultPhoto, resultData } = require('../../api/_lib/zaloResult');
  const st = {
    members: state.members,
    matches: [
      { id: 'old', date: '2020-01-01T18:00', location: 'Sân B', score: '1-0', teams: [['a'], ['b']], stats: { a: { g: 1, a: 0 } } },
      { id: 'new', date: '2026-12-09T18:00', location: 'Sân A', score: '12-13', teams: [['a', 'b'], ['c', 'd']], stats: { a: { g: 2, a: 0 }, d: { g: 1, a: 3 } }, mvp: 'c' },
    ],
  };
  it('recognises the command', () => {
    expect(resultIntent('show kết quả trận')).toBe(true);
    expect(resultIntent('xem tỉ số trận vừa rồi')).toBe(true);
    expect(resultIntent('trận tới khi nào')).toBe(false);
  });
  it('reports the latest match that has a score', () => {
    const d = resultData(st);
    expect(d.match.id).toBe('new');
    expect(d.score).toEqual([12, 13]);
    expect(d.mvp.name).toBe('Thầy Quân');
    expect(resultText(st)).toContain('Đội 1 12 - 13 Đội 2 (Đội 2 thắng)');
    expect(resultPhoto(st)).toBe('/api/result?m=new');
    expect(resultPhoto({ members: [], matches: [] })).toBe('');
  });
  it('renders a JPEG', () => {
    const { renderJpg } = require('../../api/_lib/lineupImage');
    const { buildResultSvg } = require('../../api/_lib/resultImage');
    const d = resultData(st);
    const jpg = renderJpg(buildResultSvg({ when: 'x', place: 'y', teams: d.teams, score: d.score, scorers: d.scorers, mvp: d.mvp }));
    expect(jpg.slice(0, 2).toString('hex')).toBe('ffd8');
  });
});

describe('who is out of balance', () => {
  const { dataReply } = require('../../api/_lib/zaloData');
  const st = {
    members: [{ id: 'a', name: 'Hùng', tier: 3 }, { id: 'b', name: 'Nam', tier: 3 }, { id: 'c', name: 'Tú', tier: 3 }],
    matches: [{ id: 'm', date: '2020-01-01T18:00', teams: [['a', 'b'], ['c']], costs: [{ id: 'x', note: 'sân', amount: 300000 }] }],
    funds: [{ id: 'f', name: 'Quỹ T1', fee: 100000, status: 'open', payments: { '2020-01': ['a'] } }],
    venues: [], videos: [],
  };
  it('lists members with zero or negative balance', () => {
    const out = dataReply('lên danh sách ai cạn balance để đóng quỹ đi', st, { now: Date.parse('2026-12-09T15:00:00Z') });
    expect(out).toContain('CẠN BALANCE');
    expect(out).toContain('Nam');
    expect(out).toContain('Tú');
    expect(dataReply('ai chưa đóng quỹ', st, { now: 0 })).not.toContain('CẠN BALANCE');
  });
});
