const { notifyMatchChanges, diffMatches, buildMessage } = require('../../api/_lib/zaloNotify');

const m = (id, over = {}) => ({ id, date: '2026-11-20T19:30', location: 'Sân A', note: '', ...over });
const ok = () => jest.fn().mockResolvedValue({ ok: true, status: 200 });

describe('zalo match notifications (Zalo API mocked)', () => {
  const env = process.env;
  beforeEach(() => { process.env = { ...env, ZALO_BOT_TOKEN: 'SECRET-TOKEN', ZALO_GROUP_CHAT_ID: 'group1' }; jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { process.env = env; jest.restoreAllMocks(); });

  it('detects created and deleted matches only (edits are ignored)', () => {
    const d = diffMatches([m('a'), m('b')], [m('b', { note: 'x' }), m('c')]);
    expect(d.map((e) => `${e.kind}:${e.match.id}`)).toEqual(['created:c', 'deleted:a']);
  });

  it('formats the message from real data', () => {
    const text = buildMessage('created', m('m1', { location: 'Hoàng Kim' }));
    expect(text).toContain('LỊCH ĐÁ MỚI');
    expect(text).not.toContain('m1');
    expect(text).toContain('20/11/2026');
    expect(text).toContain('19:30');
    expect(text).toContain('Hoàng Kim');
  });

  it('sends one message per created match to the bot API', async () => {
    const fetchMock = ok();
    expect(await notifyMatchChanges([], [m('a')], fetchMock)).toBe(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://bot-api.zaloplatforms.com/botSECRET-TOKEN/sendMessage');
    expect(JSON.parse(init.body)).toMatchObject({ chat_id: 'group1' });
  });

  it('sends a delete message', async () => {
    const fetchMock = ok();
    await notifyMatchChanges([m('a')], [], fetchMock);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).text).toContain('ĐÃ HỦY');
  });

  it('sends nothing when nothing was created or deleted (duplicate / replayed save)', async () => {
    const fetchMock = ok();
    expect(await notifyMatchChanges([m('a')], [m('a')], fetchMock)).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is skipped when Zalo is not configured', async () => {
    delete process.env.ZALO_BOT_TOKEN;
    const fetchMock = ok();
    expect(await notifyMatchChanges([], [m('a')], fetchMock)).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never throws and never logs the token when Zalo fails', async () => {
    const bad = jest.fn().mockResolvedValue({ ok: false, status: 401 });
    expect(await notifyMatchChanges([], [m('a')], bad)).toBe(0);
    const boom = jest.fn().mockRejectedValue(new Error('network https://x/botSECRET-TOKEN'));
    expect(await notifyMatchChanges([], [m('a')], boom)).toBe(0);
    expect(JSON.stringify(console.error.mock.calls)).not.toContain('SECRET-TOKEN');
  });
});

describe('reminder', () => {
  const { buildReminder, sendReminder, daysUntil } = require('../../api/_lib/zaloNotify');
  const now = Date.UTC(2026, 10, 19, 5, 0); // 19/11/2026 12:00 in Vietnam
  it('says how far away the match is and lists who joined', () => {
    expect(daysUntil('2026-11-20T19:30', now)).toBe(1);
    const text = buildReminder({ id: 'x', date: '2026-11-20T19:30', location: 'Sân A', attendees: ['a', 'b'] }, [{ id: 'a', name: 'An' }, { id: 'b', name: 'Bình' }], now);
    expect(text).toContain('NHẮC HẸN');
    expect(text).toContain('NGÀY MAI');
    expect(text).toContain('An, Bình');
    expect(text).not.toContain('x\n');
  });
  it('reports not_configured / failed / sent without throwing', async () => {
    const env = process.env;
    process.env = { ...env, ZALO_BOT_TOKEN: '', ZALO_GROUP_CHAT_ID: '' };
    expect(await sendReminder({ id: 'x', date: '2026-11-20T19:30' }, [], jest.fn())).toBe('not_configured');
    process.env = { ...env, ZALO_BOT_TOKEN: 't', ZALO_GROUP_CHAT_ID: 'g' };
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await sendReminder({ id: 'x', date: '2026-11-20T19:30' }, [], jest.fn().mockResolvedValue({ ok: false, status: 401 }))).toBe('failed');
    expect(await sendReminder({ id: 'x', date: '2026-11-20T19:30' }, [], jest.fn().mockResolvedValue({ ok: true }))).toBe('sent');
    process.env = env;
  });
});

describe('fund reminder (Zalo API mocked)', () => {
  const { buildFundReminder, sendFundReminder } = require('../../api/_lib/zaloNotify');
  const env = process.env;
  // An paid 100k (balance 100k); Bình paid 30k and Cường nothing: both under 50k. A match cost 20k for Bình.
  const members = [{ id: 'a', name: 'An' }, { id: 'b', name: 'Bình' }, { id: 'c', name: 'Cường' }];
  const state = {
    members, fundFee: 100000, expenses: [], pending: [],
    deposits: [{ id: 'd1', memberId: 'a', amount: 100000, month: '2026-11' }, { id: 'd2', memberId: 'b', amount: 30000, month: '2026-11' }],
    matches: [{ id: 'm', date: '2026-11-10T19:00', location: 'S', teams: [], attendees: ['b'], costs: [{ id: 'c', note: 'Sân', amount: 20000 }] }],
  };
  const now = Date.UTC(2026, 10, 26, 3);
  beforeEach(() => { process.env = { ...env, ZALO_BOT_TOKEN: 'T', ZALO_GROUP_CHAT_ID: 'g', ZALO_SITE_URL: 'https://site.example/' }; jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { process.env = env; jest.restoreAllMocks(); });

  it('lists the fee and only the members whose balance is under 50.000 đ, lowest first', () => {
    const text = buildFundReminder(state, now);
    expect(text).toContain('NHẮC ĐÓNG QUỸ');
    expect(text).toContain('100.000 đ');
    expect(text).toContain('Tháng 11/2026');
    expect(text).toContain('dưới 50.000 đ');
    expect(text).toContain('1. Cường: còn 0 đ');
    expect(text).toContain('2. Bình: còn 10.000 đ');
    expect(text).not.toMatch(/\d\. An\b/);
  });

  it('marks the members who are waiting for the admin to confirm, but still lists them', () => {
    const text = buildFundReminder({ ...state, pending: [{ id: 'p1', memberId: 'b', amount: 100000, month: '2026-11' }, { id: 'p2', memberId: 'c', amount: 100000, month: '2026-10' }] }, now);
    expect(text).toContain('2. Bình: còn 10.000 đ (Chờ xác nhận)');
    expect(text).toContain('1. Cường: còn 0 đ');
    expect(text).not.toContain('Cường (Chờ xác nhận)');
  });

  it('sends a photo with the text as caption', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true });
    expect(await sendFundReminder(state, fetchMock)).toBe('sent');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://bot-api.zaloplatforms.com/botT/sendPhoto');
    expect(JSON.parse(init.body)).toMatchObject({ chat_id: 'g', photo: 'https://site.example/fund-reminder.jpg' });
  });

  it('falls back to a plain message when the photo is rejected, and reports not_configured', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce({ ok: false, status: 400 }).mockResolvedValueOnce({ ok: true });
    expect(await sendFundReminder(state, fetchMock)).toBe('sent');
    expect(fetchMock.mock.calls[1][0]).toContain('/sendMessage');
    process.env = { ...env, ZALO_BOT_TOKEN: '', ZALO_GROUP_CHAT_ID: '' };
    expect(await sendFundReminder(state, jest.fn())).toBe('not_configured');
  });
});
