const { buildLineupSvg, pickMatch, lineupOf, whenText } = require('../../api/_lib/lineupImage');
const webhook = require('../../api/zalo-webhook');
const { resetMemoryRateLimit } = require('../../api/_lib/rateLimit');

const members = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'].map((id, i) => ({ id, name: id === 'a' ? 'Anh Bảy Chọ & Co' : `Người ${id}`, number: i + 1, tier: 3 }));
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
  const evt = (text) => ({ event_name: 'message.text.received', message: { message_id: `m${Math.random()}`, from: { id: 'u1', display_name: 'An', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text } });

  it('recognises asking to see the lineup', () => {
    expect(webhook.lineupIntent('show đội hình đi')).toBe(true);
    expect(webhook.lineupIntent('xem Đội Hình')).toBe(true);
    expect(webhook.lineupIntent('chia đội giúp')).toBe(false);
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
});
