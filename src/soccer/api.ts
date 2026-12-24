import { HighlightSheet, Me, Member, SoccerState } from './types';

const ENDPOINT = '/api/soccer';

// Server error codes shown in Vietnamese (the API itself answers in English).
const MESSAGES: Record<string, string> = {
  wrong_pin: 'Sai mã PIN.',
  not_found: 'Không tìm thấy mục này (có thể đã bị xóa).',
  zalo_not_configured: 'Chưa cấu hình Zalo trên máy chủ.',
  zalo_failed: 'Không gửi được tin Zalo. Thử lại sau.',
  remind_cooldown: 'Vừa nhắc rồi. Đợi ít phút nữa nhé.',
  all_paid: 'Tháng này cả nhóm đã đóng đủ quỹ rồi.',
  pin_locked: 'Nhập sai PIN quá nhiều lần. Thử lại sau 15 phút.',
  read_only: 'Trang này chưa bật chức năng chỉnh sửa.',
  fund_locked: 'Cần mở khóa quỹ bằng mã PIN để sửa phần quỹ.',
  rate_limited: 'Bạn thao tác quá nhanh. Đợi một chút rồi thử lại.',
  conflict: 'Có người vừa lưu trước bạn. Đã tải dữ liệu mới nhất, hãy thao tác lại.',
  invalid_request: 'Dữ liệu không hợp lệ.',
  payload_too_large: 'Dữ liệu quá lớn.',
  storage_error: 'Không kết nối được cơ sở dữ liệu. Thử lại sau.',
  login_required: 'Đăng nhập để bầu nhé.',
  login_expired: 'Mã đăng nhập đã hết hạn. Lấy mã mới nhé.',
  login_pending: 'Bot chưa nhận mã. Nhắn mã vào nhóm Zalo trước nhé.',
  login_denied: 'Lần đăng nhập này không còn hợp lệ (đã đăng xuất hoặc liên kết Zalo đã đổi). Lấy mã mới nhé.',
  not_linked: 'Thành viên này chưa liên kết Zalo với bot.',
};

export class SoccerApiError extends Error {
  code: string;
  status: number;
  /** Latest server state, sent with 409 conflicts. */
  state?: SoccerState;

  constructor(status: number, code: string, message: string, state?: SoccerState) {
    super(message);
    this.status = status;
    this.code = code;
    this.state = state;
  }
}

async function request<T>(method: string, body?: unknown, pin?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(ENDPOINT, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(pin ? { 'X-Admin-Pin': pin } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new SoccerApiError(0, 'network', 'Không kết nối được máy chủ. Kiểm tra mạng và thử lại.');
  }
  let data: any = null;
  try {
    data = await response.json();
  } catch {
    // non-JSON (platform error page)
  }
  if (!response.ok) {
    const err = data && data.error;
    const code = err?.code || 'unavailable';
    throw new SoccerApiError(response.status, code, MESSAGES[code] || 'Máy chủ đang gặp lỗi. Thử lại sau.', err?.state);
  }
  return data as T;
}

/** writable: anyone can edit members/teams/schedule. fundPin: fund edits are possible with the PIN.
 *  highlights: goals published by goal-tracker, by video entry id. */
export const fetchState = () => request<{ state: SoccerState; writable: boolean; fundPin: boolean; highlights?: Record<string, HighlightSheet>; login?: boolean; me?: Me | null }>('GET');

/* ---------- logging in with a code confirmed by the Zalo bot (cookies are httpOnly, set by the server) ---------- */

export const startLogin = () => request<{ code: string; expiresAt: number; expiresIn: number }>('POST', { action: 'login_start' });
export const loginStatus = () => request<{ status: 'pending' | 'confirmed' | 'expired'; code?: string; expiresAt?: number; expiresIn?: number; member?: Me }>('POST', { action: 'login_status' });
/** accept=false: "not me", the code is thrown away. */
export const finishLogin = (accept: boolean) => request<{ me: Me | null }>('POST', { action: 'login_finish', accept });
export const logout = () => request<{ ok: true }>('POST', { action: 'logout' });
/** Admin (PIN): approve a member's Zalo link so they can log in, or remove the link (also logs them out). */
export const setZaloLink = (memberId: string, op: 'approve' | 'unlink', pin: string) =>
  request<{ member: Member; version: number }>('POST', { action: 'zalo_link', memberId, op }, pin);
/** Admin (PIN): log a member out on every device. */
export const logoutMember = (memberId: string, pin: string) => request<{ ok: true }>('POST', { action: 'member_logout', memberId }, pin);

export const verifyPin = (pin: string) => request<{ ok: true }>('POST', { action: 'verify' }, pin);

/** Uploads a resized photo; returns the URL to store in member.avatar. */
export async function uploadAvatar(memberId: string, photo: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch('/api/soccer-avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ id: memberId, photo }),
    });
  } catch {
    throw new SoccerApiError(0, 'network', 'Không kết nối được máy chủ. Kiểm tra mạng và thử lại.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.avatar) {
    const code = data?.error?.code || 'unavailable';
    throw new SoccerApiError(response.status, code, MESSAGES[code] || 'Không tải ảnh lên được. Thử lại sau.');
  }
  return data.avatar as string;
}

