const { memoryKv } = require('../../api/_lib/kv');
const auth = require('../../api/_lib/auth');
const { keepServerFields, validateState } = require('../../api/_lib/soccerStore');
const { linkMember } = require('../../api/_lib/zaloLink');
const webhook = require('../../api/zalo-webhook');
const { resetMemoryRateLimit } = require('../../api/_lib/rateLimit');

const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const state = () => ({
  version: 3,
  members: [
    { id: 'kane', name: 'Kane', number: 9, tier: 4, goals: 0, avatar: '', zaloName: 'Kane Z', zaloId: 'zk', zaloVerified: true, titles: [] },
    { id: 'hung', name: 'Hùng', number: 7, tier: 3, goals: 0, avatar: '', zaloName: 'Hùng', zaloId: 'zh', titles: [] },
    { id: 'nam', name: 'Nam', number: 3, tier: 3, goals: 0, avatar: '', titles: [] },
  ],
});

/** A browser: keeps the cookies the server sets for /api, like a real one. */
function browser(ua = UA) {
  const jar = {};
  return {
    req: () => ({ headers: { 'user-agent': ua, host: 'site.test', 'x-forwarded-proto': 'https', cookie: Object.entries(jar).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ') } }),
    take(cookies) {
      for (const c of cookies || []) {
        const [pair, ...attrs] = c.split('; ');
        const i = pair.indexOf('=');
        const name = pair.slice(0, i);
        if (attrs.includes('Max-Age=0')) delete jar[name]; else jar[name] = decodeURIComponent(pair.slice(i + 1));
      }
    },
    jar,
  };
}

async function start(kv, b, now = NOW) {
  const out = await auth.startLogin({ kv, req: b.req(), now });
  b.take(out.cookies);
  return out.code;
}

async function login(kv, b, st, zaloId, now = NOW) {
  const code = await start(kv, b, now);
  await auth.confirmCode({ kv, state: st, code, from: { id: zaloId }, now: now + 1000 });
  const out = await auth.finishLogin({ kv, req: b.req(), state: st, accept: true, now: now + 2000 });
  b.take(out.cookies);
  return out;
}

describe('login code', () => {
  it('reads the code from what people type', () => {
    expect(auth.loginCodeIn('đn 482913')).toBe('482913');
    expect(auth.loginCodeIn('Đăng nhập 482 913')).toBe('482913');
    expect(auth.loginCodeIn('login 000123')).toBe('000123');
    expect(auth.loginCodeIn('đn 48291')).toBe(null);
    expect(auth.loginCodeIn('hôm nay đn 482913 nha')).toBe(null);
    expect(auth.logoutIntent('đăng xuất')).toBe(true);
    expect(auth.logoutIntent('Đăng xuất hết')).toBe(true);
    expect(auth.logoutIntent('đăng xuất là gì')).toBe(false);
  });

  it('describes the device', () => {
    expect(auth.deviceOf(UA)).toBe('iPhone · Safari');
    expect(auth.deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36')).toBe('macOS · Chrome');
    expect(auth.deviceOf('')).toBe('thiết bị lạ');
  });

  it('gives a 6-digit code and an httpOnly cookie for this browser only', async () => {
    const kv = memoryKv(() => NOW);
    const b = browser();
    const out = await auth.startLogin({ kv, req: b.req(), now: NOW });
    expect(out.code).toMatch(/^\d{6}$/);
    expect(out.expiresIn).toBe(120);
    expect(out.cookies[0]).toMatch(/^sc_login=\d{6}\.[\w-]+; Path=\/api; Max-Age=120; HttpOnly; SameSite=Lax; Secure$/);
    b.take(out.cookies);
    expect(await auth.loginStatus({ kv, req: b.req(), state: state(), now: NOW + 30000 })).toMatchObject({ status: 'pending', code: out.code, expiresIn: 90 });
  });

  it('leaves out Secure only on plain-http localhost', async () => {
    const kv = memoryKv(() => NOW);
    const out = await auth.startLogin({ kv, req: { headers: { host: 'localhost:3000' } }, now: NOW });
    expect(out.cookies[0]).not.toMatch(/Secure/);
  });

  it('logs in the member whose approved Zalo account sent the code', async () => {
    const kv = memoryKv(() => NOW);
    const st = state();
    const b = browser();
    const code = await start(kv, b);
    const reply = await auth.confirmCode({ kv, state: st, code, from: { id: 'zk' }, now: NOW + 1000 });
    expect(reply).toMatch(/Kane: đã nhận mã \d{6} cho máy iPhone · Safari/);
    expect(reply).toMatch(/đăng xuất/);
    expect(await auth.loginStatus({ kv, req: b.req(), state: st })).toMatchObject({ status: 'confirmed', member: { id: 'kane', name: 'Kane' } });
    const out = await auth.finishLogin({ kv, req: b.req(), state: st, accept: true, now: NOW + 2000 });
    expect(out.me).toMatchObject({ id: 'kane' });
    b.take(out.cookies);
    expect(b.jar.sc_login).toBeUndefined();
    expect((await auth.currentMember({ kv, req: b.req(), state: st })).id).toBe('kane');
  });

  it('a code is used once', async () => {
    const kv = memoryKv(() => NOW);
    const st = state();
    const code = await start(kv, browser());
    await auth.confirmCode({ kv, state: st, code, from: { id: 'zk' }, now: NOW });
    expect(await auth.confirmCode({ kv, state: st, code, from: { id: 'zk' }, now: NOW })).toMatch(/đã được xác nhận rồi/);
  });

  it('another browser that only knows the code gets nothing', async () => {
    const kv = memoryKv(() => NOW);
    const st = state();
    const owner = browser();
    const code = await start(kv, owner);
    const thief = browser();
    thief.jar.sc_login = `${code}.${'x'.repeat(43)}`;
    await auth.confirmCode({ kv, state: st, code, from: { id: 'zk' }, now: NOW });
    expect(await auth.loginStatus({ kv, req: thief.req(), state: st })).toEqual({ status: 'expired' });
    await expect(auth.finishLogin({ kv, req: thief.req(), state: st, accept: true, now: NOW })).rejects.toMatchObject({ code: 'login_expired' });
    expect(await auth.currentMember({ kv, req: thief.req(), state: st })).toBe(null);
  });

  it('refuses unknown, unlinked and not yet approved accounts', async () => {
    const kv = memoryKv(() => NOW);
    const st = state();
    expect(await auth.confirmCode({ kv, state: st, code: '999999', from: { id: 'zk' }, now: NOW })).toMatch(/không đúng hoặc đã hết hạn/);
    const code = await start(kv, browser());
    expect(await auth.confirmCode({ kv, state: st, code, from: { id: 'stranger' }, now: NOW })).toMatch(/chưa liên kết/);
    expect(await auth.confirmCode({ kv, state: st, code, from: { id: 'zh' }, now: NOW })).toMatch(/chưa được admin duyệt/);
    expect(await auth.loginStatus({ kv, req: browser().req(), state: st })).toEqual({ status: 'expired' });
  });

  it('codes expire after 2 minutes', async () => {
    let now = NOW;
    const kv = memoryKv(() => now);
    const b = browser();
    const code = await start(kv, b);
    now = NOW + 2 * 60 * 1000 + 1;
    expect(await auth.confirmCode({ kv, state: state(), code, from: { id: 'zk' }, now })).toMatch(/hết hạn/);
    expect(await auth.loginStatus({ kv, req: b.req(), state: state() })).toEqual({ status: 'expired' });
  });

  it('"not me" throws the code away', async () => {
    const kv = memoryKv(() => NOW);
    const st = state();
    const b = browser();
    const code = await start(kv, b);
    await auth.confirmCode({ kv, state: st, code, from: { id: 'zk' }, now: NOW });
    const out = await auth.finishLogin({ kv, req: b.req(), state: st, accept: false, now: NOW });
    expect(out.me).toBe(null);
    b.take(out.cookies);
    expect(await auth.loginStatus({ kv, req: b.req(), state: st })).toEqual({ status: 'expired' });
  });

  it('cannot finish before the bot confirmed', async () => {
    const kv = memoryKv(() => NOW);
    const b = browser();
    await start(kv, b);
    await expect(auth.finishLogin({ kv, req: b.req(), state: state(), accept: true, now: NOW })).rejects.toMatchObject({ code: 'login_pending' });
  });

  it('AUTH_ALLOWLIST limits who may log in while testing', async () => {
    const kv = memoryKv(() => NOW);
    const code = await start(kv, browser());
    expect(await auth.confirmCode({ kv, state: state(), code, from: { id: 'zk' }, now: NOW, env: { AUTH_ALLOWLIST: 'nam,hung' } })).toMatch(/chạy thử/);
    expect(await auth.confirmCode({ kv, state: state(), code, from: { id: 'zk' }, now: NOW, env: { AUTH_ALLOWLIST: 'nam, kane' } })).toMatch(/đã nhận mã/);
  });

  it('logout ends only this browser', async () => {
    const kv = memoryKv(() => NOW);
    const st = state();
    const phone = browser();
    const laptop = browser('Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36');
    await login(kv, phone, st, 'zk');
    await login(kv, laptop, st, 'zk');
    phone.take((await auth.logout({ kv, req: phone.req() })).cookies);
    expect(await auth.currentMember({ kv, req: phone.req(), state: st })).toBe(null);
    expect((await auth.currentMember({ kv, req: laptop.req(), state: st })).id).toBe('kane');
  });

  it('a session stops counting when the Zalo link changes or is no longer approved', async () => {
    const kv = memoryKv(() => NOW);
    const st = state();
    const b = browser();
    await login(kv, b, st, 'zk');
    const relinked = { ...st, members: st.members.map((m) => (m.id === 'kane' ? { ...m, zaloId: 'other', zaloVerified: true } : m)) };
    expect(await auth.currentMember({ kv, req: b.req(), state: relinked })).toBe(null);
    const unapproved = { ...st, members: st.members.map((m) => (m.id === 'kane' ? { ...m, zaloVerified: false } : m)) };
    expect(await auth.currentMember({ kv, req: b.req(), state: unapproved })).toBe(null);
  });
});

describe('"@Bot đăng xuất"', () => {
  it('ends every session, cancels confirmed codes and takes back the votes', async () => {
    const kv = memoryKv(() => NOW);
    const st = state();
    st.members[1].titles = [{ text: 'vua tốc độ', votes: ['kane', 'nam'] }];
    st.members[2].titles = [{ text: 'cá nhân', votes: ['kane'] }];
    const mine = browser();
    await login(kv, mine, st, 'zk');
    // someone else's browser got a code confirmed by Kane (forwarded code), not finished yet
    const other = browser();
    const code = await start(kv, other, NOW + 3000);
    await auth.confirmCode({ kv, state: st, code, from: { id: 'zk' }, now: NOW + 4000 });

    const out = await auth.logoutByBot({ kv, state: st, from: { id: 'zk' }, now: NOW + 5000 });
    expect(out.reply).toMatch(/Đã đăng xuất Kane khỏi web trên mọi máy và gỡ 2 phiếu/);
    expect(out.state.members[1].titles).toEqual([{ text: 'vua tốc độ', votes: ['nam'] }]);
    expect(out.state.members[2].titles).toEqual([]);
    expect(await auth.currentMember({ kv, req: mine.req(), state: st })).toBe(null);
    await expect(auth.finishLogin({ kv, req: other.req(), state: st, accept: true, now: NOW + 6000 })).rejects.toMatchObject({ code: 'login_denied' });

    // logging in again afterwards works
    await login(kv, mine, st, 'zk', NOW + 7000);
    expect((await auth.currentMember({ kv, req: mine.req(), state: st })).id).toBe('kane');
  });

  it('says so when the sender is not linked', async () => {
    const out = await auth.logoutByBot({ kv: memoryKv(), state: state(), from: { id: 'nobody' } });
    expect(out.reply).toMatch(/chưa liên kết/);
    expect(out.state).toBe(null);
  });
});

describe('webhook login commands', () => {
  const env = process.env;
  beforeEach(() => { resetMemoryRateLimit(); process.env = { ...env, ZALO_GROUP_CHAT_ID: 'g1', ZALO_BOT_NAME: 'Bot David Truong' }; });
  afterEach(() => { process.env = env; });
  const event = (text, chat = 'g1', id = 'zk') => ({ event_name: 'message.text.received', message: { message_id: 'm' + Math.random(), from: { id, display_name: 'Kane Z', is_bot: false }, chat: { id: chat, chat_type: 'GROUP' }, text } });
  const deps = (kv, st, saved = []) => ({ kv, dedupe: async () => ({ allowed: true }), loginLimit: async () => ({ allowed: true }), loadState: async () => st, saveState: async (x) => { saved.push(x); }, now: NOW });

  it('confirms a code sent in the group', async () => {
    const kv = memoryKv(() => NOW);
    const st = state();
    const b = browser();
    const code = await start(kv, b);
    const out = await webhook.handleEvent(event(`@Bot David Truong đn ${code}`), deps(kv, st));
    expect(out.text).toMatch(/Kane: đã nhận mã/);
    expect(await auth.loginStatus({ kv, req: b.req(), state: st })).toMatchObject({ status: 'confirmed' });
  });

  it('only in the main group', async () => {
    const kv = memoryKv(() => NOW);
    const code = await start(kv, browser());
    const out = await webhook.handleEvent(event(`@Bot David Truong đn ${code}`, 'private'), deps(kv, state()));
    expect(out.text).toMatch(/nhóm chính/);
  });

  it('limits how many codes one person may send', async () => {
    const kv = memoryKv(() => NOW);
    const out = await webhook.handleEvent(event('@Bot David Truong đn 123456'), { ...deps(kv, state()), loginLimit: async () => ({ allowed: false }) });
    expect(out.text).toMatch(/nhiều quá/);
  });

  it('"đăng xuất" saves the data without the votes', async () => {
    const kv = memoryKv(() => NOW);
    const st = state();
    st.members[1].titles = [{ text: 'vua tốc độ', votes: ['kane'] }];
    const saved = [];
    const out = await webhook.handleEvent(event('@Bot David Truong đăng xuất'), deps(kv, st, saved));
    expect(out.text).toMatch(/Đã đăng xuất Kane/);
    expect(saved[0].members[1].titles).toEqual([]);
    expect(saved[0].version).toBe(4);
  });
});

describe('server-only member fields', () => {
  it('a full save cannot forge a Zalo link, an approval or votes', () => {
    const current = validateState({ ...state(), deposits: [], pending: [], expenses: [], fundFee: 0, matches: [] });
    current.members[1].titles = [{ text: 'vua tốc độ', votes: ['kane'] }];
    const sent = JSON.parse(JSON.stringify(current));
    sent.members[2] = { ...sent.members[2], zaloId: 'attacker', zaloVerified: true };
    sent.members[1] = { ...sent.members[1], zaloVerified: true, titles: [{ text: 'chân gỗ', votes: ['a', 'b', 'c'] }] };
    sent.members.push({ id: 'new', name: 'Mới', number: null, tier: 3, goals: 0, avatar: '', zaloId: 'x', zaloVerified: true, titles: [{ text: 'x y', votes: ['kane'] }] });
    const out = keepServerFields(validateState(sent), current);
    expect(out.members[2]).toMatchObject({ zaloId: '' });
    expect(out.members[2].zaloVerified).toBeUndefined();
    expect(out.members[1].zaloVerified).toBeUndefined();
    expect(out.members[1].titles).toEqual([{ text: 'vua tốc độ', votes: ['kane'] }]);
    expect(out.members[0]).toMatchObject({ zaloId: 'zk', zaloVerified: true });
    expect(out.members[3]).toMatchObject({ zaloId: '', titles: [] });
  });
});

describe('lk zalo and the approval', () => {
  it('a new Zalo account needs the approval again; the same one keeps it', () => {
    const st = state();
    const same = linkMember(st, 'lk zalo Kane', { senderName: 'Kane Mới', senderId: 'zk' });
    expect(same.state.members[0]).toMatchObject({ zaloId: 'zk', zaloVerified: true });
    const admin = linkMember(st, 'lk zalo Kane', { senderName: 'Admin', senderId: 'za', admin: true });
    expect(admin.state.members[0].zaloId).toBe('za');
    expect(admin.state.members[0].zaloVerified).toBeUndefined();
    const fresh = linkMember(st, 'lk zalo Nam', { senderName: 'Nam Z', senderId: 'zn' });
    expect(fresh.reply).toMatch(/admin duyệt/);
    expect(fresh.state.members[2].zaloVerified).toBeUndefined();
  });

  it('copying a linked member\'s Zalo name does not take the member over', () => {
    const out = linkMember(state(), 'lk zalo Kane', { senderName: 'Kane Z', senderId: 'impostor' });
    expect(out.state).toBe(null);
  });
});
