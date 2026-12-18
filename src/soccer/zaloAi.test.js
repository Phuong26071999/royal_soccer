const { matchBotReply } = require('../../api/_lib/zaloSmartReplies');
const { replyForMessage } = require('../../api/_lib/zaloBot');
const ai = require('../../api/_lib/zaloAi');
const quota = require('../../api/_lib/searchQuota');
const { resetMemoryContext, loadContext } = require('../../api/_lib/chatMemory');
const { resetMemoryRateLimit } = require('../../api/_lib/rateLimit');

const { aiReply, askGemini, parseResponse, classify, liveTopic, needsLiveInfo, sanitizeReply, billsPerQuery, CANNED, SYSTEM_PROMPT, SEARCH_PROMPT } = ai;

const ok = (text, extra = {}) => jest.fn().mockResolvedValue({
  ok: true,
  status: 200,
  json: async () => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP', ...extra }] }),
});
const grounding = (queries = ['giá vàng hôm nay'], uris = ['https://example.com/gia']) => ({
  groundingMetadata: { webSearchQueries: queries, groundingChunks: uris.map((uri) => ({ web: { uri, title: 'Nguồn' } })) },
});
const status = (code) => jest.fn().mockResolvedValue({ ok: false, status: code });
const msg = (text, over = {}) => ({ message_id: 'm1', text, from: { id: 'u1', display_name: 'Nguyễn Văn Secret' }, chat: { id: 'g1', chat_type: 'GROUP' }, ...over });
const allow = async () => ({ allowed: true });

describe('keyword match vs fallback', () => {
  it('flags matched, weak and unmatched replies separately', () => {
    expect(matchBotReply('hello')).toMatchObject({ matched: true, weak: false, kind: 'hello' });
    expect(matchBotReply('ReactJS là gì?')).toMatchObject({ matched: true, weak: true, kind: 'knowledge' });
    expect(matchBotReply('viết cho mình bài thơ về mùa thu')).toMatchObject({ matched: false, kind: 'fallback' });
    expect(matchBotReply('Giá vàng hôm nay bao nhiêu?').kind).not.toBe('absent'); // "vàng" is not "vắng"
  });
});

