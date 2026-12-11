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
    // "ai chưa đóng quỹ" is the same list now: the members under 50.000đ
    expect(dataReply('ai chưa đóng quỹ', st, { now: 0 })).toContain('CẠN BALANCE');
    // the group-fund commands are gone
    for (const q of ['quỹ còn bao nhiêu', 'tổng quỹ', 'ai đã đóng quỹ', 'quỹ đã chi gì']) expect(dataReply(q, st, { now: 0 })).toBeNull();
  });
});

describe('lk zalo', () => {
  const { linkIntent, linkMember } = require('../../api/_lib/zaloLink');
  const st = { members: [{ id: 'a', name: 'Hùng', number: 30 }, { id: 'b', name: 'Nam', number: 7, zaloName: 'Nam Béo' }], matches: [], funds: [] };
  it('recognises the command', () => {
    expect(linkIntent('lk zalo Hùng')).toBe(true);
    expect(linkIntent('liên kết zalo số 30')).toBe(true);
    expect(linkIntent('liên kết')).toBe(true);
    expect(linkIntent('trận tới khi nào')).toBe(false);
  });
  it('links the sender to a member by name or shirt number', () => {
    const a = linkMember(st, 'lk zalo Hùng', { senderName: 'Hùng Pro' });
    expect(a.state.members[0].zaloName).toBe('Hùng Pro');
    expect(linkMember(st, 'liên kết zalo số 30', { senderName: 'X Y' }).state.members[0].zaloName).toBe('X Y');
  });
  it('does not take over a member linked to another Zalo name, unless admin', () => {
    expect(linkMember(st, 'lk zalo Nam', { senderName: 'Kẻ Lạ' }).state).toBe(null);
    expect(linkMember(st, 'lk zalo Nam', { senderName: 'Kẻ Lạ', admin: true }).state.members[1].zaloName).toBe('Kẻ Lạ');
  });
  it('explains how when no name is given', () => {
    expect(linkMember(st, 'lk zalo', { senderName: 'Người Lạ' }).reply).toContain('lk zalo <tên');
  });
});

describe('tôi là Kane', () => {
  const { selfIntro, resolveTarget, linkMember } = require('../../api/_lib/zaloLink');
  const st = { members: [{ id: 'k', name: 'Kane', number: 9 }, { id: 'h', name: 'Hùng', number: 30 }], matches: [], funds: [] };
  it('links the sender id and name when the sentence names a member', () => {
    expect(selfIntro('tôi là Kane')).toBe(true);
    expect(resolveTarget(st, 'tôi là Kane').target.id).toBe('k');
    expect(resolveTarget(st, 'tôi là fan MU').target).toBe(null);
    const out = linkMember(st, 'tôi là Kane', { senderName: 'Thanh Phong', senderId: 'u123' });
    expect(out.state.members[0]).toMatchObject({ zaloName: 'Thanh Phong', zaloId: 'u123' });
    // a second account cannot take Kane, the same account cannot take a second member
    const linked = out.state;
    expect(linkMember(linked, 'tôi là Kane', { senderName: 'Kẻ Lạ', senderId: 'u999' }).state).toBe(null);
    expect(linkMember(linked, 'tôi là Hùng', { senderName: 'Thanh Phong', senderId: 'u123' }).state).toBe(null);
  });
});

describe('liên kết tài khoản tôi', () => {
  const { linkIntent, linkMember } = require('../../api/_lib/zaloLink');
  const st = { members: [{ id: 'k', name: 'Kane', number: 9 }, { id: 'h', name: 'Hùng', number: 30 }], matches: [], funds: [] };
  it('works without a name when the Zalo name matches one member', () => {
    expect(linkIntent('liên kết tài khoản tôi')).toBe(true);
    const out = linkMember(st, 'liên kết tài khoản tôi', { senderName: 'Kane', senderId: 'u1' });
    expect(out.state.members[0]).toMatchObject({ zaloName: 'Kane', zaloId: 'u1' });
  });
  it('asks for the name when the Zalo name matches nobody', () => {
    const out = linkMember(st, 'liên kết tài khoản tôi', { senderName: 'Thanh Phong', senderId: 'u2' });
    expect(out.state).toBe(null);
    expect(out.reply).toContain('lk zalo <tên');
  });
});

