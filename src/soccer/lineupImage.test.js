const { buildLineupSvg, pickMatch, lineupOf, whenText, randomTeams } = require('../../api/_lib/lineupImage');
const webhook = require('../../api/zalo-webhook');
const { resetMemoryRateLimit } = require('../../api/_lib/rateLimit');

const members = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'].map((id, i) => ({ id, name: id === 'a' ? 'Anh Bảy Chọ & Co' : `Người ${id}`, number: i + 1, tier: 3, ...(id === 'l' ? { zaloId: 'u1' } : {}) }));
const withKeepers = (st) => ({ ...st, members: st.members.map((m) => ({ ...m, keeper: m.id === 'a' || m.id === 'b' })) });
const state = {
  members,
  matches: [
    { id: 'old', date: '2020-01-01T18:00', location: 'Cũ', teams: [['a'], ['b']] },
    { id: 'next', date: '2999-12-09T18:00', location: 'Sports Club', teams: [['a', 'b', 'c', 'd', 'e', 'k'], ['f', 'g', 'h', 'i', 'j', 'l']] },
    { id: 'none', date: '2999-01-01T18:00', location: 'Chưa chia', teams: [] },
  ],
};

describe('lineup picture', () => {
  it('formats the date like the site', () => {
    expect(whenText('2026-12-09T18:00')).toBe('18:00, Thứ Tư, 09/12/2026');
  });

  it('picks the next match that has teams, else the latest one', () => {
    expect(pickMatch(state, Date.now()).id).toBe('next');
    expect(pickMatch({ ...state, matches: [state.matches[0]] }, Date.now()).id).toBe('old');
    expect(pickMatch(state, Date.now(), 'none')).toBeNull();
  });

  it('draws both teams, escapes names and lists subs after the five starters', () => {
    const svg = buildLineupSvg(lineupOf(state, state.matches[1]));
    expect(svg).toContain('GAME');
    expect(svg).toContain('DAY');
    expect(svg).toContain('ĐỘI 1');
    expect(svg).toContain('ĐỘI 2');
    expect(svg).toContain('ANH BẢY CHỌ &amp; CO');
    expect(svg).toContain('NGƯỜI K');
  });
});

describe('poster style saved on the site', () => {
  const { validateState } = require('../../api/_lib/soccerStore');
  it('draws the saved team logos on the sheet', () => {
    const withLogos = lineupOf({ ...state, poster: { bg: '', logo1: 'barcelona', logo2: '' } }, state.matches[1]);
    expect(withLogos.teams[0].logo).toMatch(/^data:image\/png;base64,/);
    expect(withLogos.teams[1].logo).toBe('');
    expect(buildLineupSvg(withLogos)).toContain('<image href="data:image/png');
  });
  it('keeps the poster look when the state is saved, and rejects junk', () => {
    const base = { members: [], funds: [], matches: [], venues: [], videos: [] };
    expect(validateState({ ...base, poster: { bg: 'shards-navy', logo1: 'psg', logo2: '' } }).poster).toEqual({ bg: 'shards-navy', logo1: 'psg', logo2: '' });
    expect(() => validateState({ ...base, poster: { bg: '../x', logo1: '', logo2: '' } })).toThrow();
  });
});

describe('"show đội hình" on the bot', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong' }; });
  afterEach(() => { process.env = env; });
  const evt = (text) => ({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: 'u1', display_name: 'Hoàng Phương', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text } });

  it('recognises asking to see the lineup', () => {
    expect(webhook.lineupIntent('show đội hình đi')).toBe(true);
    expect(webhook.lineupIntent('xem Đội Hình')).toBe(true);
    expect(webhook.lineupIntent('chia đội giúp')).toBe(false);
    expect(webhook.lineupIntent('teammatch')).toBe(true);
    expect(webhook.lineupIntent('/team match')).toBe(true);
  });

  it('answers with the picture of the next match', async () => {
    const out = await webhook.handleEvent(evt('@Bot David Truong show đội hình đi'), { loadState: async () => state });
    expect(out.photo).toBe('/api/lineup?m=next');
    expect(out.text).toContain('Sports Club');
  });

  it('says so when no match has teams yet', async () => {
    const out = await webhook.handleEvent(evt('@Bot David Truong show đội hình đi'), { loadState: async () => ({ members, matches: [] }) });
    expect(out.photo).toBeUndefined();
    expect(out.text).toContain('Chưa có trận');
  });

  it('random lineup: reshuffles the upcoming match, keeps everyone, saves nothing', async () => {
    expect(webhook.randomLineupIntent('/rollteam')).toBe(true);
    expect(webhook.randomLineupIntent('show đội hình đi')).toBe(false);
    const before = JSON.stringify(state);
    const out = await webhook.handleEvent(evt('@Bot David Truong /rollteam'), { loadState: async () => withKeepers(state), now: '2999-12-01T00:00:00Z' });
    expect(out.photo).toMatch(/^\/api\/lineup\?m=next&x=/);
    const [t1, t2] = new URLSearchParams(out.photo.split('?')[1]).get('x').split('|').map((t) => t.split(','));
    expect([...t1, ...t2].sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l']);
    expect(Math.abs(t1.length - t2.length)).toBeLessThanOrEqual(1);
    expect(JSON.stringify(state)).toBe(before);
  });

  it('random lineup: says so when there is no upcoming match, or nobody in it', async () => {
    const none = await webhook.handleEvent(evt('@Bot David Truong /rollteam'), { loadState: async () => ({ members, matches: [state.matches[0]] }) });
    expect(none.photo).toBeUndefined();
    expect(none.text).toContain('chưa có trận sắp tới');
    const empty = await webhook.handleEvent(evt('@Bot David Truong /rollteam'), { loadState: async () => ({ members, matches: [state.matches[2]] }), now: '2999-01-01T00:00:00Z' });
    expect(empty.photo).toBeUndefined();
    expect(empty.text).toContain('chưa có ai');
  });
});

describe('member profile on the bot ("thông tin <tên>")', () => {
  const { dataReply } = require('../../api/_lib/zaloData');
  const people = [
    { id: 'h', name: 'Hùng', number: 7, tier: 4, goals: 2, assists: 1, avatar: '' },
    { id: 'm', name: 'Minh', number: 9, tier: 3, goals: 0, avatar: '' },
  ];
  const st = {
    members: people,
    funds: [],
    matches: [
      { id: 'a', date: '2020-01-01T18:00', location: 'X', teams: [['h', 'm'], []], stats: { h: { g: 3, a: 2 } }, mvp: 'h' },
      { id: 'b', date: '2020-02-01T18:00', location: 'X', teams: [['h'], ['m']], stats: { h: { g: 1, a: 0 } } },
    ],
  };
  const now = Date.parse('2026-12-07T10:00:00Z');

  it('shows base + per-match goals, assists, MVPs and matches played', () => {
    const out = dataReply('thông tin Hùng', st, { now });
    expect(out).toContain('Hùng — áo số 7');
    expect(out).toContain('6 bàn thắng');      // 2 base + 3 + 1
    expect(out).toContain('3 kiến tạo');       // 1 base + 2
    expect(out).toContain('1 lần MVP');
    expect(out).toContain('2 buổi đá');
  });
  it('understands "info <tên>" too', () => {
    expect(dataReply('info Minh', st, { now })).toContain('Minh — áo số 9');
  });
});

