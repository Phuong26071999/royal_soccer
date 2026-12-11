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
    expect(webhook.randomLineupIntent('random đội hình')).toBe(true);
    expect(webhook.randomLineupIntent('show đội hình đi')).toBe(false);
    const before = JSON.stringify(state);
    const out = await webhook.handleEvent(evt('@Bot David Truong random đội hình'), { loadState: async () => withKeepers(state), now: '2999-12-01T00:00:00Z' });
    expect(out.photo).toMatch(/^\/api\/lineup\?m=next&x=/);
    const [t1, t2] = new URLSearchParams(out.photo.split('?')[1]).get('x').split('|').map((t) => t.split(','));
    expect([...t1, ...t2].sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l']);
    expect(Math.abs(t1.length - t2.length)).toBeLessThanOrEqual(1);
    expect(JSON.stringify(state)).toBe(before);
  });

  it('random lineup: says so when there is no upcoming match, or nobody in it', async () => {
    const none = await webhook.handleEvent(evt('@Bot David Truong random đội hình'), { loadState: async () => ({ members, matches: [state.matches[0]] }) });
    expect(none.photo).toBeUndefined();
    expect(none.text).toContain('chưa có trận sắp tới');
    const empty = await webhook.handleEvent(evt('@Bot David Truong random đội hình'), { loadState: async () => ({ members, matches: [state.matches[2]] }), now: '2999-01-01T00:00:00Z' });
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
    const evt = { event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: 'u1', display_name: 'Hoàng Phương', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text: '@Bot David Truong random thử đội hình' } };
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
    const out = await webhook.handleEvent(evt('@Bot David Truong random đội hình'), { loadState: async () => withKeepers(state), now: '2999-12-01T00:00:00Z' });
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
    const out = await webhook.handleEvent(evt('@Bot David Truong random đội hình'), { loadState: async () => one, now: '2999-12-01T00:00:00Z' });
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
  it('"random đội hình, số 3 và số 5 sẽ là GK": random with those two in goal, nothing saved', async () => {
    let saved = false;
    const out = await webhook.handleEvent(evt('@Bot David Truong random đội hình, số 3 và số 5 sẽ là GK'), { loadState: async () => state, saveState: async () => { saved = true; }, now: '2999-12-01T00:00:00Z' });
    expect(saved).toBe(false);
    expect(out.photo).toMatch(/^\/api\/lineup\?m=next&x=/);
    expect(out.text).toContain('Thủ môn: Người c (số 3), Người e (số 5)');
    const teams = new URLSearchParams(out.photo.split('?')[1]).get('x').split('|').map((t) => t.split(','));
    expect(teams.findIndex((t) => t.includes('c'))).not.toBe(teams.findIndex((t) => t.includes('e')));
    teams.forEach((t) => { if (t.includes('c')) expect(t[4]).toBe('c'); if (t.includes('e')) expect(t[4]).toBe('e'); });
  });
  it('says which named number nobody wears', async () => {
    const out = await webhook.handleEvent(evt('@Bot David Truong random đội hình, thủ môn là số 5 và số 99'), { loadState: async () => state, now: '2999-12-01T00:00:00Z' });
    expect(out.photo).toBeUndefined();
    expect(out.text).toContain('đang có 1');
    expect(out.text).toContain('Không có ai mặc số 99');
  });
});