describe('linked sender sees their own info', () => {
  const { dataReply, memberPhoto } = require('../../api/_lib/zaloData');
  const st = {
    members: [{ id: 'k', name: 'Kane', number: 9, tier: 4, goals: 5, zaloName: 'Thanh Phong', zaloId: 'u1' }, { id: 'h', name: 'Hùng', tier: 3 }],
    matches: [], funds: [], venues: [], videos: [],
  };
  const who = { senderName: 'Thanh Phong', senderId: 'u1', now: 0 };
  it('answers "tôi ghi mấy bàn" and "thông tin" as the linked member', () => {
    expect(dataReply('tôi ghi mấy bàn', st, who)).toContain('Kane');
    expect(dataReply('thông tin của tôi', st, who)).toContain('Kane');
    expect(dataReply('thông tin', st, who)).toContain('Kane');
    expect(memberPhoto('thông tin của tôi', st, 'Thanh Phong', 'u1')).toContain('/api/member-card?m=k');
  });
  it('still follows the id when the display name changed', () => {
    expect(dataReply('tôi ghi mấy bàn', st, { ...who, senderName: 'Tên Mới' })).toContain('Kane');
  });
  it('does not show someone else’s card for a plain "thông tin trận tới"', () => {
    expect(dataReply('thông tin trận tới', st, who) || '').not.toContain('Kane —');
  });
});

describe('every way to say "I"', () => {
  const { dataReply } = require('../../api/_lib/zaloData');
  const { paidIntent } = require('../../api/_lib/zaloFund');
  const { selfIntro } = require('../../api/_lib/zaloLink');
  const st = {
    members: [{ id: 'k', name: 'Kane', number: 9, tier: 4, goals: 5, zaloName: 'Thanh Phong', zaloId: 'u1' }, { id: 'h', name: 'Hùng', tier: 3 }],
    matches: [], funds: [], venues: [], videos: [],
  };
  const who = { senderName: 'Thanh Phong', senderId: 'u1', now: 0 };
  it('answers goals questions for tao / tớ / tui / mình / em / t', () => {
    for (const w of ['tao', 'tớ', 'tui', 'mình', 'em', 'tôi', 't']) {
      expect(dataReply(`${w} ghi mấy bàn đồ á`, st, who)).toContain('5 bàn');
    }
    expect(dataReply('ghi mấy bàn rồi, bản thân tao', st, who)).toContain('Kane');
  });
  it('keeps "người ta" as someone else', () => {
    expect(dataReply('người ta ghi mấy bàn', st, who) || '').not.toContain('Kane');
  });
  it('understands the other pronouns for paying and introducing', () => {
    expect(paidIntent('tao đã đóng quỹ')).toBe(true);
    expect(selfIntro('tao là Kane')).toBe(true);
    expect(selfIntro('tớ là Kane')).toBe(true);
  });
});

describe('tôi là ai', () => {
  const { dataReply, memberPhoto } = require('../../api/_lib/zaloData');
  const st = {
    members: [{ id: 'k', name: 'Kane', number: 9, tier: 4, zaloName: 'Thanh Phong', zaloId: 'u1' }, { id: 'h', name: 'Hùng', tier: 3 }],
    matches: [], funds: [], venues: [], videos: [],
  };
  it('names the linked member', () => {
    for (const q of ['tôi là ai', 'tao là ai', 'biết tôi là ai không', 'nhớ tui không', 'tên tôi là gì']) {
      const out = dataReply(q, st, { senderName: 'Đổi Tên', senderId: 'u1', now: 0 });
      expect(out).toContain('Kane');
      expect(out).toContain('số 9');
    }
  });
  it('asks to link when the sender is unknown', () => {
    expect(memberPhoto('tôi là ai', st, 'Đổi Tên', 'u1')).toBe('/api/member-card?m=k');
    expect(memberPhoto('tôi là ai', st, 'Người Lạ', 'u9')).toBe('');
    expect(dataReply('tôi là ai', st, { senderName: 'Người Lạ', senderId: 'u9', now: 0 })).toContain('liên kết tài khoản tôi');
  });
});

