'use strict';

/**
 * Logging in to the website with a code confirmed by the Zalo bot in the group.
 *
 *  1. The page asks for a code (startLogin): 6 digits, valid 2 minutes, tied to THIS browser by an httpOnly cookie
 *     (sc_login = "<code>.<secret>"; only a hash of the secret is stored). Someone who only sees the code cannot use it.
 *  2. The member sends "@Bot login 123456" in the group (confirmCode): the bot finds the member by the sender's Zalo id
 *     (lk zalo + approved by the admin on the website) and writes it on the code. The reply is public in the group.
 *  3. The page sees the code confirmed (loginStatus), shows "Bạn là X?", and on yes (finishLogin) gets a session
 *     cookie (sc_session, 90 days; only its hash is stored).
 *
 * "@Bot đăng xuất" (logoutByBot) ends every session of the sender, cancels codes confirmed before it, and takes back
 * the title votes the member cast (a session someone else got by a forwarded code may have voted for them).
 *
 * Storage: kv.js (Redis or a local file). Keys: soccer:login:<code>, soccer:session:<sha256>, soccer:revoked:<memberId>.
 */

const crypto = require('crypto');
const { RequestError } = require('./http');
const { removeVotesBy } = require('./soccerStore');

const CODE_TTL = 2 * 60;
const SESSION_TTL = 90 * 24 * 60 * 60;
const LOGIN_COOKIE = 'sc_login';
const SESSION_COOKIE = 'sc_session';

const hash = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const randomToken = () => crypto.randomBytes(32).toString('base64url');
const randomCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');
const loginKey = (code) => `soccer:login:${code}`;
const sessionKey = (token) => `soccer:session:${hash(token)}`;
const revokedKey = (memberId) => `soccer:revoked:${memberId}`;