describe('member card with the profile answer', () => {
  const { memberPhoto } = require('../../api/_lib/zaloData');
  const { buildMemberSvg } = require('../../api/_lib/memberCard');
  const st = { members: [{ id: 'h', name: 'Hùng', tier: 4, goals: 0, avatar: '' }, { id: 'm', name: 'Minh', tier: 3, goals: 0, avatar: '' }], matches: [], funds: [] };
  it('sends the card for a profile question about one member only', () => {
    expect(memberPhoto('thông tin Hùng', st)).toBe('/api/member-card?m=h');
    expect(memberPhoto('Hùng ghi bao nhiêu bàn', st)).toBe('');
  });
  it('draws name, tier, title and the three numbers like the web card', () => {
    const svg = buildMemberSvg({ member: { id: 'h', name: 'Hùng & Co', number: 7, tier: 4 }, goals: 12, assists: 3, mvps: 1, played: 9 });
    ['HÙNG &amp; CO', '>A<', 'BÀN', 'KIẾN TẠO', 'TRẬN', '>12<'].forEach((t) => expect(svg).toContain(t));
    expect(svg).not.toContain('Thể lực');
  });
  it('lists the voted criteria under the card once one has 3 votes', () => {
    const rankVotes = Object.fromEntries(['a', 'b', 'c'].map((v) => [v, { shoot: 5 }]));
    const svg = buildMemberSvg({ member: { id: 'h', name: 'Hùng', tier: 3, rankVotes } });
    ['Thể lực', 'Sút', '>S<', '>–<', 'height="1730"'].forEach((t) => expect(svg).toContain(t));
  });
});

describe('random GIF on the bot', () => {
  const { gifIntent, gifTopic, gifTag, randomGif, POOL } = require('../../api/_lib/zaloGif');
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong' }; });
  afterEach(() => { process.env = env; });
  const evt = (text) => ({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: 'u1', display_name: 'Hoàng Phương', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text } });
  const giphy = (tags) => async (url) => { tags.push(new URL(url).searchParams.get('tag')); return { ok: true, json: async () => ({ data: { url: 'https://giphy.com/gifs/x', images: { downsized: { url: 'https://media2.giphy.com/media/abc/giphy.gif' } } } }) }; };

  it('recognises the command and its topic', () => {
    expect(gifIntent('gif đi')).toBe(true);
    expect(gifIntent('random gif mèo')).toBe(true);
    expect(gifIntent('chia đội')).toBe(false);
    expect(gifTopic('gif mèo ngầu nha')).toBe('mèo ngầu');
    expect(gifTopic('gif')).toBe('');
  });
  it('a plain "gif" draws from the cat/dog/funny pool; Vietnamese topics map to English tags', () => {
    expect(gifTag('', () => 0)).toBe(POOL[0]);
    expect(POOL).toEqual(expect.arrayContaining(['cat', 'dog', 'funny', 'meme']));
    expect(gifTag('mèo')).toBe('cat');
    expect(gifTag('chó')).toBe('dog');
    expect(gifTag('bựa')).toBe('meme');
    expect(gifTag('pikachu')).toBe('pikachu');
  });
  it('picks a random GIF (rating g, with the topic as tag)', async () => {
    const tags = [];
    const gif = await randomGif('mèo', { fetchImpl: giphy(tags), key: 'k' });
    expect(gif.url).toBe('https://media2.giphy.com/media/abc/giphy.gif');
    expect(tags).toEqual(['mèo']);
    expect(await randomGif('', { key: '' })).toEqual({ missingKey: true });
  });
  it('replies with the GIF as a photo, with a link as the text fallback', async () => {
    const tags = [];
    const out = await webhook.handleEvent(evt('@Bot David Truong gif mèo'), { fetchImpl: giphy(tags), giphyKey: 'k' });
    expect(tags).toEqual(['cat']);
    expect(out.photo).toBe('https://media2.giphy.com/media/abc/giphy.gif');
    expect(out.fallback).toContain('https://giphy.com/gifs/x');
  });
  it('stops after too many GIFs in a short time', async () => {
    const out = await webhook.handleEvent(evt('@Bot David Truong gif'), { fetchImpl: giphy([]), giphyKey: 'k', gifLimit: async () => ({ allowed: false }) });
    expect(out.photo).toBeUndefined();
    expect(out.text).toContain('Từ từ');
  });
});

describe('"ranking top goals" on the bot', () => {
  const { dataReply } = require('../../api/_lib/zaloData');
  const people = [
    { id: 'a', name: 'An', tier: 3, goals: 2, assists: 0, avatar: '' },
    { id: 'b', name: 'Bình', tier: 3, goals: 0, assists: 5, avatar: '' },
    { id: 'c', name: 'Cường', tier: 3, goals: 0, avatar: '' },
  ];
  const st = { members: people, funds: [], matches: [{ id: 'm', date: '2020-01-01T18:00', location: 'X', teams: [['a', 'b', 'c'], []], stats: { c: { g: 4, a: 1 }, a: { g: 1, a: 0 } } }] };
  it('ranks goals (base + matches) best first', () => {
    const out = dataReply('ranking top goals', st, { now: 0 });
    expect(out).toContain('TOP GHI BÀN');
    expect(out.indexOf('Cường — 4 bàn')).toBeGreaterThan(-1);
    expect(out.indexOf('🥇 Cường — 4 bàn')).toBeLessThan(out.indexOf('🥈 An — 3 bàn'));
    expect(out).not.toContain('Bình');
  });
  it('also ranks assists', () => {
    const out = dataReply('top assists', st, { now: 0 });
    expect(out).toContain('TOP KIẾN TẠO');
    expect(out).toContain('🥇 Bình — 5 kiến tạo');
  });
});

describe('leaderboard picture', () => {
  const { rankingPhoto } = require('../../api/_lib/zaloData');
  const { buildRankingSvg, rowsOf } = require('../../api/_lib/rankingImage');
  const st = { members: [{ id: 'a', name: 'An', number: 7, tier: 3, goals: 1, assists: 4 }, { id: 'b', name: 'Bình & Co', number: null, tier: 3, goals: 5 }], matches: [{ id: 'm', teams: [['a'], ['b']], stats: { a: { g: 2, a: 0 } } }], funds: [] };
  it('ranks career totals and draws them', () => {
    expect(rowsOf(st, 'goals').map((r) => [r.name, r.value])).toEqual([['Bình & Co', 5], ['An', 3]]);
    expect(rowsOf(st, 'assists').map((r) => r.name)).toEqual(['An']);
    const svg = buildRankingSvg({ kind: 'goals', rows: rowsOf(st, 'goals') });
    ['TOP GOALS', 'BÌNH &amp; CO', 'AN', 'BÀN'].forEach((t) => expect(svg).toContain(t));
  });
  it('the bot sends the picture for ranking questions only when someone has a count', () => {
    expect(rankingPhoto('ranking top goals', st)).toBe('/api/ranking?t=goals');
    expect(rankingPhoto('top assists', st)).toBe('/api/ranking?t=assists');
    expect(rankingPhoto('chia đội', st)).toBe('');
    expect(rankingPhoto('ranking top goals', { members: [{ id: 'z', name: 'Z', tier: 1, goals: 0 }], matches: [] })).toBe('');
  });

});

describe('random teams keep last match S players apart', () => {
  const ms = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id, i) => ({ id, name: id, number: i, tier: i < 4 ? 5 : 2 }));
  const st = {
    members: ms,
    matches: [
      { id: 'last', date: '2999-01-01T18:00', teams: [['a', 'b', 'e', 'f'], ['c', 'd', 'g', 'h']] },
      { id: 'next', date: '2999-01-08T18:00', teams: [['a', 'b', 'e', 'f'], ['c', 'd', 'g', 'h']] },
    ],
  };
  it('never puts a+b or c+d together again', () => {
    for (let i = 0; i < 30; i++) {
      const teams = randomTeams(st, st.matches[1]);
      teams.forEach((t) => { expect(t.includes('a') && t.includes('b')).toBe(false); expect(t.includes('c') && t.includes('d')).toBe(false); });
    }
  });
});