describe('tôi là ai sends the card without a caption', () => {
  it('is recognised for the webhook', () => {
    const { isWhoAmI } = require('../../api/_lib/zaloData');
    expect(isWhoAmI('tôi là ai')).toBe(true);
    expect(isWhoAmI('thông tin của tôi')).toBe(false);
  });
});

describe('my latest match', () => {
  const { dataReply } = require('../../api/_lib/zaloData');
  const st = {
    members: [{ id: 'k', name: 'Kane', number: 9, tier: 4, zaloName: 'Thanh Phong', zaloId: 'u1' }, { id: 'h', name: 'Hùng', tier: 3 }],
    matches: [
      { id: 'a', date: '2026-11-01T18:00', location: 'Sân A', score: '3-1', teams: [['k'], ['h']], stats: { k: { g: 1, a: 0 } } },
      { id: 'b', date: '2026-12-09T18:00', location: 'Sân B', score: '12-13', teams: [['k'], ['h']], stats: { k: { g: 2, a: 1 } }, mvp: 'k' },
    ],
    funds: [], venues: [], videos: [],
  };
  const who = { senderName: 'Thanh Phong', senderId: 'u1', now: Date.parse('2026-12-09T14:00:00Z') };
  it('shows the sender\'s stats in the latest match, even one played a moment ago', () => {
    for (const q of ['trận gần nhất tôi ghi mấy bàn', 'thành tích của tôi ở trận gần nhất', 'tao ghi mấy bàn ở trận vừa rồi']) {
      const out = dataReply(q, st, who);
      expect(out).toContain('Sân B');
      expect(out).toContain('2 bàn · 🅰️ 1 kiến tạo');
      expect(out).toContain('MVP');
      expect(out).toContain('đội bạn thua');
    }
  });
  it('sends the result poster of that match', () => {
    const { lastMatchPhoto } = require('../../api/_lib/zaloData');
    expect(lastMatchPhoto('trận gần nhất tôi ghi mấy bàn', st, 'Thanh Phong', 'u1', who.now)).toBe('/api/result?m=b');
  });
  it('still answers for a named member', () => {
    expect(dataReply('Hùng trận gần nhất', st, who)).toContain('Hùng');
  });
});

describe('reminders write the linked Zalo name', () => {
  const { dataReply } = require('../../api/_lib/zaloData');
  const st = {
    members: [{ id: 'a', name: 'Trần Đình Biển', tier: 3, zaloName: 'Biển Pro' }, { id: 'b', name: 'Khầy Quân', tier: 3 }],
    matches: [{ id: 'm', date: '2020-01-01T18:00', teams: [['a'], ['b']], costs: [{ id: 'x', note: 'sân', amount: 200000 }] }],
    funds: [{ id: 'f', name: 'Quỹ chung', fee: 100000, status: 'open', payments: {} }],
    venues: [], videos: [],
  };
  const now = Date.parse('2026-12-09T15:00:00Z');
  it('adds (@zalo name) for linked members only', () => {
    const out = dataReply('còn ai chưa đóng', st, { now });
    expect(out).toContain('Trần Đình Biển (@Biển Pro)');
    expect(out).toContain('Khầy Quân');
    expect(out).not.toContain('Khầy Quân (@');
    expect(dataReply('ai cạn balance', st, { now })).toContain('Trần Đình Biển (@Biển Pro)');
  });
});