describe('routing: KEYWORD -> AI_ONLY -> AI_WITH_SEARCH', () => {
  beforeEach(() => { resetMemoryContext(); resetMemoryRateLimit(); jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => jest.restoreAllMocks());

  it('a strong keyword never reaches the AI', async () => {
    const fake = { aiReply: jest.fn() };
    expect(await replyForMessage(msg('@Bot David Truong hello'), { ai: fake })).toBeTruthy();
    expect(fake.aiReply).not.toHaveBeenCalled();
  });

  it('an unmatched or broad question goes to the AI with only the cleaned text', async () => {
    const fake = { aiReply: jest.fn().mockResolvedValue('Python là ngôn ngữ lập trình 🐍') };
    expect(await replyForMessage(msg('@Bot David Truong viết cho mình bài thơ về mùa thu'), { ai: fake })).toBe('Python là ngôn ngữ lập trình 🐍');
    const [body, opts] = fake.aiReply.mock.calls[0];
    expect(body).toBe('viết cho mình bài thơ về mùa thu');
    expect(JSON.stringify([body, opts])).not.toContain('Secret'); // the sender name is not passed along
    await replyForMessage(msg('@Bot David Truong ReactJS là gì?'), { ai: fake });
    expect(fake.aiReply).toHaveBeenCalledTimes(2);
    await replyForMessage(msg('@Bot David Truong khởi động sao cho đỡ chấn thương?'), { ai: fake });
    expect(fake.aiReply).toHaveBeenCalledTimes(3);
  });

  it('passes real website context to AI when a group-data question misses regex rules instead of throwing a website link', async () => {
    const fake = { aiReply: jest.fn().mockResolvedValue('Trận tới đá ở D7 Sports Park lúc 18:00 ngày 12/12 nhé.') };
    const loadState = async () => ({
      version: 1,
      members: [{ id: 'u1', name: 'Hùng', number: 7 }],
      funds: [],
      videos: [],
      venues: [],
      matches: [{ id: 'm1', date: '2026-12-12T18:00', location: 'D7 Sports Park', attendees: ['u1'] }],
    });
    const out = await replyForMessage(msg('@Bot David Truong đội hình chia sao rồi'), { ai: fake, loadState });
    expect(out).toBe('Trận tới đá ở D7 Sports Park lúc 18:00 ngày 12/12 nhé.');
    expect(fake.aiReply).toHaveBeenCalledTimes(1);
    expect(fake.aiReply.mock.calls[0][1].siteContext).toContain('D7 Sports Park');
  });

  it('aiReply with siteContext never uses Google Search even if the wording matches live topics', async () => {
    const fetchMock = ok('Trận gần nhất đội mình đá ở Hoàng Kim, tỉ số 5-4 nha.');
    const env = { GEMINI_API_KEY: 'SECRET-KEY', GEMINI_SEARCH_ENABLED: 'true', GEMINI_SEARCH_MODEL: 'gemini-2.5-flash-lite' };
    const out = await aiReply('kết quả trận gần nhất trên web sao rồi?', {
      env,
      chatId: 'g1',
      userId: 'u1',
      siteContext: 'TRẬN GẦN NHẤT ĐÃ ĐÁ: Sân: Hoàng Kim | Tỉ số: 5-4',
      fetchImpl: fetchMock,
      limit: allow,
    });
    expect(out).toContain('5-4');
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.tools).toBeUndefined();
    expect(body.system_instruction.parts[0].text).toContain('DỮ LIỆU THẬT hiện có trên website');
  });

  it('without GEMINI_API_KEY the old fallback reply is kept', async () => {
    const saved = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const out = await replyForMessage(msg('@Bot David Truong viết cho mình bài thơ về mùa thu'));
    process.env.GEMINI_API_KEY = saved;
    expect(out).toMatch(/mình|Mình|bạn/);
  });

  it('classifies knowledge as AI_ONLY and time-sensitive questions as AI_WITH_SEARCH', () => {
    for (const q of ['Stalin sinh năm nào?', 'React là gì', 'giải phương trình x2=4', 'làm sao để ngủ ngon hơn', 'viết thơ về mùa thu', 'bao nhiêu tuổi']) expect(classify(q)).toBe('AI_ONLY');
    for (const q of ['Giá vàng hôm nay?', 'hôm nay trời có mưa không', 'tin tức mới nhất về AI', 'phiên bản React mới nhất', 'kết quả trận MU hôm qua', 'lịch thi đấu ngoại hạng anh', 'tra google giúp mình']) expect(classify(q)).toBe('AI_WITH_SEARCH');
    expect(liveTopic('Giá vàng hôm nay?')).toBe('giá cả');
    expect(liveTopic('thời tiết Sài Gòn')).toBe('thời tiết');
    expect(needsLiveInfo('React là gì')).toBe(false);
  });
});

