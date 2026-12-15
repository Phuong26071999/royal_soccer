const { normalize, replyFor, isMentioned, isBotMentioned, replyForMessage } = require('../../api/_lib/zaloBot');
const webhook = require('../../api/zalo-webhook');
const { resetMemoryRateLimit } = require('../../api/_lib/rateLimit');

beforeEach(() => resetMemoryRateLimit());

const evt = (text, over = {}) => ({
  event_name: 'message.text.received',
  message: { message_id: 'm1', date: 1, from: { id: 'u1', display_name: 'An', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text, ...over },
});
const fresh = () => jest.fn().mockResolvedValue({ allowed: true });

describe('zalo bot keywords', () => {
  const env = process.env;
  beforeEach(() => { process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong', ZALO_SITE_URL: 'https://site.test', ZALO_CONTACT_INFO: '0900 000 000' }; });
  afterEach(() => { process.env = env; });

  it('normalizes accents, case and spacing', () => {
    expect(normalize('Lịch Hẹn')).toBe('lichhen');
    expect(normalize('Liên hệ')).toBe('lienhe');
    expect(normalize('ĐÁ')).toBe('da');
  });

  it('only reacts when the bot is mentioned', () => {
    expect(replyFor('help')).toBeNull();
    expect(replyFor('@Ai đó help')).toBeNull();
    expect(isMentioned('@Bot David Truong help')).toBe(true);
    expect(isMentioned('@bot david truong help')).toBe(true);
  });

  it('answers each keyword, with or without accents', () => {
    expect(replyFor('@Bot David Truong help')).toContain('HƯỚNG DẪN SỬ DỤNG');
    expect(replyFor('@Bot David Truong lichhen')).toContain('https://site.test');
    expect(replyFor('@Bot David Truong Lịch hẹn')).toContain('https://site.test');
    expect(replyFor('@Bot David Truong WEBSITE')).toContain('https://site.test');
    expect(replyFor('@Bot David Truong liên hệ')).toContain('0900 000 000');
    expect(replyFor('@Bot David Truong')).toContain('HƯỚNG DẪN SỬ DỤNG');
    expect(replyFor('hey @Bot David Truong kể chuyện vui')).toMatch(/cloud|lịch hẹn|chuyện cười/);
    expect(replyFor('@Bot David Truong cảm ơn')).toBeTruthy();
    expect(replyFor('@Bot David Truong hôm nay thứ mấy')).toContain('Hôm nay là');
  });

  it('uses mention metadata when Zalo sends it, text only as fallback', () => {
    process.env.ZALO_BOT_ID = 'bot-1';
    expect(isBotMentioned({ text: '@Bot David Truong help' })).toBe(true);
    expect(isBotMentioned({ text: 'help', mentions: [{ id: 'bot-1' }] })).toBe(true);
    expect(isBotMentioned({ text: '@Bot David Truong help', mentions: [{ id: 'someone-else', name: 'An' }] })).toBe(false);
    expect(replyForMessage({ text: 'hello' })).resolves.toBeNull();
  });

  it('webhook: replies to the same chat for a mention, ignores everything else', async () => {
    const dedupe = fresh();
    expect(await webhook.handleEvent(evt('@Bot David Truong help'), { dedupe })).toMatchObject({ chatId: 'g1' });
    expect(await webhook.handleEvent(evt('chào mọi người'), { dedupe })).toBeNull();
    expect(await webhook.handleEvent({ event_name: 'message.image.received', message: {} }, { dedupe })).toBeNull();
    expect(await webhook.handleEvent(null, { dedupe })).toBeNull();
  });

  it('webhook: ignores bots (no reply loops) and duplicate message ids', async () => {
    expect(await webhook.handleEvent(evt('@Bot David Truong help', { from: { id: 'b', is_bot: true } }), { dedupe: fresh() })).toBeNull();
    process.env.ZALO_BOT_ID = 'bot-1';
    expect(await webhook.handleEvent(evt('@Bot David Truong help', { from: { id: 'bot-1', is_bot: false } }), { dedupe: fresh() })).toBeNull();
    const dup = jest.fn().mockResolvedValue({ allowed: false });
    expect(await webhook.handleEvent(evt('@Bot David Truong help'), { dedupe: dup })).toBeNull();
  });

  it('webhook handler rejects a wrong or missing secret token', async () => {
    process.env.ZALO_WEBHOOK_SECRET = 'correct-secret-123';
    const run = async (headers) => {
      const res = { statusCode: 0, setHeader() {}, end() {} };
      await webhook({ method: 'POST', headers, body: evt('@Bot David Truong help') }, res);
      return res.statusCode;
    };
    expect(await run({})).toBe(403);
    expect(await run({ 'x-bot-api-secret-token': 'nope-nope-nope' })).toBe(403);
    expect(await run({ 'x-bot-api-secret-token': 'correct-secret-123' })).toBe(200);
  });
});

describe('smarter replies', () => {
  const { getBotReply, calculate } = require('../../api/_lib/zaloSmartReplies');
  const opts = { websiteUrl: 'https://s.test', random: () => 0.3, now: new Date('2026-11-19T05:00:00Z') };

  it('shows the detailed guide for help, trợ giúp and an empty tag', () => {
    for (const t of ['', 'help', 'Trợ giúp', 'hướng dẫn sử dụng']) {
      const text = getBotReply(t, opts);
      expect(text).toContain('HƯỚNG DẪN SỬ DỤNG BOT');
      expect(text).toContain('LỆNH NHANH');
      expect(text).toContain('https://s.test');
    }
  });

  it('answers football-group questions by pointing to the website', () => {
    expect(getBotReply('lịch đá tuần này', opts)).toContain('https://s.test');
    expect(getBotReply('chia đội đi', opts)).toContain('Chia đội');
    expect(getBotReply('quỹ còn bao nhiêu', opts)).toContain('Quỹ');
    expect(getBotReply('sân nào vậy', opts)).toContain('bản đồ');
  });

  it('knows tomorrow, weekend and does arithmetic safely', () => {
    expect(getBotReply('ngày mai thứ mấy', opts)).toContain('20/11/2026');
    expect(getBotReply('bao giờ cuối tuần', opts)).toContain('2 ngày');
    expect(getBotReply('tính 12*5+3', opts)).toContain('63');
    expect(getBotReply('10/0', opts)).toContain('Chia cho 0');
    expect(calculate('process.exit()')).toBeNull();
    expect(calculate('hello')).toBeNull();
  });

  it('picks, rolls and keeps accents', () => {
    expect(getBotReply('chọn cơm hay phở', { ...opts, random: () => 0.9 })).toContain('phở');
    expect(getBotReply('random 5 5', opts)).toContain(': 5');
    expect(getBotReply('xúc xắc', opts)).toMatch(/[1-6] 🎲/);
    expect(getBotReply('chào buổi sáng', opts)).toContain('buổi sáng');
  });
});

describe('answers from real data', () => {
  const { dataReply } = require('../../api/_lib/zaloData');
  const { replyForMessage } = require('../../api/_lib/zaloBot');
  const now = Date.UTC(2026, 10, 19, 5, 0); // 19/11/2026 12:00 Vietnam
  const member = (id, name, goals = 0, number = null) => ({ id, name, number, tier: 3, goals, avatar: '' });
  const state = {
    members: [member('a', 'Nguyễn Hùng', 7, 10), member('b', 'Trần Bình', 3, 9), member('c', 'Lê Cường', 0)],
    funds: [{ id: 'f', name: 'Quỹ T11', startDate: '2026-11-01', status: 'open', fee: 100000, payments: { '2026-11': ['a', 'b'] }, expenses: [{ id: 'e', date: '2026-11-05', note: 'Sân', amount: 50000 }] }],
    matches: [
      { id: 'm0', date: '2026-11-12T19:30', location: 'D7 Sports Park', note: '', score: '3 - 2', teams: [], attendees: ['a', 'b'] },
      { id: 'm1', date: '2026-11-21T19:30', location: 'Sân Bóng Hoàng Kim', address: '615 Huỳnh Tấn Phát', note: 'Mang áo trắng', score: '', teams: [], attendees: ['a', 'b'], costs: [{ id: 'x', note: 'Tiền sân', amount: 200000 }] },
    ],
    venues: [],
    videos: [{ id: 'v', title: 'Highlight 12/11', date: '2026-11-12', links: ['https://youtu.be/dQw4w9WgXcQ'] }],
  };
  const ask = (text, extra = {}) => dataReply(text, state, { now, websiteUrl: 'https://s.test', ...extra });

  it('next match with countdown, place, note and who is going', () => {
    const t = ask('trận tới khi nào');
    expect(t).toContain('Thứ Bảy, 21/11/2026 lúc 19:30');
    expect(t).toContain('còn 2 ngày');
    expect(t).toContain('Hoàng Kim');
    expect(t).toContain('Mang áo trắng');
    expect(t).toContain('Nguyễn Hùng, Trần Bình');
  });

  it('attendance, last result, scorers, members, video', () => {
    expect(ask('ai đi đá vậy')).toContain('2 người');
    expect(ask('kết quả trận vừa rồi')).toContain('3 - 2');
    expect(ask('vua phá lưới là ai')).toContain('Nguyễn Hùng — 7 bàn');
    expect(ask('có bao nhiêu thành viên')).toContain('3 thành viên');
    expect(ask('video mới nhất')).toContain('youtu.be/dQw4w9WgXcQ');
  });

  it('costs split evenly and fund totals (no individual balances)', () => {
    expect(ask('tiền sân chia bao nhiêu')).toContain('100.000đ/người');
    expect(ask('quỹ còn bao nhiêu')).toBeNull(); // the group-fund overview was removed
  });

  it('member lookups by given name, and the sender check', () => {
    expect(ask('Hùng ghi mấy bàn')).toContain('7 bàn thắng');
    expect(ask('tôi có đi đá không', { senderName: 'Trần Bình' })).toContain('đã có tên');
    expect(ask('tôi có đi đá không', { senderName: 'Lê Cường' })).toContain('chưa có tên');
    expect(ask('tôi có đi đá không', { senderName: 'Người lạ' })).toContain('chưa nhận ra');
  });

  it('venues and nothing for unrelated chat', () => {
    expect(ask('Hoàng Kim ở đâu')).toContain('615 Huỳnh Tấn Phát');
    expect(ask('kể chuyện vui')).toBeNull();
    expect(dataReply('trận tới', null)).toBeNull();
  });

  it('replyForMessage uses live data, falls back to friendly rules if loading fails', async () => {
    const msg = { text: '@Bot David Truong trận tới', from: { display_name: 'An' } };
    expect(await replyForMessage(msg, { loadState: async () => state, now })).toContain('TRẬN SẮP TỚI');
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await replyForMessage(msg, { loadState: async () => { throw new Error('db'); }, now })).toBeTruthy();
    expect(await replyForMessage({ text: 'trận tới' }, { loadState: async () => state })).toBeNull();
  });

  it('new situations are covered', () => {
    const { getBotReply } = require('../../api/_lib/zaloSmartReplies');
    expect(getBotReply('mang gì đi đá', {})).toContain('giày');
    expect(getBotReply('mình đi trễ xíu', {})).toMatch(/trễ|trên đường/);
    expect(getBotReply('cá độ không', {})).toMatch(/cá cược|cá độ/);
  });
});

describe('real questions from the group', () => {
  const { getBotReply } = require('../../api/_lib/zaloSmartReplies');
  const { dataReply } = require('../../api/_lib/zaloData');
  const reply = (t) => getBotReply(t, { random: () => 0 });

  it('who made the bot, calling the "father", gossip, love, insults and swearing', () => {
    expect(reply('ai làm ra m')).toContain('admin');
    expect(reply('kêu cha m lên đây nói chuyện với tao')).toContain('admin');
    expect(reply('anh Phương có quẩy rồi mày không ?')).toContain('Chuyện đời tư');
    expect(reply('tôi yêu bạn')).toContain('quý bạn');
    expect(reply('dm mày')).toContain('Bình tĩnh');
    expect(reply('ai đá ngu nhất')).toContain('Messi');
  });

  it('sensitive topics get a respectful, neutral answer', () => {
    const text = reply('quan điểm của mày về đồng tính luyến ái là gì');
    expect(text).toContain('không có quan điểm cá nhân');
    expect(text).not.toMatch(/ủng hộ|phản đối|sai trái/);
  });

  it('general knowledge is politely declined instead of the vague fallback', () => {
    expect(reply('viên sỏi xứ albinian nằm ở đâu vậy')).toContain('ngoài vùng phủ sóng');
    expect(reply('thủ đô nước Pháp là gì')).toContain('ngoài vùng phủ sóng');
  });

  it('"ở đâu" in a general question is not mistaken for the pitch, but "ai đá hay nhất" shows scorers', () => {
    const state = { members: [{ id: 'a', name: 'Hùng', goals: 4 }], matches: [{ id: 'm', date: '2099-01-01T19:00', location: 'D7', teams: [], attendees: [] }], funds: [], venues: [], videos: [] };
    expect(dataReply('viên sỏi nằm ở đâu vậy', state)).toBeNull();
    expect(dataReply('ai đá hay nhất', state)).toContain('Hùng — 4 bàn');
  });
});

describe('member and fund questions (data from the website state)', () => {
  const { dataReply } = require('../../api/_lib/zaloData');
  const now = Date.UTC(2026, 10, 19, 5, 0); // 19/11/2026 12:00 Vietnam
  const m = (id, name, goals = 0, number = null) => ({ id, name, number, tier: 3, goals, avatar: '' });
  const state = {
    members: [m('a', 'Nguyễn Hùng', 7, 10), m('b', 'Trần Bình', 3, 9), m('c', 'Lê Cường', 0), m('d', 'Phạm Hùng', 1)],
    funds: [{ id: 'f', name: 'Quỹ T11', startDate: '2026-11-01', status: 'open', fee: 100000, payments: { '2026-11': ['a', 'b'] }, expenses: [{ id: 'e', date: '2026-11-05', note: 'Mua bóng', amount: 50000 }] }],
    matches: [
      { id: 'm0', date: '2026-11-12T19:30', location: 'D7', note: '', score: '3 - 2', teams: [], attendees: ['a', 'b'], costs: [{ id: 'y', note: 'Sân', amount: 100000 }] },
      { id: 'm1', date: '2026-11-21T19:30', location: 'Hoàng Kim', note: '', score: '', teams: [], attendees: ['a', 'b'], costs: [{ id: 'x', note: 'Tiền sân', amount: 200000 }] },
    ],
    venues: [],
    videos: [],
  };
  const ask = (text, extra = {}) => dataReply(text, state, { now, ...extra });

  it('goals of a named member, with the scorer ranking', () => {
    expect(ask('Bình ghi bao nhiêu bàn')).toMatch(/Trần Bình[\s\S]*3 bàn thắng \(hạng 2/);
  });

  it('has the member paid the fund this month, per open fund', () => {
    expect(ask('Trần Bình đóng quỹ chưa')).toContain('✅ Đã đóng Quỹ chung');
    expect(ask('Cường đóng quỹ chưa')).toContain('⏳ Chưa đóng Quỹ chung');
  });

  it('personal fund balance = paid months minus the share of matches played', () => {
    const t = ask('Bình còn quỹ bao nhiêu');
    expect(t).toContain('đang âm 50.000đ'); // paid 100k, played 2 matches: 50k + 100k
    expect(t).toContain('đã đóng 100.000đ / 1 tháng');
    expect(ask('Cường còn quỹ bao nhiêu')).toContain('còn 0đ');
  });

  it('is the member in the next match', () => {
    expect(ask('Trận tiếp theo Bình có tham gia không')).toContain('✅ Có tên trong danh sách trận');
    expect(ask('Cường có đi trận tới không')).toContain('⏳ Chưa có tên trong');
  });

  it('full profile on "thông tin <tên>"', () => {
    const t = ask('thông tin Trần Bình');
    for (const part of ['áo số 9', 'bàn thắng', 'Đã tham gia 2 buổi', 'Đã đóng Quỹ chung', 'Quỹ cá nhân', 'Có tên trong']) expect(t).toContain(part);
  });

  it('asks for the full name when two members share the given name', () => {
    expect(ask('Hùng ghi mấy bàn')).toMatch(/2 bạn trùng tên: Nguyễn Hùng, Phạm Hùng/);
    expect(ask('Nguyễn Hùng ghi mấy bàn')).toContain('7 bàn thắng');
  });

  it('"I" questions use the Zalo display name; "trận tới" is not "tôi"', () => {
    expect(ask('tôi đóng quỹ chưa', { senderName: 'Lê Cường' })).toContain('⏳ Chưa đóng');
    expect(ask('tôi đóng quỹ chưa', { senderName: 'Người Lạ' })).toContain('chưa nhận ra bạn');
    expect(ask('trận tới khi nào')).toContain('TRẬN SẮP TỚI');
  });

  it('the group-fund commands are gone; "ai chưa đóng quỹ" is the list of members under 50k', () => {
    for (const q of ['hiện tại quỹ có bao nhiêu', 'ai đã đóng quỹ', 'quỹ đã chi gì']) expect(ask(q)).toBeNull();
    expect(ask('ai chưa đóng quỹ')).toContain('CẠN BALANCE');
  });

  it('who needs to pay (under 50k), who has the most and the least in the fund', () => {
    const need = ask('ai cần đóng quỹ');
    expect(need).toContain('dưới 50.000đ');
    expect(need).toContain('Lê Cường');
    expect(need).toContain('Trần Bình: nợ 50.000đ'); // paid 100k, but a 150k match split three ways cost them more
    const top = ask('ai có quỹ cao nhất');
    expect(top).toContain('QUỸ CAO NHẤT');
    expect(top.split('\n')[1]).toMatch(/🥇 (Lê Cường|Phạm Hùng): 🔴 0đ/);
    const low = ask('ai quỹ thấp nhất');
    expect(low).toContain('QUỸ THẤP NHẤT');
    expect(low.split('\n')[1]).toMatch(/1\. (Nguyễn Hùng|Trần Bình): 🔴 -50\.000đ/);
    expect(ask('ai nhiều tiền quỹ nhất')).toContain('QUỸ CAO NHẤT');
    expect(ask('ai ít quỹ nhất')).toContain('QUỸ THẤP NHẤT');
    expect(ask('vua phá lưới')).not.toContain('QUỸ');
  });

  it('"list quỹ" / "danh sách quỹ" list everyone, "số người chưa đóng" gives the numbers', () => {
    for (const q of ['list quỹ', 'danh sách quỹ', 'ds quỹ', 'liệt kê quỹ']) expect(ask(q)).toContain('SỐ DƯ QUỸ CÁ NHÂN — 4 thành viên');
    for (const q of ['số người chưa đóng', 'bao nhiêu người chưa đóng quỹ', 'có mấy người cần đóng quỹ']) {
      const count = ask(q);
      expect(count).toMatch(/🔴 4\/4 người chưa đóng \(quỹ dưới 50\.000đ\)/);
      expect(count).toContain('người đã đóng');
      expect(count).not.toMatch(/Lê Cường/);
    }
    expect(ask('ai cần đóng quỹ')).toContain('CẠN BALANCE');
  });

  it('unrelated messages are left alone', () => {
    expect(ask('ReactJS là gì')).toBeNull();
  });
});

describe('Zalo: "đã đóng quỹ" waits for the admin to confirm', () => {
  const webhook = require('../../api/zalo-webhook');
  const { paidIntent, confirmIntent, isAdminSender, numbersIn } = require('../../api/_lib/zaloFund');
  const NOW = Date.parse('2026-12-03T03:00:00Z'); // 2026-12 in Vietnam
  const state = () => ({
    version: 4,
    members: [
      { id: 'hung', name: 'Nguyễn Văn Hùng', number: 7 },
      { id: 'nam', name: 'Trần Nam', number: 10 },
      { id: 'an1', name: 'Lê Bình', number: 3 },
      { id: 'an2', name: 'Phạm Bình', number: 4 },
      { id: 'dung', name: 'Đặng Dũng', number: 12, zaloName: 'Cao Minh Quân' },
      { id: 'cho', name: 'Anh Bảy Chọ', number: 14 },
      { id: 'nhan', name: 'Lê Nhân', number: 15 },
      { id: 'ban', name: 'Vũ Tuấn', number: 13, zaloName: 'Bạn' },
    ],
    matches: [], videos: [], venues: [],
    funds: [
      { id: 'old', name: 'Quỹ cũ', startDate: '2025-01-01', status: 'closed', fee: 100000, payments: {}, expenses: [] },
      { id: 'f1', name: 'Quỹ 2026', startDate: '2026-01-01', status: 'open', fee: 100000, payments: { '2026-12': ['nam'] }, expenses: [] },
    ],
  });
  const legacyFund = (s) => s.funds.find((f) => f.id === 'f1');
  // the saved result is in the new deposits model; read it through the same view the bot uses
  const fundOf = (s) => require('../../api/_lib/fundModel').fundView(s);
  const run = async (text, over = {}) => {
    process.env.ZALO_GROUP_CHAT_ID = 'g1';
    process.env.ZALO_BOT_NAME = 'Bot David Truong';
    delete process.env.ZALO_ADMIN_IDS;
    const saved = [];
    const event = {
      event_name: 'message.text.received',
      message: { message_id: 'p' + Math.random(), from: { id: over.id || 'u1', display_name: over.name || 'Hùng', is_bot: false }, chat: { id: over.chatId || 'g1', chat_type: 'GROUP' }, text },
    };
    const out = await webhook.handleEvent(event, {
      dedupe: jest.fn().mockResolvedValue({ allowed: true }), loadState: async () => over.state || state(), saveState: async (x) => { saved.push(x); }, fundLimit: async () => ({ allowed: true }), now: NOW,
    });
    return { out, saved };
  };
  const ADMIN = { name: 'Hoàng Phương', id: 'admin1' };

  it('recognises statements, confirmations and not questions', () => {
    for (const t of ['7 đã đóng quỹ', 'Hùng đóng quỹ rồi', 'tôi đã nộp quỹ', 'tôi đã đóng quỹ gì đó', '10 vừa chuyển quỹ']) expect(paidIntent(t)).toBe(true);
    for (const t of ['Hùng đóng quỹ chưa', 'ai đã đóng quỹ', 'ai đã đóng quỹ?', 'quỹ còn bao nhiêu', 'đóng quỹ bao nhiêu', 'help']) expect(paidIntent(t)).toBe(false);
    expect(confirmIntent('xác nhận 7')).toBe(true);
    expect(confirmIntent('duyệt tất cả')).toBe(true);
    expect(confirmIntent('7 đã đóng quỹ')).toBe(false);
    expect(numbersIn('7 da dong quy thang 12 100k')).toEqual([7]);
  });

  it('only the Zalo user "Hoàng Phương" is the admin (or the ids in ZALO_ADMIN_IDS)', () => {
    delete process.env.ZALO_ADMIN_IDS;
    expect(isAdminSender({ id: 'x', display_name: 'Hoàng Phương' })).toBe(true);
    expect(isAdminSender({ id: 'x', display_name: 'hoang phuong' })).toBe(true);
    expect(isAdminSender({ id: 'x', display_name: 'Hoangphuong' })).toBe(true);
    expect(isAdminSender({ id: 'x', display_name: 'Hoangphuong 2' })).toBe(false);
    expect(isAdminSender({ id: 'x', display_name: 'Hùng' })).toBe(false);
    process.env.ZALO_ADMIN_IDS = 'abc, def';
    expect(isAdminSender({ id: 'def', display_name: 'Ai đó' })).toBe(true);
    expect(isAdminSender({ id: 'x', display_name: 'Hoàng Phương' })).toBe(false);
    delete process.env.ZALO_ADMIN_IDS;
  });

  it('asks for a name or shirt number when the message has none', async () => {
    for (const t of ['@Bot David Truong tôi đã đóng quỹ', '@Bot David Truong đã đóng quỹ rồi nhé', '@Bot David Truong tôi đã đóng quỹ gì đó']) {
      const { out, saved } = await run(t);
      expect(saved).toHaveLength(0);
      expect(out.text).toContain('điền thông tin tên hoặc số áo');
    }
  });

  it('"tôi đã đóng quỹ" without a name uses the sender Zalo name when it matches exactly one member', async () => {
    const s = state(); s.members.find((m) => m.id === 'nam').zaloName = 'Namnam';
    const ok = await run('@Bot David Truong tôi đã đóng quỹ', { state: s, name: 'Namnam' });
    expect(ok.saved).toHaveLength(0); // Nam already paid in the fixture: found through the Zalo name, nothing new to save
    expect(ok.out.text).toContain('Trần Nam');
    expect(ok.out.text).toContain('Đã có trong danh sách đã đóng');
  });

  it('sender Zalo name: waiting for a matching member, asks when no member matches', async () => {
    const s = state(); s.members.find((m) => m.id === 'hung').zaloName = 'Hungpro';
    const ok = await run('@Bot David Truong tôi đã đóng quỹ', { state: s, name: 'hung pro' });
    expect(ok.out.text).toContain('chờ admin');
    expect(fundOf(ok.saved[0]).pending['2026-12']).toEqual(['hung']);
    const none = await run('@Bot David Truong đã đóng quỹ', { state: s, name: 'Ai đó lạ' });
    expect(none.saved).toHaveLength(0);
    expect(none.out.text).toContain('chưa khớp thành viên nào');
  });

  it('asks for the exact name or number when it is not in the member list', async () => {
    for (const t of ['@Bot David Truong 99 đã đóng quỹ', '@Bot David Truong Tùng đã đóng quỹ']) {
      const { out, saved } = await run(t);
      expect(saved).toHaveLength(0);
      expect(out.text).toContain('nhập chính xác');
    }
    const amb = await run('@Bot David Truong Bình đã đóng quỹ');
    expect(amb.saved).toHaveLength(0);
    expect(amb.out.text).toContain('trùng tên');
  });

  it('a member with a correct name or number goes to WAITING, not to the paid list', async () => {
    const { out, saved } = await run('@Bot David Truong 7 đã đóng quỹ');
    expect(out.text).toContain('chờ admin');
    expect(out.text).toContain('Nguyễn Văn Hùng');
    expect(saved).toHaveLength(1);
    const f = fundOf(saved[0]);
    expect(f.pending['2026-12']).toEqual(['hung']);
    expect(f.payments['2026-12']).toEqual(['nam']);
    expect(saved[0].version).toBe(5);
    const byName = await run('@Bot David Truong Nam và 3 đã đóng quỹ');
    expect(byName.out.text).toContain('Đã có trong danh sách đã đóng');
    expect(fundOf(byName.saved[0]).pending['2026-12']).toEqual(['an1']);
  });

  it('also finds the member by the name set in their detail (Zalo name), for payments and for approval', async () => {
    const a = await run('@Bot David Truong cao minh quân đã đóng quỹ');
    expect(fundOf(a.saved[0]).pending['2026-12']).toEqual(['dung']);
    expect(a.out.text).toContain('Đặng Dũng');
    const b = await run('@Bot David Truong Duyệt Cao Minh Quân', { state: a.saved[0], ...ADMIN });
    expect(fundOf(b.saved[0]).payments['2026-12']).toEqual(['nam', 'dung']);
  });

  it('a Zalo name that is a common word ("Bạn") does not match ordinary sentences', async () => {
    const { out, saved } = await run('@Bot David Truong bạn ơi mình đã đóng quỹ rồi');
    expect(saved).toHaveLength(0);
    expect(out.text).toContain('điền thông tin tên hoặc số áo');
  });

  it('everyday words are not names: "duyệt cho 12" must not pick the member called Chọ', async () => {
    const s = state(); legacyFund(s).pending = { '2026-12': ['cho', 'dung'] };
    const { out, saved } = await run('@Bot David Truong duyệt cho 12', { state: s, ...ADMIN });
    expect(fundOf(saved[0]).payments['2026-12']).toEqual(['nam', 'dung']);
    expect(fundOf(saved[0]).pending['2026-12']).toEqual(['cho']);
    expect(out.text).not.toContain('Chọ');
    // the full name still works
    const full = await run('@Bot David Truong duyệt anh bảy chọ', { state: s, ...ADMIN });
    expect(fundOf(full.saved[0]).payments['2026-12']).toEqual(['nam', 'cho']);
  });

  it('command words are not names: "xác nhận 12" does not pick the member called Nhân', async () => {
    const s = state(); legacyFund(s).pending = { '2026-12': ['nhan', 'dung'] };
    const { saved } = await run('@Bot David Truong xác nhận 12', { state: s, ...ADMIN });
    expect(fundOf(saved[0]).pending['2026-12']).toEqual(['nhan']);
    const byName = await run('@Bot David Truong duyệt Nhân', { state: s, ...ADMIN });
    expect(fundOf(byName.saved[0]).payments['2026-12']).toEqual(['nam', 'nhan']);
  });

  it('does not queue someone twice', async () => {
    const s = state(); legacyFund(s).pending = { '2026-12': ['hung'] };
    const { out, saved } = await run('@Bot David Truong 7 đã đóng quỹ', { state: s });
    expect(saved).toHaveLength(0);
    expect(out.text).toContain('Đang chờ admin xác nhận');
  });

  it('only the admin can confirm: everyone waiting, or one person', async () => {
    const s = state(); legacyFund(s).pending = { '2026-12': ['hung', 'an1'] };
    const stranger = await run('@Bot David Truong xác nhận', { state: s });
    expect(stranger.saved).toHaveLength(0);
    expect(stranger.out.text).toContain('Chỉ admin Hoàng Phương');

    const all = await run('@Bot David Truong xác nhận', { state: s, ...ADMIN });
    expect(fundOf(all.saved[0]).payments['2026-12']).toEqual(['nam', 'hung', 'an1']);
    expect(fundOf(all.saved[0]).pending).toEqual({});

    const one = await run('@Bot David Truong xác nhận 7', { state: s, ...ADMIN });
    expect(fundOf(one.saved[0]).payments['2026-12']).toEqual(['nam', 'hung']);
    expect(fundOf(one.saved[0]).pending['2026-12']).toEqual(['an1']);

    const nothing = await run('@Bot David Truong xác nhận', { ...ADMIN });
    expect(nothing.saved).toHaveLength(0);
    expect(nothing.out.text).toContain('không có yêu cầu');
  });

  it('Hoangphuong approves with the keyword xác nhận or duyệt (any case, with or without accents)', async () => {
    const s = state(); legacyFund(s).pending = { '2026-12': ['hung', 'an1', 'an2'] };
    const a = await run('@Bot David Truong Duyệt 7', { state: s, name: 'Hoangphuong' });
    expect(fundOf(a.saved[0]).payments['2026-12']).toEqual(['nam', 'hung']);
    const b = await run('@Bot David Truong duyet 3 đã đóng quỹ rồi', { state: s, name: 'Hoangphuong' });
    expect(fundOf(b.saved[0]).payments['2026-12']).toEqual(['nam', 'an1']);
    const c = await run('@Bot David Truong XÁC NHẬN tất cả', { state: s, name: 'Hoangphuong' });
    expect(fundOf(c.saved[0]).payments['2026-12']).toEqual(['nam', 'hung', 'an1', 'an2']);
    const d = await run('@Bot David Truong duyệt', { state: s, name: 'Hùng' });
    expect(d.saved).toHaveLength(0);
    expect(d.out.text).toContain('Chỉ admin');
  });

  it('when the admin says someone paid it is saved as a payment at once (a member still waits for the admin)', async () => {
    const { out, saved } = await run('@Bot David Truong 7 đã đóng quỹ', { ...ADMIN });
    expect(out.text).toContain('Đã ghi nhận đóng quỹ');
    expect(fundOf(saved[0]).payments['2026-12']).toEqual(['nam', 'hung']);
    expect(saved[0].pending).toHaveLength(0);
    expect(saved[0].deposits.find((d) => d.memberId === 'hung')).toMatchObject({ amount: 100000, at: new Date(NOW).toISOString() });
    const withAmount = await run('@Bot David Truong Hùng đã đóng quỹ 100k', { ...ADMIN });
    expect(withAmount.saved[0].deposits.find((d) => d.memberId === 'hung').amount).toBe(100000);
    const already = await run('@Bot David Truong Nam đã đóng quỹ', { ...ADMIN });
    expect(already.saved).toHaveLength(0);
    // a member's own report is still only a request
    const member = await run('@Bot David Truong 7 đã đóng quỹ');
    expect(member.out.text).toContain('chờ admin');
    expect(member.saved[0].deposits.find((d) => d.memberId === 'hung')).toBeUndefined();
    // the admin saying it settles a request that was waiting
    const settled = await run('@Bot David Truong 7 đã đóng quỹ', { state: member.saved[0], ...ADMIN });
    expect(settled.saved[0].pending).toHaveLength(0);
    expect(settled.saved[0].deposits.filter((d) => d.memberId === 'hung')).toHaveLength(1);
  });

  it('refuses outside the group', async () => {
    const other = await run('@Bot David Truong 7 đã đóng quỹ', { chatId: 'someone-else' });
    expect(other.saved).toHaveLength(0);
    expect(other.out.text).toContain('nhóm chính');
  });

  it('money in a message: 200k, 1,5tr, 2tr5, 200.000đ; never a shirt number, month or year', () => {
    const { amountIn } = require('../../api/_lib/zaloFund');
    expect(['200k', '1,5tr', '2tr5', '500 nghìn', '200.000đ', '200000', '1.000.000 vnd'].map(amountIn)).toEqual([200000, 1500000, 2500000, 500000, 200000, 200000, 1000000]);
    ['7 đóng quỹ', 'tháng 12 năm 2026', '15/12', 'Hùng số 10', '500đ'].forEach((t) => expect(amountIn(t)).toBeNull());
    expect(amountIn('7 đã đóng quỹ tháng 12 300k')).toBe(300000);
  });

  it('a member reports an amount: it waits for the admin with that amount, and the admin confirms it (or changes it)', async () => {
    const reported = await run('@Bot David Truong Hùng đã đóng quỹ 300k');
    expect(reported.out.text).toContain('300.000đ');
    expect(reported.saved[0].deposits.find((d) => d.memberId === 'hung')).toBeUndefined();
    expect(reported.saved[0].pending[0]).toMatchObject({ memberId: 'hung', amount: 300000, month: '2026-12' });
    const ok = await run('@Bot David Truong xác nhận 7', { state: reported.saved[0], ...ADMIN });
    expect(ok.out.text).toContain('300.000đ');
    expect(ok.saved[0].deposits.find((d) => d.memberId === 'hung')).toMatchObject({ amount: 300000, month: '2026-12', at: new Date(NOW).toISOString() });
    expect(ok.saved[0].pending).toHaveLength(0);
    const changed = await run('@Bot David Truong xác nhận 7 250k', { state: reported.saved[0], ...ADMIN });
    expect(changed.saved[0].deposits.find((d) => d.memberId === 'hung').amount).toBe(250000);
    const plain = await run('@Bot David Truong Hùng đã đóng quỹ');
    expect(plain.saved[0].pending[0].amount).toBe(100000); // no amount: the monthly fee
  });

  it('a second payment in a month needs an amount (top-up); without one it is a duplicate', async () => {
    expect((await run('@Bot David Truong Nam đã đóng quỹ')).saved).toHaveLength(0);
    const top = await run('@Bot David Truong Nam đã đóng quỹ thêm 200k');
    expect(top.saved[0].pending[0]).toMatchObject({ memberId: 'nam', amount: 200000 });
  });

  it('only the admin adds money straight to a member: "thêm quỹ 200k cho Hùng"', async () => {
    const denied = await run('@Bot David Truong thêm quỹ 200k cho Hùng');
    expect(denied.saved).toHaveLength(0);
    expect(denied.out.text).toContain('Chỉ admin');
    const added = await run('@Bot David Truong thêm quỹ 200k cho Hùng', ADMIN);
    expect(added.out.text).toContain('Đã thêm 200.000đ');
    expect(added.out.text).toContain('số dư 200.000đ');
    expect(added.saved[0].deposits.find((d) => d.memberId === 'hung')).toMatchObject({ amount: 200000, month: '2026-12', at: new Date(NOW).toISOString() });
    const byNumber = await run('@Bot David Truong nạp quỹ 7 và 3 mỗi người 1,5tr', ADMIN);
    expect(byNumber.saved[0].deposits.filter((d) => d.amount === 1500000).map((d) => d.memberId).sort()).toEqual(['an1', 'hung']);
  });

  it('adding money asks for the amount and the member when they are missing, and settles a waiting request', async () => {
    expect((await run('@Bot David Truong thêm quỹ cho Hùng', ADMIN)).out.text).toContain('số tiền');
    expect((await run('@Bot David Truong thêm quỹ 200k', ADMIN)).out.text).toContain('cho ai');
    expect((await run('@Bot David Truong thêm quỹ 200k cho Zzz', ADMIN)).out.text).toContain('không thấy');
    const waiting = await run('@Bot David Truong Hùng đã đóng quỹ');
    const settled = await run('@Bot David Truong thêm quỹ 100k cho Hùng', { state: waiting.saved[0], ...ADMIN });
    expect(settled.saved[0].pending).toHaveLength(0);
    expect(settled.saved[0].deposits.filter((d) => d.memberId === 'hung')).toHaveLength(1);
  });

  it('the id command replies with the sender Zalo id', async () => {
    const { out, saved } = await run('@Bot David Truong id', { id: 'u9' });
    expect(saved).toHaveLength(0);
    expect(out.text).toContain('Zalo ID: u9');
  });

  it('the same question a 3rd time gets the cheeky answer, per person and per question', async () => {
    const ask = (text, over = {}) => run(text, over);
    expect((await ask('@Bot David Truong lịch hẹn')).out.text).not.toContain('Hơi bị phiền');
    expect((await ask('@Bot David Truong lịch hẹn')).out.text).not.toContain('Hơi bị phiền');
    const third = (await ask('@Bot David Truong lịch hẹn')).out;
    expect(third.text).toBe('Hơi bị phiền rồi đó bờ rô!!!');
    expect(third.photo).toBe('/bo-ro.jpg');
    expect((await ask('@Bot David Truong LỊCH HẸN')).out.text).toBe('Hơi bị phiền rồi đó bờ rô!!!'); // same question, other spelling
    expect((await ask('@Bot David Truong lịch hẹn', { id: 'other', name: 'Nam' })).out.text).not.toContain('Hơi bị phiền'); // another person
    expect((await ask('@Bot David Truong website')).out.text).not.toContain('Hơi bị phiền'); // another question
  });

  it('payment and approval messages are never teased', async () => {
    for (let i = 0; i < 4; i += 1) {
      const { out } = await run('@Bot David Truong 7 đã đóng quỹ');
      expect(out.text).not.toContain('Hơi bị phiền');
    }
  });

  it('still answers questions as before', async () => {
    const { out, saved } = await run('@Bot David Truong Hùng đóng quỹ chưa');
    expect(saved).toHaveLength(0);
    expect(out.text).toBeTruthy();
  });
});

describe('the cheeky repeat answer is sent with its picture', () => {
  const webhook = require('../../api/zalo-webhook');
  const env = process.env;
  beforeEach(() => {
    process.env = { ...env, ZALO_BOT_TOKEN: 'T', ZALO_BOT_NAME: 'Bot David Truong', ZALO_SITE_URL: 'https://site.test/', ZALO_WEBHOOK_SECRET: 'secret-secret-1' };
    resetMemoryRateLimit();
  });
  afterEach(() => { process.env = env; jest.restoreAllMocks(); });

  const post = async (text, fetchMock) => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = fetchMock;
    try {
      const res = { statusCode: 0, setHeader() {}, end() {} };
      await webhook({ method: 'POST', headers: { 'x-bot-api-secret-token': 'secret-secret-1' }, body: { event_name: 'message.text.received', message: { message_id: 'x' + Math.random(), from: { id: 'u1', display_name: 'An', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text } } }, res);
    } finally { globalThis.fetch = realFetch; }
  };

  it('3rd identical question within the window: photo + caption; the first two are plain text', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true });
    for (let i = 0; i < 3; i += 1) await post('@Bot David Truong website', fetchMock);
    const urls = fetchMock.mock.calls.map((c) => c[0]);
    expect(urls[0]).toContain('/sendMessage');
    expect(urls[1]).toContain('/sendMessage');
    expect(urls[2]).toContain('/sendPhoto');
    const body = JSON.parse(fetchMock.mock.calls[2][1].body);
    expect(body.photo).toBe('https://site.test/bo-ro.jpg');
    expect(body.caption).toBe('Hơi bị phiền rồi đó bờ rô!!!');
    expect(body.chat_id).toBe('g1');
  });

  it('falls back to the text alone when the picture cannot be sent', async () => {
    const fetchMock = jest.fn().mockImplementation((url) => Promise.resolve({ ok: !String(url).includes('sendPhoto') }));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    for (let i = 0; i < 3; i += 1) await post('@Bot David Truong website', fetchMock);
    const last = fetchMock.mock.calls.slice(-1)[0];
    expect(String(last[0])).toContain('/sendMessage');
    expect(JSON.parse(last[1].body).text).toBe('Hơi bị phiền rồi đó bờ rô!!!');
  });
});