describe('random teams give each team one keeper', () => {
  const ms = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map((id, i) => ({ id, name: id, number: i, tier: 3, keeper: id === 'a' || id === 'b' }));
  const st = { members: ms, matches: [{ id: 'next', date: '2999-01-08T18:00', teams: [ms.slice(0, 5).map((m) => m.id), ms.slice(5).map((m) => m.id)] }] };
  it('puts a and b in different teams, each in goal (5th slot)', () => {
    for (let i = 0; i < 30; i++) {
      const teams = randomTeams(st, st.matches[0]);
      const ka = teams.findIndex((t) => t.includes('a'));
      const kb = teams.findIndex((t) => t.includes('b'));
      expect(ka).not.toBe(kb);
      expect(teams[ka][4]).toBe('a');
      expect(teams[kb][4]).toBe('b');
    }
  });
});

describe('questions about the lineup ignore finished matches', () => {
  const { placeAnswer, teamAnswer, matchupAnswer } = require('../../api/_lib/zaloMatchup');
  const past = { members, matches: [state.matches[0]] };
  it('placeAnswer / teamAnswer / matchupAnswer: only past matches -> no upcoming match', () => {
    expect(placeAnswer(past, 'Người b vào đội nào hợp lí hơn')).toContain('sắp tới');
    expect(teamAnswer(past, 'đội 1 gồm ai')).toContain('sắp tới');
    expect(matchupAnswer(past, 'soi kèo')).toContain('sắp tới');
  });
  it('still answers for an upcoming match', () => {
    expect(placeAnswer(state, 'Người b vào đội nào hợp lí hơn', Date.now())).toContain('Người b');
  });
});

describe('random lineup uses the attendance list', () => {
  it('a match with attendees but no teams still gets a random lineup of exactly those people', async () => {
    const env = process.env;
    const att = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const st = withKeepers({ members, matches: [{ id: 'att', date: '2999-12-18T18:00', location: 'Sports Club', teams: [], attendees: att }] });
    const evt = { event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: 'u1', display_name: 'Hoàng Phương', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text: '@Bot David Truong /rollteam thử' } };
    const out = await webhook.handleEvent(evt, { loadState: async () => st, now: '2999-12-01T00:00:00Z' });
    process.env = env;
    expect(out.photo).toMatch(/^\/api\/lineup\?m=att&x=/);
    const ids = new URLSearchParams(out.photo.split('?')[1]).get('x').split('|').flatMap((t) => t.split(','));
    expect(ids.sort()).toEqual(att);
  });
});

describe('random lineup picture + keeper command', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong', ZALO_GROUP_CHAT_ID: 'g1', ZALO_ADMIN_NAME: 'Chu Tich' }; });
  afterEach(() => { process.env = env; });
  const evt = (text, name = 'Chu Tich') => ({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: 'u1', display_name: name, is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text } });

  it('every random draws two crests and a background', async () => {
    const out = await webhook.handleEvent(evt('@Bot David Truong /rollteam'), { loadState: async () => withKeepers(state), now: '2999-12-01T00:00:00Z' });
    const q = new URLSearchParams(out.photo.split('?')[1]);
    expect(q.get('l1')).toBeTruthy();
    expect(q.get('l2')).toBeTruthy();
    expect(q.get('l1')).not.toBe(q.get('l2'));
    expect(q.get('bg')).toBeTruthy();
  });

  it('"thủ môn là số 3 và 5": admin sets the keepers (replacing the old ones)', async () => {
    let saved = null;
    const st = { members: members.map((m) => ({ ...m, keeper: m.number === 1 })), matches: [] };
    const out = await webhook.handleEvent(evt('@Bot David Truong thủ môn là số 3 và 5'), { loadState: async () => st, saveState: async (s) => { saved = s; } });
    expect(out.text).toContain('Thủ môn');
    expect(saved.members.filter((m) => m.keeper).map((m) => m.number).sort()).toEqual([3, 5]);
  });

  it('only the admin may set the keepers; asking "ai" is not a command', async () => {
    let saved = null;
    const out = await webhook.handleEvent(evt('@Bot David Truong thủ môn là số 3', 'Người Lạ'), { loadState: async () => state, saveState: async (s) => { saved = s; } });
    expect(out.text).toContain('Chỉ admin');
    expect(saved).toBeNull();
    expect(webhook.keeperIntent('thủ môn số 3 là ai')).toBe(false);
  });
});

describe('random lineup needs the goalkeepers first', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong' }; });
  afterEach(() => { process.env = env; });
  const evt = (text) => ({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: 'u1', display_name: 'Hoàng Phương', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text } });
  it('refuses until two keepers are among the players, and says how to set them', async () => {
    const one = { ...state, members: state.members.map((m) => ({ ...m, keeper: m.id === 'a' })) };
    const out = await webhook.handleEvent(evt('@Bot David Truong /rollteam'), { loadState: async () => one, now: '2999-12-01T00:00:00Z' });
    expect(out.photo).toBeUndefined();
    expect(out.text).toContain('Chưa đủ thủ môn');
    expect(out.text).toContain('đang có 1');
  });
});

describe('random lineup with the goalkeepers in the same message', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong' }; });
  afterEach(() => { process.env = env; });
  const evt = (text) => ({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: 'u1', display_name: 'Hoàng Phương', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text } });
  it('"/rollteam, số 3 và số 5 sẽ là GK": random with those two in goal, nothing saved', async () => {
    let saved = false;
    const out = await webhook.handleEvent(evt('@Bot David Truong /rollteam, số 3 và số 5 sẽ là GK'), { loadState: async () => state, saveState: async () => { saved = true; }, now: '2999-12-01T00:00:00Z' });
    expect(saved).toBe(false);
    expect(out.photo).toMatch(/^\/api\/lineup\?m=next&x=/);
    expect(out.text).toContain('Thủ môn: Người c (số 3), Người e (số 5)');
    const teams = new URLSearchParams(out.photo.split('?')[1]).get('x').split('|').map((t) => t.split(','));
    expect(teams.findIndex((t) => t.includes('c'))).not.toBe(teams.findIndex((t) => t.includes('e')));
    teams.forEach((t) => { if (t.includes('c')) expect(t[4]).toBe('c'); if (t.includes('e')) expect(t[4]).toBe('e'); });
  });
  it('says which named number nobody wears', async () => {
    const out = await webhook.handleEvent(evt('@Bot David Truong /rollteam, thủ môn là số 5 và số 99'), { loadState: async () => state, now: '2999-12-01T00:00:00Z' });
    expect(out.photo).toBeUndefined();
    expect(out.text).toContain('đang có 1');
    expect(out.text).toContain('không ai mặc số 99');
    // a real member who is not attending is named
    const pool = new Set((state.matches[1].attendees && state.matches[1].attendees.length ? state.matches[1].attendees : state.matches[1].teams.flat()));
    const away = state.members.find((m) => !pool.has(m.id) && m.number != null);
    if (away) {
      const o2 = await webhook.handleEvent(evt(`@Bot David Truong /rollteam GK(${away.number},99)`), { loadState: async () => state, now: '2999-12-01T00:00:00Z' });
      expect(o2.text).toContain(`${away.name} (số ${away.number}) không tham gia trận này`);
    }
  });
});