describe('title votes', () => {
  const { applyTitleVote } = require('../../api/_lib/soccerStore');
  const base = { id: 'k', name: 'Kane', number: 9, tier: 4, goals: 0, assists: 0, avatar: '', titles: [] };
  const A = 'voter-aaaa-1111';
  const B = 'voter-bbbb-2222';
  it('counts votes, one per voter per member, case-insensitive', () => {
    let m = applyTitleVote(base, { title: 'Vua tốc độ', voter: A, on: true });
    m = applyTitleVote(m, { title: 'vua tốc độ', voter: B, on: true });
    expect(m.titles).toEqual([{ text: 'Vua tốc độ', votes: [A, B] }]);
    m = applyTitleVote(m, { title: 'Người lego', voter: A, on: true }); // A moves their vote
    expect(m.titles.find((t) => t.text === 'Vua tốc độ').votes).toEqual([B]);
    expect(m.titles.find((t) => t.text === 'Người lego').votes).toEqual([A]);
  });
  it('removes a vote and drops a title nobody backs', () => {
    let m = applyTitleVote(base, { title: 'Xe tank', voter: A, on: true });
    m = applyTitleVote(m, { title: 'Xe tank', voter: A, on: false });
    expect(m.titles).toEqual([]);
  });
  it('rejects bad voters and titles', () => {
    expect(() => applyTitleVote(base, { title: 'ok title', voter: 'Bad Voter!', on: true })).toThrow();
    expect(() => applyTitleVote(base, { title: 'a', voter: A, on: true })).toThrow();
  });
});

describe('titles in the Zalo bot', () => {
  const { dataReply } = require('../../api/_lib/zaloData');
  const V = (n) => `voter-${n}-000000`;
  const st = {
    members: [
      { id: 'k', name: 'Kane', number: 9, tier: 4, zaloName: 'Thanh Phong', zaloId: 'u1', titles: [{ text: 'vua tốc độ', votes: Array.from({ length: 10 }, (_, i) => `voter-x${i}-000000`) }, { text: 'cá nhân', votes: [V(3)] }] },
      { id: 'h', name: 'Hùng', tier: 3, titles: [{ text: 'vua tốc độ', votes: [V(4)] }] },
      { id: 'q', name: 'Quân', tier: 3 },
    ],
    matches: [], funds: [], venues: [], videos: [],
  };
  const who = { senderName: 'Thanh Phong', senderId: 'u1', now: 0 };
  it('lists a member\'s titles, mine included', () => {
    expect(dataReply('danh hiệu của Kane', st, who)).toMatch(/Vua Tốc Độ — 10 phiếu[\s\S]*Cá Nhân — 1 phiếu/);
    expect(dataReply('danh hiệu của tôi là gì', st, who)).toContain('Vua Tốc Độ');
    expect(dataReply('danh hiệu của Quân', st, who)).toContain('chưa có ai bầu');
  });
  it('says who holds a title and lists everyone', () => {
    const out = dataReply('ai là vua tốc độ', st, who);
    expect(out.indexOf('Kane')).toBeLessThan(out.indexOf('Hùng'));
    const all = dataReply('danh hiệu', st, who);
    expect(all).toContain('Kane');
    expect(all).toContain('Hùng: Vua Tốc Độ (dự kiến) — 1/10 người bầu'); // only 1 voter: expected, not official
    expect(all).toContain('Quân: Chưa có ai bầu');
    expect(all.indexOf('Kane')).toBeLessThan(all.indexOf('Hùng'));
  });
  it('adds the title to the member info', () => {
    expect(dataReply('thông tin Kane', st, who)).toContain('Danh hiệu: Vua Tốc Độ');
  });
});