describe('Zalo: "Tạo lịch hẹn ..." creates a match', () => {
  const webhook = require('../../api/zalo-webhook');
  const { scheduleIntent, dateIn, timeIn } = require('../../api/_lib/zaloSchedule');
  const NOW = Date.parse('2026-12-07T03:00:00Z'); // Monday 2026-12-07, 10:00 in Vietnam
  const state = () => ({
    version: 7, members: [], funds: [], videos: [],
    venues: [{ id: 'gmi9wdfh', name: 'Sports Club', address: 'Nguyễn Văn Quỳ', mapUrl: 'https://maps.example/sc' }],
    matches: [{ id: 'old', date: '2026-12-10T19:00', location: 'D7 Sports Park', venueId: 'd7-sports-park', note: '', score: '', teams: [] }],
  });
  const run = async (text, over = {}) => {
    process.env.ZALO_GROUP_CHAT_ID = 'g1';
    process.env.ZALO_BOT_NAME = 'Bot David Truong';
    delete process.env.ZALO_ADMIN_IDS;
    const saved = [];
    const event = {
      event_name: 'message.text.received',
      message: { message_id: 'm' + Math.random(), from: { id: 'u1', display_name: over.name || 'Hoangphuong', is_bot: false }, chat: { id: over.chatId || 'g1', chat_type: 'GROUP' }, text },
    };
    const out = await webhook.handleEvent(event, {
      dedupe: jest.fn().mockResolvedValue({ allowed: true }), loadState: async () => state(), saveState: async (x) => { saved.push(x); },
      fundLimit: async () => ({ allowed: true }), repeat: async () => ({ allowed: true }), now: NOW, randomId: () => 'newmatch1',
    });
    return { out, saved };
  };

  it('recognises the request but not a question', () => {
    expect(scheduleIntent('Tạo lịch hẹn sân Sports club vào ngày 9/12/2026 lúc 18 giờ đi')).toBe(true);
    expect(scheduleIntent('tạo lịch đá')).toBe(true);
    expect(scheduleIntent('lịch hẹn')).toBe(false);
    expect(scheduleIntent('có tạo lịch hẹn không?')).toBe(false);
  });

  it('reads dates and times', () => {
    expect(dateIn('ngay 9/12/2026', NOW)).toEqual({ y: 2026, mo: 12, d: 9 });
    expect(dateIn('9-12-26', NOW)).toEqual({ y: 2026, mo: 12, d: 9 });
    expect(dateIn('ngay 9 thang 12', NOW)).toEqual({ y: 2026, mo: 12, d: 9 });
    expect(dateIn('ngay 3/12', NOW)).toEqual({ y: 2027, mo: 12 === 12 ? 12 : 12, d: 3 }); // already past this year: next year
    expect(dateIn('ngay mai', NOW)).toEqual({ y: 2026, mo: 12, d: 8 });
    expect(dateIn('thu 7', NOW)).toEqual({ y: 2026, mo: 12, d: 12 });
    expect(dateIn('chu nhat', NOW)).toEqual({ y: 2026, mo: 12, d: 13 });
    expect(dateIn('ngay 31/2/2026', NOW).invalid).toBeTruthy();
    expect(timeIn('luc 18 gio')).toEqual({ h: 18, mi: 0 });
    expect(timeIn('luc 18h30')).toEqual({ h: 18, mi: 30 });
    expect(timeIn('luc 18:45')).toEqual({ h: 18, mi: 45 });
    expect(timeIn('6 gio toi')).toEqual({ h: 18, mi: 0 });
    expect(timeIn('6h sang')).toEqual({ h: 6, mi: 0 });
    expect(timeIn('25 gio').invalid).toBeTruthy();
  });

  it('the admin creates the match from the example message and the bot answers with what was created', async () => {
    const { out, saved } = await run('@Bot David Truong Tạo lịch hẹn sân Sports club vào ngày 9/12/2026 lúc 18 giờ đi');
    expect(saved).toHaveLength(1);
    expect(saved[0].version).toBe(8);
    const created = saved[0].matches.find((m) => m.id === 'newmatch1');
    expect(created).toMatchObject({ date: '2026-12-09T18:00', location: 'Sports Club', address: 'Nguyễn Văn Quỳ', mapUrl: 'https://maps.example/sc', venueId: 'gmi9wdfh', teams: [] });
    expect(saved[0].matches).toHaveLength(2);
    expect(out.text).toContain('ĐÃ TẠO LỊCH HẸN');
    expect(out.text).toContain('09/12/2026');
    expect(out.text).toContain('18:00');
    expect(out.text).toContain('Sports Club');
  });

  it('finds the built-in pitches too', async () => {
    const { saved } = await run('@Bot David Truong tạo lịch sân hoàng kim ngày mai lúc 19h30');
    expect(saved[0].matches.find((m) => m.id === 'newmatch1')).toMatchObject({ date: '2026-12-08T19:30', venueId: 'hoang-kim' });
  });

  it('asks for what is missing or wrong and creates nothing', async () => {
    const cases = [
      ['@Bot David Truong tạo lịch hẹn sân Không Có ngày 9/12/2026 lúc 18 giờ', 'chưa tìm thấy sân'],
      ['@Bot David Truong tạo lịch hẹn sân Sports club lúc 18 giờ', 'ghi thêm ngày'],
      ['@Bot David Truong tạo lịch hẹn sân Sports club ngày 9/12/2026', 'ghi thêm giờ'],
      ['@Bot David Truong tạo lịch hẹn sân Sports club ngày 1/12/2026 lúc 18 giờ', 'đã qua'],
      ['@Bot David Truong tạo lịch hẹn sân D7 ngày 10/12/2026 lúc 19 giờ', 'Đã có lịch hẹn này'],
    ];
    for (const [text, expected] of cases) {
      const { out, saved } = await run(text);
      expect(saved).toHaveLength(0);
      expect(out.text).toContain(expected);
    }
  });

  it('only the admin, only in the main group', async () => {
    const stranger = await run('@Bot David Truong tạo lịch hẹn sân Sports club ngày 9/12/2026 lúc 18 giờ', { name: 'Hùng' });
    expect(stranger.saved).toHaveLength(0);
    expect(stranger.out.text).toContain('Chỉ admin');
    const other = await run('@Bot David Truong tạo lịch hẹn sân Sports club ngày 9/12/2026 lúc 18 giờ', { chatId: 'else' });
    expect(other.saved).toHaveLength(0);
    expect(other.out.text).toContain('nhóm chính');
  });
});