describe('"/g 4>6" is the only way to report a goal', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong', ZALO_GROUP_CHAT_ID: 'g1' }; });
  afterEach(() => { process.env = env; });
  const evt = (text, name = 'Hoàng Phương', id = 'u1') => ({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id, display_name: name, is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text } });
  const live = { members, matches: [{ id: 'now', date: '2999-12-09T18:00', location: 'Sân', teams: [['a', 'b', 'c', 'h', 'j'], ['d', 'e', 'f']], stats: { h: { g: 7, a: 7 } } }] };
  const during = '2999-12-09T19:00:00+07:00';
  const run = async (text, st = live, name, at = during) => {
    let saved = null;
    const out = await webhook.handleEvent(evt(`@Bot David Truong ${text}`, name), { loadState: async () => st, saveState: async (s) => { saved = s; }, now: at });
    return { out, saved };
  };

  it('recognises only the /g syntax', () => {
    expect(webhook.goalIntent('/g 4>6')).toBe(true);
    expect(webhook.goalIntent('/g 6')).toBe(true);
    expect(webhook.goalIntent('/g 6 og')).toBe(true);
    expect(webhook.goalIntent('/g toi>Duy')).toBe(true);
    expect(webhook.goalIntent('/g')).toBe(false);
    expect(webhook.goalIntent('/goals 4>6')).toBe(false);
    expect(webhook.goalIntent('/g 1>2>3')).toBe(false);
    ['số 8 ghi bàn do số 10 kiến tạo', 'số 10 đã ghi bàn', 'tôi kiến tạo cho Duy ghi bàn', 'Toàn phản lưới nhà', 'tôi ghi bàn rồi', 'ai ghi bàn nhiều nhất']
      .forEach((old) => expect(webhook.goalIntent(old)).toBe(false));
  });
  it('the old sentences no longer record anything', async () => {
    for (const old of ['số 8 ghi bàn do số 10 kiến tạo', 'Người h vừa ghi bàn', 'Người h phản lưới nhà', 'tôi ghi bàn rồi']) {
      const { saved } = await run(old);
      expect(saved).toBeNull();
    }
  });
  it('an assist across teams counts (players swap sides mid-game); the goal stays with the scorer\'s own team', async () => {
    const split = { ...live, matches: [{ ...live.matches[0], teams: [['j'], ['h']] }] };
    const r = await run('/g 10>8', split);
    expect(r.out.text).toContain('Bàn thắng');
    expect(r.saved.matches[0].score).toBe('0-1');
    expect(r.saved.matches[0].stats).toEqual({ h: { g: 1, a: 0 }, j: { g: 0, a: 1 } });
  });
  it('"/g >10 --past 60" moves a loose assist onto the goal already logged at that minute', async () => {
    const first = await run('/g 8');
    const loose = await run('/g >10', first.saved);
    const r = await run('/g >10 --past 60', loose.saved);
    expect(r.out.text).toContain('cho bàn của');
    expect(r.saved.matches[0].goalLog).toHaveLength(1);
    expect(r.saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'h', assist: 'j' });
    expect(r.saved.matches[0].stats).toEqual({ h: { g: 1, a: 0 }, j: { g: 0, a: 1 } });
  });
  it('"/g 10>8": a goal for 8, an assist for 10, the score, the log and the picture', async () => {
    const { out, saved } = await run('/g 10>8');
    expect(out.text).toContain('Bàn thắng');
    expect(saved.matches[0].stats).toEqual({ h: { g: 1, a: 0 }, j: { g: 0, a: 1 } }); // counted from the log, not on top of old numbers
    expect(out.text).toContain('đã ghi 1 bàn');
    expect(out.text).toContain('🔢 Đội 1 1 - 0 Đội 2');
    expect(saved.matches[0].score).toBe('1-0');
    const q = new URLSearchParams(out.photo.split('?')[1]);
    expect([q.get('m'), q.get('g'), q.get('a')]).toEqual(['now', 'h', 'j']);
    expect(saved.matches[0].goalLog[0]).toMatchObject({ at: '2999-12-09T12:00:00.000Z', scorer: 'h', assist: 'j', by: 'Hoàng Phương' });
    expect(out.text).toContain('19:00 (phút 60)');
  });
  it('"--past" lets a linked member report on a match that is already over, at a given minute', async () => {
    const later = '2999-12-20T10:00:00+07:00'; // two days after the match
    expect((await run('/g 10>8', live, 'Hoàng Phương', later)).out.text).toContain('Chưa có trận nào đang đá');
    const r = await run('/g 10>8 --past 24', live, 'Hoàng Phương', later);
    expect(r.out.text).toContain('Bàn thắng');
    expect(r.out.text).toContain('phút 24');
    expect(r.saved.matches[0].goalLog[0]).toMatchObject({ at: '2999-12-09T11:24:00.000Z', scorer: 'h', assist: 'j' });
    expect(r.saved.matches[0].stats.h).toEqual({ g: 1, a: 0 });
    const a2 = await run('/g >10 --past 30', live, 'Hoàng Phương', later);
    expect(a2.saved.matches[0].goalLog[0]).toMatchObject({ at: '2999-12-09T11:30:00.000Z', assist: 'j' });
    expect(webhook.goalIntent('/g 6 --past')).toBe(true);
    // no minute: one minute after the last logged goal, and the log stays in time order
    const withLog = { ...live, matches: [{ ...live.matches[0], goalLog: [{ at: '2999-12-09T11:40:00.000Z', scorer: 'a', by: 'x' }] }] };
    const noMin = await run('/g 10>8 --m 9/12', withLog, 'Hoàng Phương', later);
    expect(noMin.saved.matches[0].goalLog.map((e) => e.at)).toEqual(['2999-12-09T11:40:00.000Z', '2999-12-09T11:41:00.000Z']);
    const early = await run('/g 8 --m 9/12 10', withLog, 'Hoàng Phương', later);
    expect(early.saved.matches[0].goalLog.map((e) => e.at)).toEqual(['2999-12-09T11:10:00.000Z', '2999-12-09T11:40:00.000Z']);
    // "--m 18/12": the match of that day, optionally at a minute
    const byDay = await run('/g 10>8 --m 9/12 24', live, 'Hoàng Phương', later);
    expect(byDay.saved.matches[0].goalLog[0]).toMatchObject({ at: '2999-12-09T11:24:00.000Z', scorer: 'h', assist: 'j' });
    expect((await run('/g 8 --m 1/1 5', live, 'Hoàng Phương', later)).out.text).toContain('ngày 1/1');
    expect(webhook.goalIntent('/g 6 --m 9/12')).toBe(true);
    // any linked member may; a stranger may not
    const member = await run('/g 10>8 --past 24', live, 'Người Lạ', later); // Zalo id u1 is linked to member l
    expect(member.saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'h', by: 'Người Lạ' });
    const stranger = await webhook.handleEvent(evt('@Bot David Truong /g 10>8 --past 24', 'Kẻ Lạ', 'zz'), { loadState: async () => live, saveState: async () => { throw new Error('no'); }, now: later });
    expect(stranger.text).toContain('liên kết');
  });
  it('"/g >10" is only an assist: no goal, no score', async () => {
    expect(webhook.goalIntent('/g >10')).toBe(true);
    const { out, saved } = await run('/g >10');
    expect(out.text).toContain('Kiến tạo');
    expect(saved.matches[0].stats).toEqual({ j: { g: 0, a: 1 } });
    expect(saved.matches[0].score).toBeUndefined();
    expect(saved.matches[0].goalLog[0]).toEqual({ at: '2999-12-09T12:00:00.000Z', assist: 'j', by: 'Hoàng Phương' });
    expect((await run('/g >99')).saved).toBeNull();
    expect((await run('/g >11')).out.text).toContain('không có trong danh sách');
  });
  it('"/g 8" is a goal without an assist, "/g 8 og" an own goal for the other team', async () => {
    expect((await run('/g 8')).saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'h' });
    const og = await run('/g 8 og');
    expect(og.out.text).toContain('Phản lưới nhà');
    expect(og.saved.matches[0].stats).toEqual({});
    expect(og.saved.matches[0].score).toBe('0-1');
    expect(og.saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'h', og: true });
  });
  it('a member linked to their Zalo may report (the log says who); a stranger is told to link first', async () => {
    const linked = await run('/g 8', live, 'Người Lạ'); // Zalo id u1 is linked to member l
    expect(linked.out.text).toContain('Báo bởi Người Lạ');
    expect(linked.saved.matches[0].goalLog[0].by).toBe('Người Lạ');
    const out = await webhook.handleEvent(evt('@Bot David Truong /g 8', 'Kẻ Xa Xôi', 'zz'), { loadState: async () => live, saveState: async () => { throw new Error('must not save'); }, now: during });
    expect(out.text).toContain('liên kết');
  });
  it('rejects the same player, unknown shirt, non-players, no live match and bad syntax', async () => {
    const same = await run('/g 8>8');
    expect(same.saved).toBeNull();
    expect(same.out.text).toContain('Nói dối');
    const nobody = await run('/g 99>8');
    expect(nobody.saved).toBeNull();
    expect(nobody.out.text).toContain('99');
    expect((await run('/g 11')).out.text).toContain('không có trong danh sách');
    expect((await run('/g 8>12')).saved).toBeNull();
    expect((await run('/g')).out.text).toContain('Cú pháp');
    expect((await run('/g 8', live, undefined, '2999-12-09T10:00:00+07:00')).out.text).toContain('Chưa có trận nào đang đá');
    expect((await run('/g 8', { ...live, matches: [] })).out.text).toContain('Chưa có trận nào đang đá');
  });
  it('references can be a name, a Zalo-name word, a typo, or "toi" for the sender', async () => {
    const duy = { ...live, members: live.members.map((m) => (m.id === 'h' ? { ...m, name: 'Nguyễn Duy' } : m)) };
    expect((await run('/g Duy', duy)).saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'h' });
    expect((await run('/g Duyn', duy)).saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'h' });
    const khang = { ...live, members: live.members.map((m) => (m.id === 'h' ? { ...m, name: 'Khang Bắp', zaloName: 'Khang Bắp' } : m)) };
    expect((await run('/g Khang', khang)).saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'h' });
    const two = { ...live, members: live.members.map((m) => (m.id === 'h' ? { ...m, name: 'Khang Bắp', zaloName: '' } : m.id === 'j' ? { ...m, name: 'Khang Minh', zaloName: '' } : m)) };
    expect((await run('/g Khang', two)).out.text).toContain('nhiều người trùng');
    const zalo = { ...live, members: live.members.map((m) => (m.id === 'j' ? { ...m, name: 'shinichi kuthi', zaloName: 'Minh Thi' } : m)) };
    expect((await run('/g Thi', zalo)).saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'j' });
    const mine = { ...live, matches: [{ ...live.matches[0], teams: [['a', 'b', 'c', 'h', 'l'], ['d', 'e', 'f', 'j']] }] };
    const me = await webhook.handleEvent(evt('@Bot David Truong /g toi>8', 'Ai Đó', 'u1'), { loadState: async () => mine, saveState: async () => {}, now: during });
    expect(me.text).toContain('kiến tạo Người l');
    const stranger = await webhook.handleEvent(evt('@Bot David Truong /g toi>8', 'Kẻ Xa Xôi', 'zz'), { loadState: async () => mine, saveState: async () => {}, now: during });
    expect(stranger.text).toContain('liên kết');
  });
  it('"/g" works even without the @mention, plain chatter does not', async () => {
    let saved = null;
    const bare = evt('/g 10>8');
    const out = await webhook.handleEvent(bare, { loadState: async () => live, saveState: async (s) => { saved = s; }, now: during });
    expect(out.text).toContain('Bàn thắng');
    expect(saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'h', assist: 'j' });
    const plain = await webhook.handleEvent(evt('số 8 ghi bàn'), { loadState: async () => live, saveState: async () => {}, now: during });
    expect(plain).toBeNull();
  });
});

