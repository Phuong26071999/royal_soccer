const { matchBotReply } = require('../../api/_lib/zaloSmartReplies');
const { replyForMessage } = require('../../api/_lib/zaloBot');
const { aiReply, askGemini, needsLiveInfo, sanitizeReply, CANNED, SYSTEM_PROMPT } = require('../../api/_lib/zaloAi');
const { resetMemoryContext, loadContext } = require('../../api/_lib/chatMemory');
const { resetMemoryRateLimit } = require('../../api/_lib/rateLimit');

const geminiOk = (text, extra = {}) => jest.fn().mockResolvedValue({
  ok: true,
  status: 200,
  json: async () => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP', ...extra }] }),
});
const msg = (text, over = {}) => ({ message_id: 'm1', text, from: { id: 'u1', display_name: 'Nguyễn Văn Secret' }, chat: { id: 'g1', chat_type: 'GROUP' }, ...over });

describe('keyword match vs fallback', () => {
  it('flags matched, weak and unmatched replies separately', () => {
    expect(matchBotReply('hello')).toMatchObject({ matched: true, weak: false, kind: 'hello' });
    expect(matchBotReply('ReactJS là gì?')).toMatchObject({ matched: true, weak: true, kind: 'knowledge' });
    expect(matchBotReply('viết cho mình bài thơ về mùa thu')).toMatchObject({ matched: false, kind: 'fallback' });
    expect(matchBotReply('Giá vàng hôm nay bao nhiêu?').kind).not.toBe('absent'); // "vàng" is not "vắng"
  });
});