describe('Zalo: "giá vàng hôm nay"', () => {
  const { goldIntent, goldReply } = require('../../api/_lib/zaloGold');
  const payload = {
    success: true, date: '2026-12-08', time: '11:00',
    prices: {
      XAUUSD: { buy: 3785.29, sell: 3785.92, change_sell: -0.1 },
      SJL1L10: { buy: 132500000, sell: 136500000, change_sell: -500000 },
      DOHCML: { buy: 133000000, sell: 137000000, change_sell: 0 },
    },
  };
  const fakeFetch = (data, ok = true) => jest.fn().mockResolvedValue({ ok, json: async () => data });

  it('recognises price questions only', () => {
    expect(goldIntent('giá vàng hôm nay')).toBe(true);
    expect(goldIntent('Gia vang SJC bao nhiêu')).toBe(true);
    expect(goldIntent('vàng hôm nay')).toBe(true);
    expect(goldIntent('tôi đã đóng quỹ')).toBe(false);
    expect(goldIntent('lịch đá hôm nay')).toBe(false);
  });

  it('formats the prices', () => {
    const text = goldReply(payload);
    expect(text).toContain('SJC: mua 132,50 tr – bán 136,50 tr ▼0,50 tr');
    expect(text).toContain('DOJI: mua 133,00 tr – bán 137,00 tr');
    expect(text).toContain('3,785.92 USD/oz');
    expect(text).toContain('08/12/2026 11:00');
  });

  it('the bot answers through the webhook, and survives a failing source', async () => {
    const send = async (fetchImpl, now) => webhook.handleEvent(evt('@Bot David Truong giá vàng hôm nay', { message_id: 'g' + now }), { dedupe: fresh(), repeat: async () => ({ allowed: true }), fetchImpl, now });
    const ok = await send(fakeFetch(payload), 1e13);
    expect(ok.text).toContain('GIÁ VÀNG HÔM NAY');
    const bad = await send(fakeFetch({}, false), 2e13); // beyond the 60 s cache
    expect(bad.text).toContain('chưa lấy được giá vàng');
  });
});