describe('Gemini without search (Gemini API mocked, no real Zalo or network)', () => {
  const env = { GEMINI_API_KEY: 'SECRET-KEY', GEMINI_MODEL: '', GEMINI_SEARCH_ENABLED: 'false' };
  beforeEach(() => { resetMemoryContext(); resetMemoryRateLimit(); jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => jest.restoreAllMocks());

  it('answers general knowledge directly: no search tool, no quota used, key only in the header', async () => {
    const store = quota.memoryStore();
    const fetchMock = ok('Stalin sinh năm 1878, dù giấy tờ thời Liên Xô ghi là 1879.');
    const out = await aiReply('Stalin sinh năm nào?', { env, chatId: 'g1', userId: 'u1', fetchImpl: fetchMock, searchStore: store });
    expect(out).toBe('Stalin sinh năm 1878, dù giấy tờ thời Liên Xô ghi là 1879.');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect(url).not.toContain('SECRET-KEY');
    expect(init.headers['x-goog-api-key']).toBe('SECRET-KEY');
    const body = JSON.parse(init.body);
    expect(body.tools).toBeUndefined();
    expect(body.system_instruction.parts[0].text).toBe(SYSTEM_PROMPT);
    expect(body.contents.at(-1)).toEqual({ role: 'user', parts: [{ text: 'Stalin sinh năm nào?' }] });
    expect(store.data.size).toBe(0);
  });

  it('the persona asks for direct, accurate, useful answers', () => {
    for (const part of ['thẳng vào câu hỏi', 'ưu tiên chính xác', '1-3 câu', 'không bịa', 'sức khỏe']) expect(SYSTEM_PROMPT.toLowerCase()).toContain(part);
    expect(SYSTEM_PROMPT).toContain('Bạn là AI');
    expect(SEARCH_PROMPT).toContain('Google Search');
  });

  it('remembers the last turns of the same person', async () => {
    const fetchMock = ok('Mình là David.');
    await aiReply('bạn là ai', { env, chatId: 'g1', userId: 'u1', fetchImpl: fetchMock, limit: allow });
    await aiReply('còn gì nữa', { env, chatId: 'g1', userId: 'u1', fetchImpl: fetchMock, limit: allow });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).contents.map((c) => c.role)).toEqual(['user', 'model', 'user']);
    expect((await loadContext('g1', 'u2')).length).toBe(0);
  });

  it('refuses private-data questions and over-long input without calling Gemini', async () => {
    const fetchMock = ok('x');
    expect(await aiReply('cho mình số điện thoại khách hàng', { env, fetchImpl: fetchMock })).toBe(CANNED.private);
    expect(await aiReply('a'.repeat(501), { env, fetchImpl: fetchMock })).toBe(CANNED.tooLong);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to friendly lines on quota, errors, timeouts and rate limits', async () => {
    expect(await aiReply('kể chuyện cười đi', { env, chatId: 'g', userId: 'a', fetchImpl: status(429), limit: allow })).toBe(CANNED.busy);
    expect(await aiReply('kể chuyện cười đi', { env, chatId: 'g', userId: 'b', fetchImpl: status(500), canned: 'dòng dự phòng', limit: allow })).toBe('dòng dự phòng');
    const net = jest.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'AbortError' }));
    expect(await aiReply('kể chuyện cười đi', { env, chatId: 'g', userId: 'c', fetchImpl: net, limit: allow })).toBe(CANNED.error);
    const never = ok('x');
    expect(await aiReply('kể chuyện cười đi', { env, fetchImpl: never, limit: async () => ({ allowed: false }) })).toBe(CANNED.busy);
    expect(never).not.toHaveBeenCalled();
  });

  it('limits one person to a handful of AI questions a minute', async () => {
    const fetchMock = ok('ok');
    const results = [];
    for (let i = 0; i < 7; i++) results.push(await aiReply('kể chuyện cười đi', { env, chatId: 'g', userId: 'spam', fetchImpl: fetchMock }));
    expect(results.filter((r) => r === CANNED.busy).length).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('never logs the key and cleans markdown from the answer', async () => {
    const logs = jest.spyOn(console, 'error').mockImplementation(() => {});
    await askGemini({ text: 'hi', fetchImpl: status(400), env });
    expect(JSON.stringify(logs.mock.calls)).not.toContain('SECRET-KEY');
    expect(sanitizeReply('**Xin chào** @everyone\n# Tiêu đề')).toBe('Xin chào everyone\nTiêu đề');
  });
});