describe('random lineup: admin saves it, everyone else hears the status', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong', ZALO_GROUP_CHAT_ID: 'g1' }; });
  afterEach(() => { process.env = env; });
  const evt = (from, text = '/rollteam') => ({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { is_bot: false, ...from }, chat: { id: 'g1', chat_type: 'GROUP' }, text: `@Bot David Truong ${text}` } });
  const admin = { id: 'zz', display_name: 'Hoàng Phương' };
  const run = async (from, st = withKeepers(state), text) => {
    let saved = null;
    const out = await webhook.handleEvent(evt(from, text), { loadState: async () => st, saveState: async (s) => { saved = s; }, now: '2999-12-01T00:00:00Z' });
    return { out, saved };
  };
  it('the admin\'s random is saved into the match', async () => {
    const { out, saved } = await run(admin, undefined, '/rollteam --save');
    expect(out.photo).toBeTruthy();
    expect(out.text).toContain('đã lưu vào trận');
    const next = saved.matches.find((m) => m.id === 'next');
    expect(next.teams.flat().sort()).toEqual(state.matches[1].teams.flat().sort());
  });
  it('naming the goalkeepers ("thủ môn") in the message still saves', async () => {
    const { out, saved } = await run(admin, state, '/rollteam --save số 3 và số 5 là thủ môn');
    expect(out.text).toContain('đã lưu vào trận');
    expect(saved).not.toBeNull();
  });
  it('"/rollteam" without --save is only a demo and saves nothing', async () => {
    const { out, saved } = await run(admin, withKeepers(state), '/rollteam');
    expect(out.photo).toBeTruthy();
    expect(saved).toBeNull();
    expect(out.text).toContain('(demo)');
    expect(out.text).not.toContain('--save');
    expect(out.photo).toContain('&demo=1');
  });
  it('a member named in ZALO_LINEUP_MEMBERS (default song-toan) runs it too', async () => {
    const st = withKeepers({ ...state, members: state.members.map((m) => (m.id === 'k' ? { ...m, zaloName: 'Song Toàn' } : m)).map((m) => (m.id === 'k' ? { ...m, id: 'k' } : m)) });
    process.env.ZALO_LINEUP_MEMBERS = 'k';
    const { out, saved } = await run({ id: 'u7', display_name: 'Song Toàn' }, st, '/rollteam --save');
    expect(out.text).toContain('đã lưu vào trận');
    expect(saved).not.toBeNull();
    const other = await run({ id: 'u9', display_name: 'Người Lạ' }, st);
    expect(other.saved).toBeNull();
  });
  it('anyone else is told whether the teams are split, and nothing changes', async () => {
    const split = await run({ id: 'u9', display_name: 'Người Lạ' });
    expect(split.saved).toBeNull();
    expect(split.out.text).toContain('đã chia đội');
    const open = { ...state, matches: [{ ...state.matches[1], teams: [[], []] }] };
    const none = await run({ id: 'u9', display_name: 'Người Lạ' }, open);
    expect(none.saved).toBeNull();
    expect(none.out.photo).toBeUndefined();
    expect(none.out.text).toContain('chưa chia đội');
  });
});