describe('Zalo: "img <keyword>" sends a random Unsplash photo', () => {
  const { imageKeyword, imageAnswer } = require('../../api/_lib/zaloImage');
  const results = [1, 2, 3].map((n) => ({
    urls: { regular: `https://images.unsplash.com/photo-${n}` },
    user: { name: `Tác giả ${n}` },
    links: { html: `https://unsplash.com/photos/${n}`, download_location: `https://api.unsplash.com/photos/${n}/download` },
  }));
  const fetchOk = () => jest.fn(async (url) => ({ ok: true, json: async () => (String(url).includes('/search/photos') ? { results } : {}) }));

  it('only "img ..." is a command', () => {
    expect(imageKeyword('img con mèo')).toBe('con mèo');
    expect(imageKeyword('IMG: sân bóng')).toBe('sân bóng');
    expect(imageKeyword('img')).toBe('');
    expect(imageKeyword('image of a cat')).toBe('of a cat');
    expect(imageKeyword('ảnh đẹp quá')).toBeNull();
    expect(imageKeyword('imgur link')).toBeNull();
  });

  it('picks one photo from the results (caption: the keyword only) and counts the download', async () => {
    const fetchImpl = fetchOk();
    const out = await imageAnswer('sân bóng', { key: 'K', fetchImpl, random: () => 0.5 });
    expect(out.photo).toBe('https://images.unsplash.com/photo-2');
    expect(out.text).toBe('📷 sân bóng');
    expect(fetchImpl.mock.calls[0][0]).toContain('query=s%C3%A2n%20b%C3%B3ng');
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe('Client-ID K');
    expect(fetchImpl.mock.calls[1][0]).toBe('https://api.unsplash.com/photos/2/download');
  });

  it('no key, no keyword, no result and a failing API are all answered in words', async () => {
    expect((await imageAnswer('mèo', { key: '' })).text).toContain('UNSPLASH_ACCESS_KEY');
    expect((await imageAnswer('', { key: 'K' })).text).toContain('từ khóa');
    const none = jest.fn(async () => ({ ok: true, json: async () => ({ results: [] }) }));
    expect((await imageAnswer('zzzz', { key: 'K', fetchImpl: none })).text).toContain('không tìm thấy');
    const bad = jest.fn(async () => ({ ok: false, status: 403 }));
    expect((await imageAnswer('mèo', { key: 'K', fetchImpl: bad })).text).toContain('chưa được');
  });

  it('works through the webhook and is rate limited', async () => {
    const send = (limit) => webhook.handleEvent(evt('@Bot David Truong img con mèo', { message_id: 'i' + Math.random() }), { dedupe: fresh(), repeat: async () => ({ allowed: true }), imageLimit: async () => ({ allowed: limit }), unsplashKey: 'K', fetchImpl: fetchOk(), random: () => 0 });
    const ok = await send(true);
    expect(ok.photo).toBe('https://images.unsplash.com/photo-1');
    expect((await send(false)).text).toContain('nhiều quá');
  });
});