function cookiesOf(req) {
  const out = {};
  String((req && req.headers && req.headers.cookie) || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

/** Secure everywhere except plain-http localhost (local dev). */
function isLocalHttp(req) {
  const proto = String((req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim();
  if (proto === 'https') return false;
  const host = String((req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '').split(',')[0].trim();
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
}

function cookie(req, name, value, maxAge) {
  return [`${name}=${encodeURIComponent(value)}`, 'Path=/api', `Max-Age=${maxAge}`, 'HttpOnly', 'SameSite=Lax', ...(isLocalHttp(req) ? [] : ['Secure'])].join('; ');
}

/** "iPhone · Safari", "macOS · Chrome": shown in the bot's message so the owner can spot a device that is not theirs. */
function deviceOf(userAgent) {
  const ua = String(userAgent || '');
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  const browser = /Zalo/i.test(ua) ? 'Zalo' : /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /CriOS|Chrome\//.test(ua) ? 'Chrome'
    : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return [os, browser].filter(Boolean).join(' · ') || 'thiết bị lạ';
}

/** AUTH_ALLOWLIST (comma-separated member ids): while testing, only these members may log in. Empty = everyone. */
function allowed(memberId, env = process.env) {
  const list = String(env.AUTH_ALLOWLIST || '').split(',').map((s) => s.trim()).filter(Boolean);
  return !list.length || list.includes(memberId);
}

/** The member a Zalo account may log in as: linked by its id and approved by the admin. */
const loginMemberOf = (state, zaloId) => (zaloId ? (state.members || []).find((m) => m.zaloId === zaloId) : undefined);

const publicMember = (m) => ({ id: m.id, name: m.name, number: m.number ?? null, avatar: m.avatar || '' });

function requireKv(kv) {
  if (!kv) throw new RequestError(403, 'read_only');
  return kv;
}

/* ---------- website side ---------- */

async function startLogin({ kv, req, now = Date.now() }) {
  requireKv(kv);
  const token = randomToken();
  const record = { th: hash(token), device: deviceOf(req.headers && req.headers['user-agent']), at: now };
  for (let i = 0; i < 8; i += 1) {
    const code = randomCode();
    if (await kv.set(loginKey(code), record, CODE_TTL, { nx: true })) {
      return { code, expiresAt: now + CODE_TTL * 1000, expiresIn: CODE_TTL, cookies: [cookie(req, LOGIN_COOKIE, `${code}.${token}`, CODE_TTL)] };
    }
  }
  throw new RequestError(503, 'storage_error');
}

/** The login started by THIS browser (its cookie), or null. */
async function readLogin(kv, req) {
  const m = /^(\d{6})\.([A-Za-z0-9_-]{20,100})$/.exec(cookiesOf(req)[LOGIN_COOKIE] || '');
  if (!m || !kv) return null;
  const record = await kv.get(loginKey(m[1]));
  if (!record || record.th !== hash(m[2])) return null;
  return { code: m[1], record };
}

/** expiresIn: seconds left (the page counts down from it, so a wrong clock on the phone does not matter). */
async function loginStatus({ kv, req, state, now = Date.now() }) {
  const login = await readLogin(kv, req);
  if (!login) return { status: 'expired' };
  const { code, record } = login;
  if (!record.memberId) return { status: 'pending', code, expiresAt: record.at + CODE_TTL * 1000, expiresIn: Math.max(0, Math.ceil((record.at + CODE_TTL * 1000 - now) / 1000)) };
  const member = (state.members || []).find((m) => m.id === record.memberId);
  if (!member) return { status: 'expired' };
  return { status: 'confirmed', code, member: publicMember(member) };
}

/** accept=false: "not me", the code is thrown away. accept=true: the confirmed member gets a session. */
async function finishLogin({ kv, req, state, accept, now = Date.now(), env = process.env }) {
  requireKv(kv);
  const clear = cookie(req, LOGIN_COOKIE, '', 0);
  const login = await readLogin(kv, req);
  if (!login) throw Object.assign(new RequestError(410, 'login_expired'), { cookies: [clear] });
  if (!accept) {
    await kv.del(loginKey(login.code));
    return { me: null, cookies: [clear] };
  }
  const { record } = login;
  if (!record.memberId) throw new RequestError(409, 'login_pending');
  const member = loginMemberOf(state, record.zaloId);
  const revokedAt = await kv.get(revokedKey(record.memberId));
  // still linked to the same Zalo account and approved, not logged out by the bot since the code was confirmed
  if (!member || member.id !== record.memberId || !member.zaloVerified || !allowed(member.id, env) || (revokedAt && revokedAt >= record.confirmedAt)) {
    await kv.del(loginKey(login.code));
    throw Object.assign(new RequestError(403, 'login_denied'), { cookies: [clear] });
  }
  await kv.del(loginKey(login.code));
  const token = randomToken();
  await kv.set(sessionKey(token), { memberId: member.id, zaloId: member.zaloId, device: record.device, at: now }, SESSION_TTL);
  return { me: publicMember(member), cookies: [clear, cookie(req, SESSION_COOKIE, token, SESSION_TTL)] };
}

/** The logged-in member of this request, or null. */
async function currentMember({ kv, req, state }) {
  const token = cookiesOf(req)[SESSION_COOKIE];
  if (!kv || !token || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const session = await kv.get(sessionKey(token));
  if (!session) return null;
  const revokedAt = await kv.get(revokedKey(session.memberId));
  if (revokedAt && revokedAt >= session.at) return null;
  const member = (state.members || []).find((m) => m.id === session.memberId);
  // unlinked, relinked to another Zalo account or approval taken back: the session no longer counts
  if (!member || !member.zaloVerified || member.zaloId !== session.zaloId) return null;
  return member;
}

async function logout({ kv, req }) {
  const token = cookiesOf(req)[SESSION_COOKIE];
  if (kv && token && /^[A-Za-z0-9_-]{20,100}$/.test(token)) await kv.del(sessionKey(token));
  return { cookies: [cookie(req, SESSION_COOKIE, '', 0)] };
}

/** Ends every session of the member (and codes confirmed before now). */
async function revokeMember(kv, memberId, now = Date.now()) {
  await requireKv(kv).set(revokedKey(memberId), now, SESSION_TTL);
}

/* ---------- bot side ---------- */

const plain = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** "login 123456" (also "đn 123456", "đăng nhập 123 456") -> "123456"; anything else -> null. */
function loginCodeIn(body) {
  const m = /^(dn|dang nhap|login|ma dang nhap)\s*(\d{3})\s?(\d{3})$/.exec(plain(body));
  return m ? m[2] + m[3] : null;
}

/** "đăng xuất", "đăng xuất web", "logout" */
const logoutIntent = (body) => /^(dang xuat|logout)( web)?( het| tat ca| moi thiet bi| moi may)?$/.test(plain(body));

const NOT_LINKED = 'Tài khoản Zalo của bạn chưa liên kết thành viên nào. Gõ “@Bot lk zalo <tên hoặc số áo>” rồi nhờ admin duyệt trên web nha.';

async function confirmCode({ kv, state, code, from, now = Date.now(), env = process.env }) {
  if (!kv) return 'Trang web chưa bật lưu dữ liệu nên chưa đăng nhập được.';
  const record = await kv.get(loginKey(code));
  if (!record) return `Mã ${code} không đúng hoặc đã hết hạn. Bấm “Đăng nhập” trên web để lấy mã mới nha.`;
  if (record.memberId) return `Mã ${code} đã được xác nhận rồi. Mỗi mã chỉ dùng một lần.`;
  const zaloId = String((from && from.id) || '');
  const member = loginMemberOf(state, zaloId);
  if (!member) return NOT_LINKED;
  if (!member.zaloVerified) return `Liên kết Zalo của ${member.name} chưa được admin duyệt nên chưa đăng nhập web được. Nhờ admin vào chi tiết thành viên bấm “Duyệt liên kết” nha.`;
  if (!allowed(member.id, env)) return 'Đăng nhập web đang chạy thử, hiện chỉ mở cho vài người thôi nha.';
  const left = Math.ceil((record.at + CODE_TTL * 1000 - now) / 1000);
  if (left <= 0) return `Mã ${code} đã hết hạn. Bấm “Đăng nhập” trên web để lấy mã mới nha.`;
  await kv.set(loginKey(code), { ...record, memberId: member.id, zaloId, confirmedAt: now }, left);
  return `🔐 ${member.name}: đã nhận mã ${code} cho máy ${record.device}.
Quay lại web bấm “Đúng, là tôi” để vào.
⚠️ Nếu mã này không hiện trên máy của bạn (ai đó nhờ bạn nhắn hộ), nhắn “@Bot đăng xuất” ngay.`;
}

/** "@Bot đăng xuất": ends the sender's sessions and takes back their title votes. Returns { reply, state } (state to save, or null). */
async function logoutByBot({ kv, state, from, now = Date.now() }) {
  if (!kv) return { reply: 'Trang web chưa bật lưu dữ liệu.', state: null };
  const member = loginMemberOf(state, String((from && from.id) || ''));
  if (!member) return { reply: NOT_LINKED, state: null };
  await revokeMember(kv, member.id, now);
  const out = removeVotesBy(state, member.id);
  const votes = out.removed ? ` và gỡ ${out.removed} phiếu danh hiệu bạn đã bầu (đăng nhập lại rồi bầu lại nha)` : '';
  return { reply: `🔒 Đã đăng xuất ${member.name} khỏi web trên mọi máy${votes}.`, state: out.removed ? out.state : null };
}

module.exports = {
  CODE_TTL, SESSION_TTL, deviceOf, cookiesOf, allowed, publicMember,
  startLogin, loginStatus, finishLogin, currentMember, logout, revokeMember,
  loginCodeIn, logoutIntent, confirmCode, logoutByBot,
};