describe('"/mvp" votes for the man of the match', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong', ZALO_GROUP_CHAT_ID: 'g1' }; });
  afterEach(() => { process.env = env; });
  const evt = (text, name = 'Ai Đó', id = 'u1') => ({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id, display_name: name, is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text } });
  const base = { members, matches: [{ id: 'now', date: '2999-12-09T18:00', location: 'Sân', teams: [['a', 'b', 'c', 'h', 'l'], ['d', 'e', 'f', 'j']] }] };
  const after = '2999-12-09T21:00:00+07:00';
  const vote = async (text, st = base, name, id) => {
    let saved = null;
    const out = await webhook.handleEvent(evt(text, name, id), { loadState: async () => st, saveState: async (s) => { saved = s; }, now: after });
    return { out, saved };
  };
  it('records one vote per member, works without @mention, and sets the MVP', async () => {
    const r = await vote('/mvp 8'); // sender id u1 is member l
    expect(r.out.text).toContain('bình chọn MVP');
    expect(r.saved.matches[0].mvpVotes).toEqual({ l: 'h' });
    expect(r.saved.matches[0].mvp).toBeUndefined();
    // changing the vote replaces it
    const again = await vote('/mvp 1', { ...base, matches: [{ ...base.matches[0], ...r.saved.matches[0] }] });
    expect(again.saved.matches[0].mvpVotes).toEqual({ l: 'a' });
  });
  it('votes only show who leads; they never set the MVP', async () => {
    const r = await vote('/mvp 8', { ...base, matches: [{ ...base.matches[0], mvpVotes: { b: 'a', c: 'h' } }] });
    expect(r.saved.matches[0].mvpVotes).toEqual({ b: 'a', c: 'h', l: 'h' });
    expect(r.saved.matches[0].mvp).toBeUndefined();
    expect(r.out.text).toContain('Đang dẫn: ');
    expect(r.out.text).toContain('(2 phiếu)');
  });
  it('is closed once the latest match has an MVP', async () => {
    const r = await vote('/mvp 8', { ...base, matches: [{ ...base.matches[0], mvp: 'a' }] });
    expect(r.saved).toBeNull();
    expect(r.out.text).toContain('đã chốt MVP');
  });
  it('rejects self-votes, strangers, non-players, unknown numbers and a match not started', async () => {
    expect((await vote('/mvp 12')).out.text).toContain('Không tự bình chọn'); // 12 = member l, the sender
    expect((await vote('/mvp 8', base, 'Kẻ Lạ', 'zz')).out.text).toContain('liên kết');
    expect((await vote('/mvp 99')).saved).toBeNull();
    // a linked member who did not play this match cannot vote
    const bench = { ...base, members: base.members.map((m) => (m.id === 'k' ? { ...m, zaloId: 'u9' } : m)) };
    const out9 = await vote('/mvp 8', bench, 'Ngoài Cuộc', 'u9');
    expect(out9.saved).toBeNull();
    expect(out9.out.text).toContain('Chỉ người đã đá trận này');
    expect((await vote('/mvp 11')).out.text).toContain('không có trong danh sách');
    const early = await webhook.handleEvent(evt('/mvp 8'), { loadState: async () => base, saveState: async () => { throw new Error('no'); }, now: '2999-12-09T10:00:00+07:00' });
    expect(early.text).toContain('Chưa có trận');
  });
  it('"/mvp" alone shows the standings', async () => {
    const r = await vote('/mvp', { ...base, matches: [{ ...base.matches[0], mvpVotes: { b: 'a', c: 'a', d: 'h' } }] });
    expect(r.saved).toBeNull();
    expect(r.out.text).toContain('2 phiếu');
    expect(r.out.text).toContain('Top bình chọn MVP');
    const four = await vote('/mvp', { ...base, matches: [{ ...base.matches[0], mvpVotes: { b: 'a', c: 'a', d: 'h', e: 'j', f: 'b' } }] });
    expect(four.out.text.split('\n')[0].split(' · ').length).toBe(3); // only the top 3
  });
});

describe('goal commentary', () => {
  const { goalComments } = require('../../api/_lib/soccerStore');
  const m = (log) => ({ teams: [['a', 'b'], ['c', 'd']], goalLog: log.map((x, i) => ({ at: `t${String(i).padStart(2, '0')}`, ...x })) });
  it('opens the score, equalises, leads, widens, shortens', () => {
    const r = goalComments(m([{ scorer: 'a' }, { scorer: 'c' }, { scorer: 'b' }, { scorer: 'a' }, { scorer: 'd' }]));
    expect(r[0]).toBe('Đội 1 mở tỉ số');
    expect(r[1]).toBe('Đội 2 gỡ hòa 1-1');
    expect(r[2]).toBe('Đội 1 vươn lên dẫn 2-1');
    expect(r[3]).toContain('Cú đúp!'); // no member list: no name
    expect(goalComments(m([{ scorer: 'a' }, { scorer: 'a' }]), [{ id: 'a', name: 'Kane' }])[1]).toContain('Cú đúp của Kane!');
    expect(r[3]).toContain('nới rộng cách biệt lên 2 bàn');
    expect(r[4]).toBe('Đội 2 rút ngắn còn 1 bàn');
  });
  it('brace, hat-trick, poker; an own goal counts for the other side; unknown team is blank', () => {
    const r = goalComments(m([{ scorer: 'a' }, { scorer: 'a' }, { scorer: 'a' }, { scorer: 'a' }, { scorer: 'c', og: true }, { assist: 'a' }]));
    expect(r.slice(0, 4).map((x) => x.split(' · ')[0])).toEqual(['Đội 1 mở tỉ số'.split(' · ')[0] === 'x' ? '' : 'Đội 1 mở tỉ số', 'Cú đúp!', 'Hat-trick!', 'Poker!']);
    expect(r[4]).toContain('Đội 1 nới rộng');
    expect(r[4]).not.toContain('đúp');
    expect(r[5]).toBe('');
    expect(goalComments({ teams: [], goalLog: [{ at: 't', scorer: 'a' }] })).toEqual(['']);
  });
});

describe('the score and the stats follow the goal log', () => {
  const { logScore, logStats, withLogTotals } = require('../../api/_lib/soccerStore');
  const m = { teams: [['a', 'b'], ['c', 'd']], goalLog: [{ at: 't1', scorer: 'a' }, { at: 't2', scorer: 'c' }, { at: 't3', scorer: 'b', og: true }, { at: 't4', assist: 'a' }] };
  it('counts a point for the scorer\'s team, an own goal for the other team, ignores assists', () => {
    expect(logScore(m)).toBe('1-2');
    expect(logScore({ ...m, goalLog: m.goalLog.filter((e) => e.at !== 't1') })).toBe('0-2');
    expect(logScore({ ...m, goalLog: m.goalLog.filter((e) => e.at !== 't3') })).toBe('1-1');
  });
  it('counts goals and assists per player; an own goal is nobody\'s goal', () => {
    expect(logStats({ goalLog: [{ at: '1', scorer: 'a', assist: 'b' }, { at: '2', scorer: 'a' }, { at: '3', scorer: 'b', og: true }, { at: '4', assist: 'c' }] }))
      .toEqual({ a: { g: 2, a: 0 }, b: { g: 0, a: 1 }, c: { g: 0, a: 1 } });
  });
  it('replaces a wrong score and wrong stats, but leaves a match without a log alone', () => {
    const wrong = { score: '5-5', stats: { a: { g: 9, a: 9 } }, teams: [['a'], ['b']], goalLog: [{ at: '1', scorer: 'a' }, { at: '2', scorer: 'b', assist: 'a' }] };
    expect(withLogTotals(wrong)).toMatchObject({ score: '1-1', stats: { a: { g: 1, a: 1 }, b: { g: 1, a: 0 } } });
    const old = { score: '3-2', stats: { a: { g: 3, a: 0 } }, teams: [['a'], ['b']] };
    expect(withLogTotals(old)).toBe(old);
  });
  it('is null when no logged goal can be placed in a team (the stored score stays)', () => {
    expect(logScore({ teams: [], goalLog: [{ at: 't1', scorer: 'a' }] })).toBeNull();
    expect(logScore({ teams: [['a'], ['b']], goalLog: [{ at: 't1', assist: 'a' }] })).toBeNull();
    expect(logScore({ teams: [['a'], ['b']] })).toBeNull();
  });
});