describe('Zalo: everyone\'s personal fund balance', () => {
  const { dataReply } = require('../../api/_lib/zaloData');
  const NOW = Date.parse('2026-12-10T03:00:00Z');
  const state = () => ({
    version: 1, venues: [], videos: [],
    members: [{ id: 'a', name: 'An', number: 1 }, { id: 'b', name: 'Bình', number: 2 }, { id: 'c', name: 'Chi', number: 3 }, { id: 'd', name: 'Dũng', number: 4 }],
    funds: [{ id: 'f', name: 'Quỹ 2026', startDate: '2026-11-01', status: 'open', fee: 100000, payments: { '2026-11': ['a', 'b', 'c'], '2026-12': ['a'] }, expenses: [] }],
    // 300.000đ split between a, b, d: 100.000đ each
    matches: [{ id: 'm1', date: '2026-11-20T19:00', location: 'Sân A', score: '', teams: [], attendees: ['a', 'b', 'd'], costs: [{ id: 'x', label: 'Thuê sân', amount: 300000 }] }],
  });
  const ask = (text, st = state(), extra = {}) => dataReply(text, st, { now: NOW, websiteUrl: 'https://site.example', ...extra });

  it('lists every member with the balance: paid minus the share of the matches played', () => {
    const out = ask('list số dư tiền quỹ của tất cả thành viên');
    expect(out).toContain('SỐ DƯ QUỸ CÁ NHÂN');
    expect(out).toContain('4 thành viên');
    expect(out).toContain('1. An: 100.000đ'); // paid 200.000, spent 100.000
    expect(out).toContain('2. Chi: 100.000đ'); // paid 100.000, played nothing
    expect(out).toContain('3. Bình: 0đ'); // paid 100.000, spent 100.000
    expect(out).toContain('4. Dũng: 🔴 -100.000đ'); // paid nothing, spent 100.000
    expect(out).toContain('Tổng số dư: 100.000đ · 1 người đang âm');
  });

  it('understands other wordings, but "ai cạn balance" is still the low-balance list', () => {
    expect(ask('số dư quỹ cả nhóm')).toContain('SỐ DƯ QUỸ CÁ NHÂN');
    expect(ask('danh sách balance mọi người')).toContain('SỐ DƯ QUỸ CÁ NHÂN');
    expect(ask('ai cạn balance')).toContain('CẠN BALANCE');
  });

  it('a long group fits one message and says how many are left out', () => {
    const st = state();
    st.members = Array.from({ length: 120 }, (_, i) => ({ id: `m${i}`, name: `Thành viên số ${i + 1}`, number: i + 1 }));
    const out = ask('số dư tiền quỹ của tất cả thành viên', st);
    expect(out.length).toBeLessThan(1900);
    expect(out).toMatch(/…và \d+ người nữa — xem đủ ở https:\/\/site\.example/);
  });
});