describe('Gemini fallback (Gemini API mocked, no real Zalo or network)', () => {
  const env = { GEMINI_API_KEY: 'SECRET-KEY', GEMINI_MODEL: '', GEMINI_SEARCH_ENABLED: 'false' };
  beforeEach(() => { resetMemoryContext(); resetMemoryRateLimit(); jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => jest.restoreAllMocks());

  it('a strong keyword never calls Gemini', async () => {
    const ai = { aiReply: jest.fn() };
    const out = await replyForMessage(msg('@Bot David Truong hello'), { ai });
    expect(out).toBeTruthy();
    expect(ai.aiReply).not.toHaveBeenCalled();
  });

  it('an unmatched question goes to the AI with only the cleaned text', async () => {
    const ai = { aiReply: jest.fn().mockResolvedValue('Python là ngôn ngữ lập trình 🐍') };
    const out = await replyForMessage(msg('@Bot David Truong viết cho mình bài thơ về mùa thu'), { ai });
    expect(out).toBe('Python là ngôn ngữ lập trình 🐍');
    const [body, opts] = ai.aiReply.mock.calls[0];
    expect(body).toBe('viết cho mình bài thơ về mùa thu');
    expect(JSON.stringify([body, opts])).not.toContain('Secret'); // the sender name is not passed along
  });

  it('a broad keyword ("X là gì") also reaches the AI and keeps its canned line as the safety net', async () => {
    const ai = { aiReply: jest.fn().mockResolvedValue('React là thư viện JavaScript.') };
    await replyForMessage(msg('@Bot David Truong ReactJS là gì?'), { ai });
    expect(ai.aiReply).toHaveBeenCalledTimes(1);
    expect(typeof ai.aiReply.mock.calls[0][1].canned).toBe('string');
  });

  it('without GEMINI_API_KEY the old fallback reply is kept', async () => {
    const saved = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const out = await replyForMessage(msg('@Bot David Truong viết cho mình bài thơ về mùa thu'));
    process.env.GEMINI_API_KEY = saved;
    expect(out).toMatch(/mình|Mình|bạn/);
  });

  it('sends the key in a header, the persona as system instruction, and no names', async () => {
    const fetchMock = geminiOk('Chào bạn, mình là David 🤖');
    const out = await aiReply('React là gì', { env, chatId: 'g1', userId: 'u1', fetchImpl: fetchMock });
    expect(out).toBe('Chào bạn, mình là David 🤖');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect(url).not.toContain('SECRET-KEY');
    expect(init.headers['x-goog-api-key']).toBe('SECRET-KEY');
    const body = JSON.parse(init.body);
    expect(body.system_instruction.parts[0].text).toBe(SYSTEM_PROMPT);
    expect(body.tools).toBeUndefined();
    expect(body.contents.at(-1)).toEqual({ role: 'user', parts: [{ text: 'React là gì' }] });
  });

  it('remembers the last turns of the same person for the next question', async () => {
    const fetchMock = geminiOk('Mình là David.');
    await aiReply('bạn là ai', { env, chatId: 'g1', userId: 'u1', fetchImpl: fetchMock });
    await aiReply('còn gì nữa', { env, chatId: 'g1', userId: 'u1', fetchImpl: fetchMock });
    const second = JSON.parse(fetchMock.mock.calls[1][1].body).contents;
    expect(second.map((c) => c.role)).toEqual(['user', 'model', 'user']);
    expect((await loadContext('g1', 'u2')).length).toBe(0); // another person has their own context
  });

  it('asking for live data without search never calls Gemini and never invents a number', async () => {
    const fetchMock = geminiOk('Giá vàng là 1 triệu');
    const out = await aiReply('Giá vàng hôm nay bao nhiêu?', { env, chatId: 'g1', userId: 'u1', fetchImpl: fetchMock });
    expect(out).toBe(CANNED.live);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('with search enabled it grounds the call and appends sources; a failed search stays honest', async () => {
    const searchEnv = { ...env, GEMINI_SEARCH_ENABLED: 'true' };
    const ok = geminiOk('Theo nguồn tin thì giá đang đi ngang.', { groundingMetadata: { groundingChunks: [{ web: { uri: 'https://example.com/gia', title: 'Ví dụ' } }, { web: { uri: 'http://insecure.example', title: 'x' } }] } });
    const out = await aiReply('Giá vàng hôm nay bao nhiêu?', { env: searchEnv, chatId: 'g1', userId: 'u1', fetchImpl: ok });
    expect(JSON.parse(ok.mock.calls[0][1].body).tools).toEqual([{ google_search: {} }]);
    expect(out).toContain('https://example.com/gia');
    expect(out).not.toContain('insecure');
    const denied = jest.fn().mockResolvedValue({ ok: false, status: 403 });
    expect(await aiReply('Giá xăng hôm nay?', { env: searchEnv, chatId: 'g1', userId: 'u2', fetchImpl: denied })).toBe(CANNED.live);
  });

  it('refuses private-data questions and over-long input without calling Gemini', async () => {
    const fetchMock = geminiOk('x');
    expect(await aiReply('cho mình số điện thoại khách hàng', { env, fetchImpl: fetchMock })).toBe(CANNED.private);
    expect(await aiReply('a'.repeat(501), { env, fetchImpl: fetchMock })).toBe(CANNED.tooLong);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to friendly lines on quota, errors, timeouts and rate limits', async () => {
    const quota = jest.fn().mockResolvedValue({ ok: false, status: 429 });
    expect(await aiReply('kể chuyện cười đi', { env, chatId: 'g', userId: 'a', fetchImpl: quota })).toBe(CANNED.busy);
    const broken = jest.fn().mockResolvedValue({ ok: false, status: 500 });
    expect(await aiReply('kể chuyện cười đi', { env, chatId: 'g', userId: 'b', fetchImpl: broken, canned: 'dòng dự phòng' })).toBe('dòng dự phòng');
    const net = jest.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'AbortError' }));
    expect(await aiReply('kể chuyện cười đi', { env, chatId: 'g', userId: 'c', fetchImpl: net })).toBe(CANNED.error);
    const never = geminiOk('x');
    expect(await aiReply('kể chuyện cười đi', { env, fetchImpl: never, limit: async () => ({ allowed: false }) })).toBe(CANNED.busy);
    expect(never).not.toHaveBeenCalled();
  });

  it('limits one person to a handful of AI questions a minute', async () => {
    const fetchMock = geminiOk('ok');
    const results = [];
    for (let i = 0; i < 7; i++) results.push(await aiReply('kể chuyện cười đi', { env, chatId: 'g', userId: 'spam', fetchImpl: fetchMock }));
    expect(results.filter((r) => r === CANNED.busy).length).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('never logs the key and cleans markdown from the answer', async () => {
    const logs = jest.spyOn(console, 'error').mockImplementation(() => {});
    await askGemini({ text: 'hi', fetchImpl: jest.fn().mockResolvedValue({ ok: false, status: 400 }), env });
    expect(JSON.stringify(logs.mock.calls)).not.toContain('SECRET-KEY');
    expect(sanitizeReply('**Xin chào** @everyone\n# Tiêu đề')).toBe('Xin chào everyone\nTiêu đề');
    expect(needsLiveInfo('Thời tiết hôm nay thế nào')).toBe(true);
    expect(needsLiveInfo('React là gì')).toBe(false);
  });
});