describe('titles picture', () => {
  const { titlesPhoto } = require('../../api/_lib/zaloData');
  const { buildTitlesSvg } = require('../../api/_lib/titlesImage');
  const V = (n) => `voter-${n}-000000`;
  const st = {
    members: [{ id: 'k', name: 'Kane', tier: 4, titles: [{ text: 'vua tốc độ', votes: [V(1)] }] }, { id: 'q', name: 'Quân', tier: 3 }],
    matches: [], funds: [], venues: [], videos: [],
  };
  it('picks the right picture for each kind of question', () => {
    expect(titlesPhoto('danh hiệu của Kane', st, '', '')).toBe('/api/member-card?m=k');
    expect(titlesPhoto('danh hiệu', st, '', '')).toBe('/api/result?titles=all');
    expect(titlesPhoto('danh hiệu', { ...st, members: st.members.map((m) => ({ ...m, titles: [] })) }, '', '')).toBe(''); // nobody voted at all
    const full = { ...st, members: [{ ...st.members[0], titles: [{ text: 'vua tốc độ', votes: Array.from({ length: 10 }, (_, i) => `voter-y${i}-000000`) }] }, st.members[1]] };
    expect(titlesPhoto('danh hiệu', full, '', '')).toBe('/api/result?titles=all');
    expect(titlesPhoto('ai là vua tốc độ', st, '', '')).toBe('/api/result?titles=t&q=vua%20t%E1%BB%91c%20%C4%91%E1%BB%99');
    expect(titlesPhoto('danh hiệu của Quân', st, '', '')).toBe('');
    expect(titlesPhoto('thông tin Kane', st, '', '')).toBe('');
  });
  it('draws the rows', () => {
    const svg = buildTitlesSvg({ heading: 'Kane', sub: 'x', rows: [{ label: 'Vua Tốc Độ', note: '', n: 3 }] });
    expect(svg).toContain('VUA TỐC ĐỘ');
    expect(svg).toContain('PHIẾU');
  });
});

describe('a title needs 10 different people voting for the member', () => {
  const { dataReply } = require('../../api/_lib/zaloData');
  const voters = (a, b) => Array.from({ length: b - a }, (_, i) => `voter-z${a + i}-000000`);
  const mk = (titles) => ({ members: [{ id: 'k', name: 'Kane', tier: 4, titles }], matches: [], funds: [], venues: [], videos: [] });
  it('spread votes still count: 6 + 4 people = 10, the leader wins', () => {
    const st = mk([{ text: 'vua tốc độ', votes: voters(0, 6) }, { text: 'cá nhân', votes: voters(6, 10) }]);
    expect(dataReply('thông tin Kane', st, { now: 0 })).toContain('Danh hiệu: Vua Tốc Độ');
  });
  it('9 people is not enough, even if one title has all the votes', () => {
    const st = mk([{ text: 'vua tốc độ', votes: voters(0, 9) }]);
    expect(dataReply('thông tin Kane', st, { now: 0 })).not.toContain('Danh hiệu:');
  });
});

describe('"8 là ai" (who wears a shirt number)', () => {
  const { dataReply, shirtPhoto } = require('../../api/_lib/zaloData');
  const st = {
    members: [{ id: 'h', name: 'Hùng', number: 8, tier: 4 }, { id: 'k', name: 'Kane', number: 9, tier: 3 }, { id: 'a', name: 'An', number: 9, tier: 2 }],
    matches: [], funds: [], venues: [], videos: [],
  };
  it('names the member and sends their card', () => {
    for (const q of ['8 là ai', 'số 8 là ai', 'áo số 8 là ai', 'ai mặc áo số 8', 'ai đeo số 8 vậy', '8 là ai vậy?']) {
      expect(dataReply(q, st, { now: 0 })).toContain('Hùng');
    }
    expect(shirtPhoto('8 là ai', st)).toBe('/api/member-card?m=h');
  });
  it('handles shared and unused numbers, and leaves other questions alone', () => {
    expect(dataReply('9 là ai', st, { now: 0 })).toContain('Kane, An');
    expect(shirtPhoto('9 là ai', st)).toBe('');
    expect(dataReply('77 là ai', st, { now: 0 })).toContain('Chưa có ai mặc áo số 77');
    expect(shirtPhoto('Hùng ghi mấy bàn', st)).toBe('');
  });
});