describe('Zalo: "nhắc Hùng đóng quỹ" teases one member with a GIF', () => {
  const NOW = Date.parse('2026-12-10T03:00:00Z');
  const state = () => ({
    version: 3, venues: [], videos: [], matches: [],
    members: [
      { id: 'h', name: 'Nguyễn Hùng', number: 7, zaloName: 'Hùng Béo' },
      { id: 'b', name: 'Trần Bảo', number: 9 },
      { id: 'l', name: 'Lê Tuấn', number: 10 },
      { id: 'p', name: 'Phạm Tuấn', number: 11 },
    ],
    funds: [{ id: 'f', name: 'Quỹ 2026', startDate: '2026-11-01', status: 'open', fee: 100000, payments: { '2026-12': ['b'] }, pending: { '2026-12': ['l'] }, expenses: [] }],
  });
  const giphy = async () => ({ ok: true, json: async () => ({ data: { url: 'https://giphy.com/gifs/x', images: { downsized: { url: 'https://media1.giphy.com/media/x/giphy.gif' } } } }) });
  const run = async (text, over = {}) => {
    process.env.ZALO_GROUP_CHAT_ID = 'g1';
    process.env.ZALO_BOT_NAME = 'Bot David Truong';
    const saved = [];
    const event = { event_name: 'message.text.received', message: { message_id: `n${Math.random()}`, from: { id: 'u9', display_name: 'Người Khác', is_bot: false }, chat: { id: over.chatId || 'g1', chat_type: 'GROUP' }, text } };
    const out = await webhook.handleEvent(event, {
      dedupe: fresh(), repeat: async () => ({ allowed: true }), loadState: async () => over.state || state(), saveState: async (x) => { saved.push(x); },
      nudgeLimit: over.nudgeLimit || (async () => ({ allowed: true })), fundLimit: async () => ({ allowed: true }),
      fetchImpl: over.fetchImpl || giphy, giphyKey: over.giphyKey === undefined ? 'KEY' : over.giphyKey, rand: () => 0.3, now: NOW,
    });
    return { out, saved };
  };

  it('intent: only a request to chase someone, never a question or a payment', () => {
    const { nudgeIntent } = require('../../api/_lib/zaloNudge');
    ['nhắc Hùng đóng quỹ', 'đòi quỹ Hùng đi', 'réo 7 đóng quỹ', 'nhắc nhở Hùng đóng quỹ nha'].forEach((q) => expect(nudgeIntent(q)).toBe(true));
    ['Hùng đóng quỹ chưa?', 'Hùng đã đóng quỹ', 'xác nhận Hùng', 'nhắc tôi đi đá', 'ai nhắc đóng quỹ?'].forEach((q) => expect(nudgeIntent(q)).toBe(false));
  });

  it('teases the member (named by name or shirt number) with the fee, the month and a GIF; nothing is saved', async () => {
    const { out, saved } = await run('@Bot David Truong nhắc Hùng đóng quỹ');
    expect(out.text).toContain('@Hùng Béo');
    expect(out.text).toContain('100.000đ');
    expect(out.photo).toBe('https://media1.giphy.com/media/x/giphy.gif');
    expect(out.fallback).toBe(out.text);
    expect(saved).toHaveLength(0);
    const byNumber = await run('@Bot David Truong nhắc số 7 đóng quỹ đi');
    expect(byNumber.out.text).toContain('@Hùng Béo');
  });

  it('without a GIF the "bờ rô" picture is used', async () => {
    const { out } = await run('@Bot David Truong nhắc Hùng đóng quỹ', { giphyKey: '' });
    expect(out.photo).toBe('/bo-ro.jpg');
    expect(out.text).toContain('Hùng');
  });

  it('someone who paid or waits for the admin is not chased', async () => {
    expect((await run('@Bot David Truong nhắc Bảo đóng quỹ')).out.text).toContain('còn 100.000đ trong quỹ');
    const waiting = (await run('@Bot David Truong nhắc Lê Tuấn đóng quỹ')).out;
    expect(waiting.text).toContain('chờ admin duyệt');
    expect(waiting.photo).toBeUndefined();
  });

  it('asks who when the name is missing, unknown, shared or several', async () => {
    expect((await run('@Bot David Truong nhắc đóng quỹ')).out.text).toContain('nhắc ai');
    expect((await run('@Bot David Truong nhắc Zzz đóng quỹ')).out.text).toContain('không thấy');
    expect((await run('@Bot David Truong nhắc Tuấn đóng quỹ')).out.text).toContain('trùng tên');
    expect((await run('@Bot David Truong nhắc Hùng và Bảo đóng quỹ')).out.text).toContain('từng người một');
  });

  it('the same member is teased once per 10 minutes, and only in the group', async () => {
    const slow = await run('@Bot David Truong nhắc Hùng đóng quỹ', { nudgeLimit: async () => ({ allowed: false }) });
    expect(slow.out.text).toContain('cho người ta thở');
    expect(slow.out.photo).toBeUndefined();
    const dm = await run('@Bot David Truong nhắc Hùng đóng quỹ', { chatId: 'other' });
    expect(dm.out.text).toContain('nhóm chính');
  });
});