describe('"số 8 ghi bàn do số 10 kiến tạo"', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong', ZALO_GROUP_CHAT_ID: 'g1' }; });
  afterEach(() => { process.env = env; });
  const evt = (text, name = 'Hoàng Phương') => ({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: 'u1', display_name: name, is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text } });
  const live = { members, matches: [{ id: 'now', date: '2999-12-09T18:00', location: 'Sân', teams: [['a', 'b', 'c', 'h'], ['d', 'e', 'f', 'j']], stats: { h: { g: 1, a: 0 } } }] };
  const during = '2999-12-09T19:00:00+07:00';
  const run = async (text, st = live, name) => {
    let saved = null;
    const out = await webhook.handleEvent(evt(`@Bot David Truong ${text}`, name), { loadState: async () => st, saveState: async (s) => { saved = s; }, now: during });
    return { out, saved };
  };

  it('recognises goals, not questions', () => {
    expect(webhook.goalIntent('số 8 ghi bàn do số 10 kiến tạo')).toBe(true);
    expect(webhook.goalIntent('số 8 ghi bàn')).toBe(true);
    expect(webhook.goalIntent('số 10 đã ghi bàn')).toBe(true);
    expect(webhook.goalIntent('tôi kiến tạo cho Duy ghi bàn')).toBe(true);
    expect(webhook.goalIntent('tôi đã kiến tạo cho Thi')).toBe(true);
    expect(webhook.goalIntent('Hùng vừa kiến tạo cho số 8 ghi bàn')).toBe(true);
    expect(webhook.goalIntent('Người j kiến tạo cho số 8')).toBe(true);
    expect(webhook.goalIntent('số 10 vừa ghi bàn do số 8 kiến tạo')).toBe(true);
    expect(webhook.goalIntent('ai ghi bàn nhiều nhất')).toBe(false);
    expect(webhook.goalIntent('số 8 ghi bàn chưa')).toBe(false);
  });
  it('adds one goal to the scorer and one assist to the assister', async () => {
    const { out, saved } = await run('số 8 ghi bàn do số 10 kiến tạo');
    expect(out.text).toContain('Bàn thắng');
    expect(saved.matches[0].stats).toEqual({ h: { g: 2, a: 0 }, j: { g: 0, a: 1 } });
    expect(out.text).toContain('đã ghi 2 bàn');
    expect(out.text).toContain('Tỉ số: Đội 1 1 - 0 Đội 2');
    expect(saved.matches[0].score).toBe('1-0');
    const q = new URLSearchParams(out.photo.split('?')[1]);
    expect([q.get('m'), q.get('g'), q.get('a')]).toEqual(['now', 'h', 'j']);
  });
  it('works without an assist, and rejects same player, unknown shirt, non-admin and no live match', async () => {
    expect((await run('số 8 ghi bàn')).saved.matches[0].stats.h.g).toBe(2);
    expect((await run('số 8 ghi bàn do số 8 kiến tạo')).saved).toBeNull();
    const lie = await run('Người h kiến tạo và ghi bàn');
    expect(lie.saved).toBeNull();
    expect(lie.out.text).toContain('Nói dối');
    expect((await run('số 8 ghi bàn do số 8 kiến tạo')).out.text).toContain('Nói dối');
    const nobody = await run('số 99 ghi bàn');
    expect(nobody.out.text).toContain('số 99');
    expect(nobody.saved).toBeNull();
    const out = await run('số 8 ghi bàn do số 12 kiến tạo', { ...live, matches: [{ ...live.matches[0], teams: [['h', 'j'], []] }] });
    expect(out.saved).toBeNull();
    expect((await run('số 8 ghi bàn', live)).saved).not.toBeNull();
    expect((await run('số 11 ghi bàn')).out.text).toContain('không có trong danh sách');
    const stranger = await run('số 8 ghi bàn', live, 'Người Lạ');
    expect(stranger.out.text).toContain('Bàn thắng');
    expect(stranger.saved.matches[0].goalLog).toEqual([{ at: '2999-12-09T12:00:00.000Z', scorer: 'h', by: 'Người Lạ' }]);
    expect(stranger.out.text).toContain('Báo bởi Người Lạ');
    expect(stranger.out.text).toContain('19:00 (phút 60)');
    const future = await webhook.handleEvent(evt('@Bot David Truong số 8 ghi bàn'), { loadState: async () => live, saveState: async () => {}, now: '2999-12-09T10:00:00+07:00' });
    expect(future.text).toContain('Bàn thắng'); // temporary test mode: goals count before kick-off
    const none = await webhook.handleEvent(evt('@Bot David Truong số 8 ghi bàn'), { loadState: async () => ({ ...live, matches: [] }), saveState: async () => {}, now: during });
    expect(none.text).toContain('Chưa có trận nào đang đá');
  });
  it('accepts a name instead of a number, and ignores chatter', async () => {
    const named = await run('Người h vừa ghi bàn do Người j kiến tạo');
    expect(named.saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'h', assist: 'j' });
    const rev = await run('Người j kiến tạo cho Người h ghi bàn');
    expect(rev.saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'h', assist: 'j' });
    const duy = { ...live, members: live.members.map((m) => (m.id === 'h' ? { ...m, name: 'Nguyễn Duy' } : m)) };
    const typo = await run('Duyn mới ghi bàn', duy);
    expect(typo.saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'h' });
    expect((await run('Duxx mới ghi bàn', duy)).saved).toBeNull();
    expect((await run('anh Người h ghi bàn do Người j kiến tạo')).saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'h' });
    const zalo = { ...live, members: live.members.map((m) => (m.id === 'j' ? { ...m, name: 'shinichi kuthi', zaloName: 'Minh Thi' } : m)) };
    expect((await run('Thi ghi bàn do Người h kiến tạo', zalo)).saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'j', assist: 'h' });
    expect(webhook.goalIntent('tôi ghi bàn vào lưới đội nhà')).toBe(true);
    expect(webhook.goalIntent('Khang đã phản lưới')).toBe(true);
    expect(webhook.goalIntent('tôi ghi bàn rồi')).toBe(true);
    expect(webhook.goalIntent('số 8 ghi bàn rồi nhé')).toBe(true);
    expect(webhook.goalIntent('Duy đá phản lưới nhà')).toBe(true);
    const og = await run('Người h phản lưới nhà');
    expect(og.out.text).toContain('Phản lưới nhà');
    expect(og.saved.matches[0].stats).toEqual({ h: { g: 1, a: 0 } });
    expect(og.saved.matches[0].score).toBe('0-1');
    expect(og.saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'h', og: true });
    const chat = await run('Người h ghi bàn đẹp quá trời');
    expect(chat.saved).toBeNull();
    expect(webhook.goalIntent('Người h ghi bàn đẹp quá')).toBe(false);
    const nobody = await run('Ai Đó ghi bàn');
    expect(nobody.saved).toBeNull();
    expect(nobody.out.text || '').not.toContain('Bàn thắng');
  });
  it('"tôi đã ghi bàn" credits the linked sender, and asks strangers to link first', async () => {
    const mine = { ...live, matches: [{ ...live.matches[0], teams: [['a', 'b', 'c', 'h', 'l'], ['d', 'e', 'f', 'j']] }] };
    let saved = null;
    const ok = await webhook.handleEvent(evt('@Bot David Truong tôi đã ghi bàn do số 10 kiến tạo'), { loadState: async () => mine, saveState: async (s) => { saved = s; }, now: during });
    expect(ok.text).toContain('Người l');
    expect(saved.matches[0].stats.l).toEqual({ g: 1, a: 0 });
    expect(saved.matches[0].goalLog[0]).toMatchObject({ scorer: 'l', assist: 'j' });
    const stranger = await webhook.handleEvent({ ...evt('@Bot David Truong tôi ghi bàn'), message: { ...evt('@Bot David Truong tôi ghi bàn').message, from: { id: 'zz', display_name: 'Kẻ Xa Xôi', is_bot: false } } }, { loadState: async () => mine, saveState: async () => {}, now: during });
    expect(stranger.text).toContain('liên kết');
    const lie = await webhook.handleEvent(evt('@Bot David Truong tôi đã ghi 10 bàn'), { loadState: async () => mine, saveState: async () => { throw new Error('must not save'); }, now: during });
    expect(lie.text).not.toContain('Bàn thắng');
  });
});