describe('result text mentions the MVP vote and a missing score', () => {
  const { resultText } = require('../../api/_lib/zaloResult');
  const st = (extra) => ({ members: [{ id: 'a', name: 'Kane', number: 1 }, { id: 'b', name: 'Huy', number: 2 }], matches: [{ id: 'm', date: '2020-01-01T18:00', location: 'S', teams: [], stats: { a: { g: 1, a: 0 } }, ...extra }] });
  it('shows who leads the MVP vote while no MVP is chosen', () => {
    expect(resultText(st({ mvpVotes: { b: 'a' } }))).toContain('MVP đang dẫn: Kane (1 phiếu)');
    expect(resultText(st({ mvp: 'b', mvpVotes: { b: 'a' } }))).toContain('MVP: Huy');
  });
  it('says teams are needed when goals are logged but no score can be counted', () => {
    expect(resultText(st({ goalLog: [{ at: '2020-01-01T11:00:00Z', scorer: 'a', by: 'x' }] }))).toContain('chia đội');
  });
});

describe('/mvp chưa, /mvp top', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong', ZALO_GROUP_CHAT_ID: 'g1' }; });
  afterEach(() => { process.env = env; });
  const st = { members: [{ id: 'a', name: 'Kane', number: 1, zaloId: 'u1' }, { id: 'b', name: 'Huy', number: 2, zaloId: 'u2' }, { id: 'c', name: 'Duy', number: 3 }], matches: [{ id: 'm', date: '2020-01-01T18:00', teams: [['a', 'b'], ['c']], mvpVotes: { a: 'b' } }] };
  const ask = async (text) => (await webhook.handleEvent({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: 'u1', display_name: 'Kane', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text }, }, { loadState: async () => st, saveState: async () => {}, now: '2020-01-02T00:00:00Z' })).text;
  it('lists who has not voted (linked players only) and the current top', async () => {
    expect(await ask('/mvp chưa')).toBe('⏳ Chưa vote (1): Huy (số 2)');
    expect(await ask('/mvp top')).toContain('Huy (số 2) 1 phiếu');
    expect(await webhook.handleEvent({ event_name: 'message.text.received', message: { message_id: 'z1', from: { id: 'u1', display_name: 'Kane', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text: '/mvp top' } }, { loadState: async () => st, now: '2020-01-02T00:00:00Z' })).toMatchObject({ photo: expect.stringContaining('/api/result?mvp=m') });
    const all = await ask('/mvp');
    expect(all).toContain('Top bình chọn MVP');
    expect(all).toContain('Chưa vote (1)');
  });
});

describe('MVP is handed out early once nobody can catch the leader', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong', ZALO_GROUP_CHAT_ID: 'g1' }; });
  afterEach(() => { process.env = env; });
  const mk = (votes) => ({ members: ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ id, name: `P${id}`, number: i + 1, zaloId: `u${id}` })), matches: [{ id: 'm', date: '2020-01-01T18:00', teams: [['a', 'b', 'c'], ['d', 'e']], mvpVotes: votes }] });
  const vote = async (st, who, text) => { let saved = null; const out = await webhook.handleEvent({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: `u${who}`, display_name: `P${who}`, is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text }, }, { loadState: async () => st, saveState: async (s) => { saved = s; }, now: '2020-01-02T00:00:00Z' }); return { out, saved }; };
  it('not yet while the rest could still level it', async () => {
    const { out, saved } = await vote(mk({ a: 'e' }), 'b', '/mvp 5'); // pe 2 votes, 3 left (c, d, e)
    expect(out.text).toContain('Đang dẫn');
    expect(saved.matches[0].mvp).toBeUndefined();
  });
  it('awards at once when the lead is bigger than the runner-up plus everyone left', async () => {
    const { out, saved } = await vote(mk({ a: 'e', b: 'e', c: 'e' }), 'd', '/mvp 5'); // pe 4, nobody else has votes, only e left
    expect(out.text).toContain('Chốt MVP sớm');
    expect(saved.matches[0].mvp).toBe('e');
    expect(out.photo).toContain('/api/result?mvp=m');
  });
});

describe('MVP vote target', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong', ZALO_GROUP_CHAT_ID: 'g1' }; });
  afterEach(() => { process.env = env; });
  const mem = [{ id: 'a', name: 'Kane', number: 1, zaloId: 'u1' }, { id: 'b', name: 'Huy', number: 2, zaloId: 'u2' }];
  const mk = (matches) => ({ members: mem, matches });
  const vote = async (st, now) => { let saved = null; await webhook.handleEvent({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: 'u1', display_name: 'Kane', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text: '/mvp 2' } }, { loadState: async () => st, saveState: async (s) => { saved = s; }, now }); return saved; };
  const old = { id: 'old', date: '2020-01-01T17:00', teams: [['a', 'b'], []] };
  const next = { id: 'next', date: '2020-01-04T17:00', teams: [['a', 'b'], []] };
  it('an upcoming match is never the target', async () => {
    const saved = await vote(mk([old, next]), '2020-01-02T00:00:00Z');
    expect(saved.matches.find((m) => m.id === 'old').mvpVotes).toEqual({ a: 'b' });
    expect(saved.matches.find((m) => m.id === 'next').mvpVotes).toBeUndefined();
  });
  it('the previous match stays open for 3 days after the next one kicks off', async () => {
    const saved = await vote(mk([old, next]), '2020-01-04T12:00:00Z'); // next started, old is 3 days + 5h away: closed -> next
    expect(saved.matches.find((m) => m.id === 'next').mvpVotes).toEqual({ a: 'b' });
    const open = await vote(mk([{ ...old, date: '2020-01-02T17:00' }, { ...next, date: '2020-01-03T17:00' }]), '2020-01-03T12:00:00Z'); // 3 Jan 19:00 local: both started
    expect(open.matches.find((m) => m.id === 'old').mvpVotes).toEqual({ a: 'b' });
  });
});

describe('/rollteam and /rollpit', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong', ZALO_GROUP_CHAT_ID: 'g1' }; });
  afterEach(() => { process.env = env; });
  const send = (text) => webhook.handleEvent({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: 'u1', display_name: 'Ai Đó', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text } }, { loadState: async () => ({ members: [], matches: [] }) });
  it('/rollpit tosses the coin without an @mention; the old sentence no longer does', async () => {
    const out = await send('/rollpit');
    expect(out.photo).toContain('/api/pitch?f=');
    for (const old of ['đội nào mặc áo pitch', 'random đội hình', 'xáo trộn đội hình', 'random thử đội hình, số 3 và số 5 là thủ môn']) expect(await send(`@Bot David Truong ${old}`)).toBeNull();
  });
  it('/rollteam works without an @mention; "random đội hình" no longer does', async () => {
    expect((await send('/rollteam')).text).toContain('chưa /rollteam được');
    expect(webhook.randomLineupIntent('random đội hình')).toBe(false);
  });
});