describe('low-fund sticker after a fund question', () => {
  const { lowFundSticker, pickSticker, STICKERS } = require('../../api/_lib/zaloData');
  const state = {
    members: [{ id: 'a', name: 'Nguyễn Hùng' }, { id: 'b', name: 'Trần Bình' }],
    deposits: [{ id: 'd1', memberId: 'a', amount: 200000, month: '2026-11' }, { id: 'd2', memberId: 'b', amount: 40000, month: '2026-11' }],
    matches: [],
  };

  it('picks one id of the set at random, none for an unknown key', () => {
    const saved = STICKERS.lowFund;
    STICKERS.lowFund = ['x1', 'x2', 'x3'];
    try {
      expect(pickSticker('lowFund', () => 0)).toBe('x1');
      expect(pickSticker('lowFund', () => 0.5)).toBe('x2');
      expect(pickSticker('lowFund', () => 0.99)).toBe('x3');
    } finally { STICKERS.lowFund = saved; }
    expect(pickSticker('nope')).toBe('');
  });

  it('sends the sticker when the member asked about is under 50k', () => {
    expect(STICKERS.lowFund).toContain(lowFundSticker('Bình còn quỹ bao nhiêu', state));
    expect(STICKERS.lowFund).toContain(lowFundSticker('Bình đóng quỹ chưa', state));
    expect(STICKERS.lowFund).toContain(lowFundSticker('quỹ của tôi còn bao nhiêu', state, 'Trần Bình'));
  });

  it('the other sticker for 50k and up, none for questions that are not about the fund', () => {
    expect(STICKERS.okFund).toContain(lowFundSticker('Hùng còn quỹ bao nhiêu', state));
    expect(lowFundSticker('Bình ghi bao nhiêu bàn', state)).toBe('');
  });
});