describe('time-sensitive questions: search under a daily budget, never a guess', () => {
  const base = { GEMINI_API_KEY: 'SECRET-KEY', GEMINI_SEARCH_ENABLED: 'true', GEMINI_SEARCH_DAILY_LIMIT: '30', GEMINI_SEARCH_MODEL: 'gemini-2.5-flash-lite' };
  const call = (text, over = {}) => aiReply(text, { env: base, chatId: 'g', userId: 'u', limit: allow, ...over });
  const NOW = Date.UTC(2026, 10, 27, 7, 5); // 14:05 on 27/11/2026 in Vietnam
  beforeEach(() => { resetMemoryContext(); resetMemoryRateLimit(); jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => jest.restoreAllMocks());

  it('search off (default): says it cannot verify and never calls Gemini', async () => {
    const fetchMock = ok('Giá vàng là 1 triệu');
    const out = await call('Giá vàng hôm nay?', { env: { ...base, GEMINI_SEARCH_ENABLED: 'false' }, fetchImpl: fetchMock, searchStore: quota.memoryStore() });
    expect(out).toBe(CANNED.liveOff('giá cả'));
    expect(out).not.toMatch(/\d{3}/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('search on: grounded call to the free-tier search model, answer with sources and a timestamp, 1 unit used', async () => {
    const store = quota.memoryStore();
    const fetchMock = ok('Giá vàng SJC đang quanh mức 80 triệu/lượng theo nguồn tin.', grounding(['giá vàng sjc hôm nay'], ['https://example.com/gia', 'http://insecure.example']));
    const out = await call('Giá vàng hôm nay?', { fetchImpl: fetchMock, searchStore: store, now: NOW });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/models/gemini-2.5-flash-lite:generateContent');
    expect(JSON.parse(init.body).tools).toEqual([{ google_search: {} }]);
    expect(out).toContain('80 triệu/lượng');
    expect(out).toContain('🕒 Tra cứu lúc 14:05 27/11/2026 (giờ VN)');
    expect(out).toContain('https://example.com/gia');
    expect(out).not.toContain('insecure');
    expect(await quota.usage({ store, now: NOW })).toBe(1); // per-prompt billing on 2.x
  });

  it('Gemini 3+ bills per query: reserves a conservative 3, settles to the queries the API reports', async () => {
    const store = quota.memoryStore();
    const env = { ...base, GEMINI_SEARCH_MODEL: 'gemini-3.5-flash-lite' };
    const reserveSpy = jest.spyOn(quota, 'reserve');
    await call('Giá vàng hôm nay?', { env, fetchImpl: ok('Giá vàng hôm nay là ...', grounding(['q1', 'q2'])), searchStore: store, now: NOW });
    expect(reserveSpy.mock.calls[0][0].units).toBe(3);
    expect(await quota.usage({ store, now: NOW })).toBe(2);
    expect(billsPerQuery('gemini-3.5-flash-lite')).toBe(true);
    expect(billsPerQuery('gemini-2.5-flash-lite')).toBe(false);
  });

  it('a grounded call that returned no search proof is not passed off as live data', async () => {
    const store = quota.memoryStore();
    const out = await call('Giá vàng hôm nay?', { fetchImpl: ok('Giá vàng khoảng 70 triệu'), searchStore: store, now: NOW });
    expect(out).toBe(CANNED.liveUngrounded('giá cả'));
    expect(out).not.toContain('70 triệu');
    expect(await quota.usage({ store, now: NOW })).toBe(1); // unknown usage stays counted
  });

  it('proof of grounding = at least one search query AND one web source', () => {
    const answer = (meta) => parseResponse({ candidates: [{ content: { parts: [{ text: 'x' }] }, groundingMetadata: meta }] });
    expect(answer({ webSearchQueries: ['q'], groundingChunks: [{ web: { uri: 'https://a.example', title: 't' } }] }).grounded).toBe(true);
    expect(answer({ webSearchQueries: ['q'], groundingChunks: [] }).grounded).toBe(false);
    expect(answer({ groundingChunks: [{ web: { uri: 'https://a.example' } }] }).grounded).toBe(false);
    expect(answer(undefined).grounded).toBe(false);
  });

  it('exhausted cap: says so, naming the topic, and does not call Gemini', async () => {
    const store = quota.memoryStore();
    const env = { ...base, GEMINI_SEARCH_DAILY_LIMIT: '2' };
    const fetchMock = ok('Giá vàng ...', grounding());
    await call('Giá vàng hôm nay?', { env, fetchImpl: fetchMock, searchStore: store, now: NOW });
    await call('Giá xăng hôm nay?', { env, fetchImpl: fetchMock, searchStore: store, now: NOW });
    const out = await call('Giá vàng hôm nay?', { env, fetchImpl: fetchMock, searchStore: store, now: NOW });
    expect(out).toBe(CANNED.liveExhausted('giá cả'));
    expect(out).toContain('Mình hết lượt tra cứu trực tiếp hôm nay rồi');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await quota.usage({ store, now: NOW })).toBe(2); // the refused request gave its unit back
  });

  it('general questions still get an answer when the search budget is gone', async () => {
    const store = quota.memoryStore();
    const env = { ...base, GEMINI_SEARCH_DAILY_LIMIT: '1' };
    await call('Giá vàng hôm nay?', { env, fetchImpl: ok('x', grounding()), searchStore: store, now: NOW });
    const out = await call('Stalin sinh năm nào?', { env, fetchImpl: ok('Stalin sinh năm 1878.'), searchStore: store, now: NOW });
    expect(out).toBe('Stalin sinh năm 1878.');
  });

  it('the cap resets at midnight Vietnam time (not UTC)', async () => {
    const store = quota.memoryStore();
    const before = Date.UTC(2026, 10, 27, 16, 59); // 23:59 on 27/11 in Vietnam
    const after = Date.UTC(2026, 10, 27, 17, 1); // 00:01 on 28/11 in Vietnam
    expect((await quota.reserve({ limit: 1, units: 1, store, now: before })).ok).toBe(true);
    expect((await quota.reserve({ limit: 1, units: 1, store, now: before + 1000 })).reason).toBe('exhausted');
    expect((await quota.reserve({ limit: 1, units: 1, store, now: after })).ok).toBe(true);
    expect(quota.vnDate(before)).toBe('2026-11-27');
    expect(quota.vnDate(after)).toBe('2026-11-28');
  });

  it('concurrent reservations never exceed the limit', async () => {
    const store = quota.memoryStore();
    const results = await Promise.all(Array.from({ length: 60 }, () => quota.reserve({ limit: 30, units: 1, store, now: NOW })));
    expect(results.filter((r) => r.ok).length).toBe(30);
    expect(await quota.usage({ store, now: NOW })).toBe(30);
  });

  it('Google answers 429: units go back, search is blocked, later questions skip Gemini', async () => {
    const store = quota.memoryStore();
    const fetchMock = status(429);
    const first = await call('Giá vàng hôm nay?', { fetchImpl: fetchMock, searchStore: store, now: NOW });
    expect(first).toBe(CANNED.liveBlocked('giá cả'));
    expect(await quota.usage({ store, now: NOW })).toBe(0);
    expect(await store.get(quota.BLOCK_KEY)).toBe('1');
    await call('Giá xăng hôm nay?', { fetchImpl: fetchMock, searchStore: store, now: NOW });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    store.data.delete(quota.BLOCK_KEY); // the block expired: searching resumes by itself
    const ok2 = ok('Giá ...', grounding());
    expect(await call('Giá vàng hôm nay?', { fetchImpl: ok2, searchStore: store, now: NOW })).toContain('🕒 Tra cứu lúc');
  });

  it('search refused for this key or model (403): blocks, refunds, and never answers from memory', async () => {
    const store = quota.memoryStore();
    const out = await call('Thời tiết hôm nay thế nào', { fetchImpl: status(403), searchStore: store, now: NOW });
    expect(out).toBe(CANNED.liveBlocked('thời tiết'));
    expect(await quota.usage({ store, now: NOW })).toBe(0);
  });

  it('a timeout may already have been billed, so the reservation stays; a 5xx refunds it', async () => {
    const store = quota.memoryStore();
    const net = jest.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'AbortError' }));
    expect(await call('Giá vàng hôm nay?', { fetchImpl: net, searchStore: store, now: NOW })).toBe(CANNED.liveFailed('giá cả'));
    expect(await quota.usage({ store, now: NOW })).toBe(1);
    await call('Giá vàng hôm nay?', { fetchImpl: status(500), searchStore: store, now: NOW });
    expect(await quota.usage({ store, now: NOW })).toBe(1);
  });

  it('no persistent store (no Redis): the bot cannot count, so it does not search', async () => {
    const fetchMock = ok('x', grounding());
    const out = await call('Giá vàng hôm nay?', { fetchImpl: fetchMock, now: NOW });
    expect(out).toBe(CANNED.liveBlocked('giá cả'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('works against Upstash Redis with INCRBY (atomic) and gives units back on overflow', async () => {
    const data = new Map();
    const sent = [];
    const upstash = jest.fn(async (url, init) => {
      const commands = JSON.parse(init.body);
      sent.push(...commands);
      const results = commands.map(([cmd, key, arg]) => {
        if (cmd === 'INCRBY') { data.set(key, (Number(data.get(key)) || 0) + Number(arg)); return { result: data.get(key) }; }
        if (cmd === 'GET') return { result: data.has(key) ? String(data.get(key)) : null };
        return { result: 1 };
      });
      return { ok: true, json: async () => results };
    });
    const realFetch = global.fetch;
    global.fetch = upstash;
    try {
      const store = quota.redisStore({ url: 'https://redis.example', token: 'T' });
      expect((await quota.reserve({ limit: 1, units: 1, store, now: NOW })).ok).toBe(true);
      expect((await quota.reserve({ limit: 1, units: 1, store, now: NOW })).reason).toBe('exhausted');
      const increments = sent.filter(([cmd]) => cmd === 'INCRBY').map(([, , n]) => n);
      expect(increments).toEqual(['1', '1', '-1']);
      expect([...data.keys()][0]).toBe(`zalo:search:used:${quota.vnDate(NOW)}`);
    } finally {
      global.fetch = realFetch;
    }
  });
});

describe('wider search: people and events', () => {
  const { classify } = require('../../api/_lib/zaloAi');
  it('drama and "who is" questions are searched', () => {
    ['drama nhân vật Sơn Tùng', 'Messi là ai', 'thông tin về Quang Linh Vlogs', 'phốt mới của ca sĩ A', 'tiểu sử Ronaldo']
      .forEach((q) => expect(classify(q)).toBe('AI_WITH_SEARCH'));
  });
  it('plain knowledge and questions about the bot are not', () => {
    ['bạn là ai', 'thủ đô của Pháp là gì', 'giải thích đệ quy'].forEach((q) => expect(classify(q)).toBe('AI_ONLY'));
  });
});

describe('free search: news headlines + a plain Gemini summary', () => {
  const { aiReply } = require('../../api/_lib/zaloAi');
  const { searchQuery, parseFeed } = require('../../api/_lib/zaloNews');
  const rss = '<rss><channel><item><title>Vụ kiện của A tại Mỹ - Báo X</title><link>https://news.google.com/rss/articles/abc</link><pubDate>Tue, 07 Jul 2026 07:00:00 GMT</pubDate><source url="https://x.vn">Báo X</source></item></channel></rss>';
  const env = { GEMINI_API_KEY: 'SECRET-KEY', GEMINI_SEARCH_ENABLED: 'true' }; // no GEMINI_SEARCH_MODEL -> the free route
  const gemini = (text) => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) });

  it('builds the search words and reads the feed', () => {
    expect(searchQuery('Drama gần nhất của Đàm Vĩnh Hưng?')).toBe('Drama của Đàm Vĩnh Hưng');
    expect(parseFeed(rss)).toEqual([{ title: 'Vụ kiện của A tại Mỹ', source: 'Báo X', link: 'https://news.google.com/rss/articles/abc', date: 'Tue, 07 Jul 2026 07:00:00 GMT' }]);
  });

  it('answers from the headlines, with a timestamp and links; Google Search is not used', async () => {
    const calls = [];
    const fetchImpl = jest.fn(async (url, init) => {
      calls.push(String(url));
      if (String(url).includes('news.google.com')) return { ok: true, text: async () => rss };
      expect(JSON.parse(init.body).tools).toBeUndefined();
      return gemini('Gần nhất là vụ kiện tại Mỹ (7/2026).');
    });
    const out = await aiReply('Drama gần nhất của A?', { env, fetchImpl, now: 1e12, limit: async () => ({ allowed: true }) });
    expect(out).toContain('vụ kiện tại Mỹ');
    expect(out).toContain('🕒 Tra cứu lúc');
    expect(out).toContain('🔗 Báo X: https://news.google.com/rss/articles/abc');
    expect(calls.some((u) => u.includes('news.google.com'))).toBe(true);
  });

  it('no headlines: says so instead of guessing, and does not call Gemini', async () => {
    const fetchImpl = jest.fn(async () => ({ ok: true, text: async () => '<rss><channel></channel></rss>' }));
    const out = await aiReply('Drama gần nhất của A?', { env, fetchImpl, now: 1e12, limit: async () => ({ allowed: true }) });
    expect(out).toContain('không dám trả lời');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