describe('/add: someone who turned up joins the split teams', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong', ZALO_GROUP_CHAT_ID: 'g1' }; });
  afterEach(() => { process.env = env; });
  const st = { members: [{ id: 'a', name: 'Kane', number: 1, zaloId: 'u1' }, { id: 'b', name: 'Huy', number: 2 }, { id: 'c', name: 'Duy', number: 3 }, { id: 'd', name: 'Hung', number: 20 }], matches: [{ id: 'm', date: '2999-01-01T17:00', teams: [['a', 'b'], ['c']], attendees: ['a', 'b', 'c'] }] };
  const send = async (text, id = 'u1') => { let saved = null; const out = await webhook.handleEvent({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id, display_name: id === 'u1' ? 'Kane' : 'Lạ', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text } }, { loadState: async () => st, saveState: async (s) => { saved = s; }, now: '2999-01-01T10:30:00Z' }); return { out, saved }; };
  it('joins the weaker team and the attendance, without an @mention', async () => {
    const { out, saved } = await send('/add 20');
    expect(out.text).toContain('Hung (số 20) vào Đội 2');
    expect(out.photo).toContain('/api/lineup?m=m');
    expect(saved.matches[0].teams).toEqual([['a', 'b'], ['c', 'd']]);
    expect(saved.matches[0].attendees).toEqual(['a', 'b', 'c', 'd']);
  });
  it('picks the weaker team even when it has more players', async () => {
    const saveTiers = st.members.map((m) => m.tier);
    [1, 1, 5, 3].forEach((t, i) => { st.members[i].tier = t; }); // team 1 = 2 players / 2 points, team 2 = 1 player / 5 points
    expect((await send('/add 20')).out.text).toContain('vào Đội 1');
    saveTiers.forEach((t, i) => { st.members[i].tier = t; });
  });
  it('takes the team asked for, and refuses repeats, unknown numbers and strangers', async () => {
    expect((await send('/add 20 đội 1')).saved.matches[0].teams[0]).toEqual(['a', 'b', 'd']);
    const again = await send('/add 3 99');
    expect(again.saved).toBeNull();
    expect(again.out.text).toContain('Duy (số 3) đã có trong Đội 2');
    expect(again.out.text).toContain('không ai mặc số 99');
    expect((await send('/add 20', 'zz')).saved).toBeNull();
    expect((await send('/add')).out.text).toContain('Cú pháp');
  });
  it('"/remove" takes a player out of the team and the attendance, but not one who already scored', async () => {
    const { out, saved } = await send('/remove 2');
    expect(out.text).toContain('Đã bớt Huy (số 2) khỏi Đội 1');
    expect(saved.matches[0].teams).toEqual([['a'], ['c']]);
    expect(saved.matches[0].attendees).toEqual(['a', 'c']);
    expect((await send('/remove 20')).out.text).toContain('không có trong trận này');
    st.matches[0].goalLog = [{ at: '2999-01-01T10:10:00Z', scorer: 'b', by: 'x' }];
    const scorer = await send('/remove 2');
    expect(scorer.saved).toBeNull();
    expect(scorer.out.text).toContain('không bớt được');
    delete st.matches[0].goalLog;
  });
});

describe('/rollpit marks the team that wears the pitch bibs', () => {
  const env = process.env;
  const { lineupOf, buildLineupSvg } = require('../../api/_lib/lineupImage');
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong', ZALO_GROUP_CHAT_ID: 'g1' }; });
  afterEach(() => { process.env = env; });
  const match = { id: 'm', date: '2999-01-01T17:00', location: 'S', teams: [['a'], ['b']] };
  const st = { members: [{ id: 'a', name: 'Kane', number: 1 }, { id: 'b', name: 'Huy', number: 2 }], matches: [match] };
  const send = async (state) => { let saved = null; const out = await webhook.handleEvent({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: 'u9', display_name: 'Lạ', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text: '/rollpit' } }, { loadState: async () => state, saveState: async (s) => { saved = s; }, now: '2999-01-01T00:00:00Z' }); return { out, saved }; };
  it('keeps the toss on the match and shows the badge on that team only', async () => {
    const { out, saved } = await send(st);
    expect(out.photo).toContain('/api/pitch?f=');
    const won = saved.matches[0].pitchTeam;
    expect([1, 2]).toContain(won);
    const data = lineupOf(saved, saved.matches[0]);
    expect(data.teams.map((t) => t.pitch)).toEqual([won === 1, won === 2]);
    expect(buildLineupSvg(data).match(/ÁO PITCH/g)).toHaveLength(1);
    expect(buildLineupSvg(lineupOf(st, match))).not.toContain('ÁO PITCH');
  });
  it('"/rollpit 1" lets only the admin record a toss already made', async () => {
    const stranger = await webhook.handleEvent({ event_name: 'message.text.received', message: { message_id: 'p1', from: { id: 'u9', display_name: 'Lạ', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text: '/rollpit 1' } }, { loadState: async () => st, saveState: async () => { throw new Error('no'); }, now: '2999-01-01T00:00:00Z' });
    expect(stranger.text).toContain('Chỉ admin');
    process.env.ZALO_ADMIN_NAME = 'Chu Tich';
    let saved = null;
    const out = await webhook.handleEvent({ event_name: 'message.text.received', message: { message_id: 'p2', from: { id: 'u1', display_name: 'Chu Tich', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text: '/rollpit đội 1' } }, { loadState: async () => st, saveState: async (s) => { saved = s; }, now: '2999-01-01T00:00:00Z' });
    expect(saved.matches[0].pitchTeam).toBe(1);
    expect(out.text).toContain('Đội 1 mặc áo pitch');
  });
  it('one toss per match, even for the admin', async () => {
    process.env.ZALO_ADMIN_NAME = 'Lạ';
    const { out, saved } = await send({ ...st, matches: [{ ...match, pitchTeam: 2 }] });
    expect(saved).toBeNull();
    expect(out.text).toContain('Đội 2 mặc áo pitch');
    expect(out.photo).toContain('/api/lineup?m=m');
  });
});

describe('leaderboard picture goes out without the text list', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong', ZALO_GROUP_CHAT_ID: 'g1' }; });
  afterEach(() => { process.env = env; });
  it('sends the picture alone, keeping the list as the fallback', async () => {
    const st = { members: [{ id: 'a', name: 'Kane', number: 1, tier: 3, goals: 0, assists: 4 }], matches: [], funds: [] };
    const out = await webhook.handleEvent({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: 'u1', display_name: 'A', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text: '@Bot David Truong top assists' } }, { loadState: async () => st });
    expect(out.photo).toBe('/api/ranking?t=assists');
    expect(out.text).toBe('');
    expect(out.fallback).toContain('Kane');
  });
});

describe('goal help', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong', ZALO_GROUP_CHAT_ID: 'g1' }; });
  afterEach(() => { process.env = env; });
  it('lists the /g syntax without an @mention', async () => {
    for (const text of ['/g', '/g help', 'help goal', '/help goal', '@Bot David Truong help ghi bàn']) {
      const out = await webhook.handleEvent({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: 'u1', display_name: 'A', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text } }, { loadState: async () => ({ members: [], matches: [] }) });
      expect(out && out.text).toContain('/g 4>6 --m 18/12 24');
    }
  });
});