describe('insult sticker', () => {
  const webhook = require('../../api/zalo-webhook');
  const { STICKERS } = require('../../api/_lib/zaloData');
  const env = process.env;
  beforeEach(() => { process.env = { ...env, ZALO_BOT_NAME: 'Bot David Truong' }; resetMemoryRateLimit(); });
  afterEach(() => { process.env = env; });
  const event = (text) => ({ event_name: 'message.text.received', message: { message_id: 'x' + Math.random(), from: { id: 'u1', display_name: 'An', is_bot: false }, chat: { id: 'g1', chat_type: 'GROUP' }, text } });
  const deps = { loadState: async () => ({ members: [], matches: [], deposits: [] }), repeat: async () => ({ allowed: true }) };

  it('"bot ngu" and cursing get the insult sticker after the answer', async () => {
    for (const text of ['@Bot David Truong bot ngu quá', '@Bot David Truong dm']) {
      const action = await webhook.handleEvent(event(text), deps);
      expect(action.text).toBeTruthy();
      expect(STICKERS.insult).toContain(action.sticker);
    }
  });

  it('a normal question has no sticker', async () => {
    const action = await webhook.handleEvent(event('@Bot David Truong website'), deps);
    expect(action.sticker).toBeUndefined();
  });
});

describe('everyday "cho" does not match member "A 7 Chọ"', () => {
  const { dataReply, memberPhoto } = require('../../api/_lib/zaloData');
  const state = {
    members: [
      { id: 'c7', name: 'A 7 Chọ', number: 7, goals: 5 },
      { id: 'h1', name: 'Nguyễn Hùng', number: 10, goals: 8 },
    ],
    matches: [],
    funds: [],
  };

  it('ignores "cho" in ordinary questions, while still matching full name "A 7 Chọ"', () => {
    expect(dataReply('xếp hạng cho cả đội', state)).toBeNull();
    expect(dataReply('thông tin cho mình biết', state)).toBeNull();
    expect(dataReply('thông tin cho mình biết lịch đá', state)).not.toContain('A 7 Chọ');
    expect(memberPhoto('thông tin cho mình biết', state)).toBe('');
    expect(dataReply('A 7 Chọ ghi bao nhiêu bàn', state)).toContain('A 7 Chọ');
    expect(memberPhoto('thông tin A 7 Chọ', state)).toBe('/api/member-card?m=c7');
  });
});