/** The PIN is only checked by the server when the fund changed. */
export async function saveState(state: SoccerState, version: number, pin: string): Promise<SoccerState> {
  const { members, deposits, pending, expenses, fundFee, matches, venues, videos, poster } = state;
  const data = await request<{ state: SoccerState }>('PUT', { version, state: { members, deposits, pending, expenses, fundFee, matches, venues, videos, poster } }, pin);
  return data.state;
}

/** Updates only ONE member (the changed fields; the PIN is needed only for a tier change): nothing else in the saved data is touched. Returns the saved member and the new data version. */
export async function saveMember(id: string, patch: Partial<Member>, pin = ''): Promise<{ member: Member; version: number }> {
  let response: Response;
  try {
    response = await fetch('/api/soccer-member', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(pin ? { 'X-Admin-Pin': pin } : {}) },
      body: JSON.stringify({ id, patch }),
    });
  } catch {
    throw new SoccerApiError(0, 'network', 'Không kết nối được máy chủ. Kiểm tra mạng và thử lại.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.member) {
    const code = data?.error?.code || 'unavailable';
    throw new SoccerApiError(response.status, code, MESSAGES[code] || 'Không lưu được thành viên. Thử lại sau.');
  }
  return data as { member: Member; version: number };
}

/** A vote as the logged-in member (the server reads the session cookie). */
async function postVote(body: object): Promise<{ member: Member; version: number }> {
  let response: Response;
  try {
    response = await fetch('/api/soccer-member', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new SoccerApiError(0, 'network', 'Không kết nối được máy chủ. Kiểm tra mạng và thử lại.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.member) {
    const code = data?.error?.code || 'unavailable';
    throw new SoccerApiError(response.status, code, data?.error?.detail || MESSAGES[code] || 'Không bầu được. Thử lại sau.');
  }
  return data as { member: Member; version: number };
}

/** Votes (on) or un-votes a fun title of one member. */
export const voteTitle = (id: string, title: string, on: boolean) => postVote({ id, vote: { title, on } });

/** My D..S score (1..5) for one member on one criterion; 0 takes it back. */
export const voteRank = (id: string, key: string, tier: number) => postVote({ id, rankVote: tier, key });

/** Asks the server to post a reminder for this match to the Zalo group. */
export const sendReminder = (matchId: string) => request<{ ok: true }>('POST', { action: 'remind', matchId });

/** Asks the server to post a "pay your fund" reminder (with the unpaid members) to the Zalo group. Needs the PIN. */
export const sendFundReminder = (pin: string) => request<{ ok: true }>('POST', { action: 'remind_fund' }, pin);
