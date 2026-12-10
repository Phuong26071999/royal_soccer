import { Member, SoccerState } from './types';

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

/** writable: anyone can edit members/teams/schedule. fundPin: fund edits are possible with the PIN. */
export const fetchState = () => request<{ state: SoccerState; writable: boolean; fundPin: boolean }>('GET');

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
  const { members, funds, matches, venues, videos, poster } = state;
  const data = await request<{ state: SoccerState }>('PUT', { version, state: { members, funds, matches, venues, videos, poster } }, pin);
  return data.state;
}

/** Updates only ONE member (the changed fields): nothing else in the saved data is touched. Returns the saved member and the new data version. */
export async function saveMember(id: string, patch: Partial<Member>): Promise<{ member: Member; version: number }> {
  let response: Response;
  try {
    response = await fetch('/api/soccer-member', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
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

/** Pick who this browser is: the voter id becomes the member id, so we can list who has not voted. */
export function setVoterId(memberId: string) {
  try { localStorage.setItem('sc-voter', memberId); } catch { /* not remembered */ }
}

/** Id of this browser's voter (a member id once picked, else anonymous): one vote per person per member. */
export function voterId(): string {
  try {
    let id = localStorage.getItem('sc-voter') || '';
    if (!/^[a-z0-9-]{8,40}$/.test(id)) { id = crypto.randomUUID(); localStorage.setItem('sc-voter', id); }
    return id;
  } catch { return 'anon-' + Math.random().toString(36).slice(2, 12); }
}

/** Votes (on) or un-votes a fun title of one member. */
export async function voteTitle(id: string, title: string, on: boolean): Promise<{ member: Member; version: number }> {
  let response: Response;
  try {
    response = await fetch('/api/soccer-member', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ id, vote: { title, voter: voterId(), on } }),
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

/** Asks the server to post a reminder for this match to the Zalo group. */
export const sendReminder = (matchId: string) => request<{ ok: true }>('POST', { action: 'remind', matchId });

/** Asks the server to post a "pay your fund" reminder (with the unpaid members) to the Zalo group. Needs the PIN. */
export const sendFundReminder = (fundId: string, pin: string) => request<{ ok: true }>('POST', { action: 'remind_fund', fundId }, pin);