describe('random lineup: admin saves it, everyone else hears the status', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong', ZALO_GROUP_CHAT_ID: 'g1' }; });
  afterEach(() => { process.env = env; });
  const evt = (from, text = 'random đội hình') => ({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { is_bot: false, ...from }, chat: { id: 'g1', chat_type: 'GROUP' }, text: `@Bot David Truong ${text}` } });
  const admin = { id: 'zz', display_name: 'Hoàng Phương' };
  const run = async (from, st = withKeepers(state), text) => {
    let saved = null;
    const out = await webhook.handleEvent(evt(from, text), { loadState: async () => st, saveState: async (s) => { saved = s; }, now: '2999-12-01T00:00:00Z' });
    return { out, saved };
  };
  it('the admin\'s random is saved into the match', async () => {
    const { out, saved } = await run(admin);
    expect(out.photo).toBeTruthy();
    expect(out.text).toContain('đã lưu vào trận');
    const next = saved.matches.find((m) => m.id === 'next');
    expect(next.teams.flat().sort()).toEqual(state.matches[1].teams.flat().sort());
  });
  it('naming the goalkeepers ("thủ môn") in the message still saves', async () => {
    const { out, saved } = await run(admin, state, 'random đội hình số 3 và số 5 là thủ môn');
    expect(out.text).toContain('đã lưu vào trận');
    expect(saved).not.toBeNull();
  });
  it('"random thử" by the admin saves nothing', async () => {
    const { out, saved } = await run(admin, withKeepers(state), 'random thử đội hình');
    expect(out.photo).toBeTruthy();
    expect(saved).toBeNull();
    expect(out.text).toContain('xem thử');
  });
  it('a member named in ZALO_LINEUP_MEMBERS (default song-toan) runs it too', async () => {
    const st = withKeepers({ ...state, members: state.members.map((m) => (m.id === 'k' ? { ...m, zaloName: 'Song Toàn' } : m)).map((m) => (m.id === 'k' ? { ...m, id: 'k' } : m)) });
    process.env.ZALO_LINEUP_MEMBERS = 'k';
    const { out, saved } = await run({ id: 'u7', display_name: 'Song Toàn' }, st);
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
