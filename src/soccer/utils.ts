import { Deposit, Match, Member, SoccerState, VideoItem } from './types';

export const TIERS: Record<number, { label: string; name: string }> = {
  5: { label: 'S', name: 'Xuất sắc' },
  4: { label: 'A', name: 'Khá' },
  3: { label: 'B', name: 'Trung bình' },
  2: { label: 'C', name: 'Đang lên' },
  1: { label: 'D', name: 'Mới chơi' },
};

/** Add-on criteria for the rank vote, beside the overall rank. A new one also goes into RANK_KEYS (api/_lib/soccerStore.js). */
export const RANK_CRITERIA = [['stamina', 'Thể lực', 'Thể lực'], ['iq', 'Tư duy', 'Tư duy'], ['shoot', 'Sút', 'Sút'], ['pass', 'Chuyền', 'Chuyền'], ['defend', 'Phòng thủ', 'Thủ'], ['build', 'Tổ chức lối chơi', 'Tổ chức'], ['skill', 'Skill', 'Skill'], ['gk', 'Khả năng GK', 'GK']] as const; // key, name, short name on the member list
/** The criteria of the overall rank: GK is voted only to place and balance the keepers in a team split. */
export const FIELD_CRITERIA = RANK_CRITERIA.filter(([key]) => key !== 'gk');

const AVATAR_COLORS = ['#0ef', '#ffc533', '#ff6b6b', '#2ed3a0', '#4aa8ff', '#ff8a3d', '#ff7eb6', '#b6e93b'];

export function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : [words[0]];
  return letters.map((w) => w.charAt(0)).join('').toUpperCase();
}

export function avatarColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export const formatMoney = (vnd: number) => `${vnd.toLocaleString('vi-VN')} đ`;

/** "YYYY-MM" for a date (local time). */
export function monthKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(key: string): string {
  const [y, m] = key.split('-');
  return `Tháng ${Number(m)}/${y}`;
}

export function formatMatchDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const day = d.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  return `${time}, ${day}`;
}

export function slugify(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30);
  return base || 'member';
}

export function uniqueId(base: string, taken: Set<string>): string {
  let candidate = base.slice(0, 36);
  for (let i = 2; taken.has(candidate); i++) candidate = `${base.slice(0, 33)}-${i}`;
  return candidate;
}

export const randomId = () => Math.random().toString(36).slice(2, 10);

export const teamPower = (team: Member[]) => team.reduce((sum, m) => sum + m.tier, 0);

/**
 * Crops an image file to a centred square and shrinks it to a small JPEG
 * data URL, so profile photos stay a few KB no matter what the phone shoots.
 */
const MAX_GIF_BYTES = 400 * 1024;

export function resizePhoto(file: File, size = 256, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Hãy chọn một file ảnh.'));
      return;
    }
    // A canvas would flatten the animation, so GIFs go up untouched (the avatar is cropped square by CSS).
    if (file.type === 'image/gif') {
      if (file.size > MAX_GIF_BYTES) {
        reject(new Error(`GIF quá nặng (${Math.round(file.size / 1024)} KB). Chọn GIF dưới ${MAX_GIF_BYTES / 1024} KB.`));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Không đọc được file GIF này.'));
      reader.readAsDataURL(file);
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error('Trình duyệt không xử lý được ảnh này.'));
        return;
      }
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Không đọc được ảnh này. Thử ảnh JPG hoặc PNG khác.'));
    };
    img.src = url;
  });
}

/**
 * Turns a Giphy page/embed link into the direct GIF file (media.giphy.com/media/<id>/giphy.gif).
 * Other URLs, including direct Giphy media links, come back unchanged; returns null for a short gph.is link,
 * which cannot be resolved in the browser.
 */
export function normalizeGiphyUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return input;
  }
  const host = url.hostname.toLowerCase();
  if (host === 'gph.is') return null;
  if (host !== 'giphy.com' && host !== 'www.giphy.com') return input;
  const parts = url.pathname.split('/').filter(Boolean);
  if (!['gifs', 'stickers', 'embed', 'clips'].includes(parts[0]) || !parts[1]) return input;
  const last = parts[parts.length - 1];
  const id = (last.match(/-([A-Za-z0-9]+)$/) || [null, last])[1];
  return id && /^[A-Za-z0-9]+$/.test(id) ? `https://media.giphy.com/media/${id}/giphy.gif` : input;
}

/** Fits a club logo into a 192px transparent PNG (no crop, keeps transparency); GIFs go up untouched like profile GIFs. */
export function resizeLogo(file: File, size = 192): Promise<string> {
  if (file.type === 'image/gif') return resizePhoto(file);
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Hãy chọn một file ảnh.'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
      const w = img.naturalWidth * scale;
      const h = img.naturalHeight * scale;
      URL.revokeObjectURL(url);
      if (!ctx) { reject(new Error('Trình duyệt không xử lý được ảnh này.')); return; }
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Không đọc được ảnh này. Thử ảnh PNG hoặc JPG khác.'));
    };
    img.src = url;
  });
}

/**
 * FIFA-style overall rating 50-99: tier sets the base (D 50, C 60, B 70, A 80, S 90),
 * every 2 goals add 1 point, capped at +9.
 */
export const ratingOf = (m: { tier: number; goals: number }): number =>
  Math.min(99, 50 + (m.tier - 1) * 10 + Math.min(9, Math.floor(m.goals / 2)));

/** Short display name for tight spots: "Phí Võ Quang Vinh" -> "Vinh Phí" (given name first); names up to 12 characters stay as written. */
export function shortName(name: string): string {
  const full = name.trim();
  if (full.length <= 12) return full;   // fits as written: "Anh Bảy Chọ" must not turn into "Chọ Anh"
  const parts = full.split(/\s+/);
  return parts.length > 2 ? `${parts[parts.length - 1]} ${parts[0]}` : name.trim();
}

/** Ids of everyone who played a match: the explicit attendee list, else everyone placed in a team. */
/**
 * Clip entries of a match: those linked to it, plus older entries without a link that were saved for the same day
 * (so they show up on the schedule too).
 */
export function videosOfMatch(videos: VideoItem[], match: Match): VideoItem[] {
  const day = match.date.slice(0, 10);
  return videos.filter((v) => (v.matchId ? v.matchId === match.id : v.date === day));
}

export function participantsOf(match: Match): string[] {
  if (match.attendees) return match.attendees;
  return Array.from(new Set(match.teams.flat()));
}

/** Goals and assists a member scored in one match. */
export const matchStatOf = (match: Match, memberId: string) => (match.stats && match.stats[memberId]) || { g: 0, a: 0 };

/** What the matches add up to for one member. */
export function matchTotals(matches: Match[], memberId: string) {
  let goals = 0;
  let assists = 0;
  for (const m of matches) {
    const s = matchStatOf(m, memberId);
    goals += s.g;
    assists += s.a;
  }
  return { goals, assists };
}

/** Career total shown everywhere: the member's base (older, hand-entered) plus every match. */
export function totalsOf(state: { matches: Match[] }, member: Member) {
  const t = matchTotals(state.matches, member.id);
  return { goals: member.goals + t.goals, assists: (member.assists || 0) + t.assists };
}

export const matchCostTotal = (match: Match) => (match.costs || []).reduce((sum, c) => sum + c.amount, 0);

/** What each attendee pays for a match: total cost split evenly (rounded to the nearest đồng). */
export function matchShare(match: Match): number {
  const n = participantsOf(match).length;
  return n ? Math.round(matchCostTotal(match) / n) : 0;
}

export interface LedgerEntry { match: Match; share: number }

/** "YYYY-MM" (Vietnam time) of an ISO time. */
export const vnMonthOf = (iso: string): string => new Date(Date.parse(iso) + 7 * 3600 * 1000).toISOString().slice(0, 7);

/** When a payment was made: date and time in Vietnam time; legacy payments only know their month. */
export function depositWhen(d: Deposit): { date: string; time: string; sort: string } {
  if (!d.at) return { date: monthLabel(d.month), time: '', sort: `${d.month}-00` };
  const shifted = new Date(Date.parse(d.at) + 7 * 3600 * 1000).toISOString();
  const [y, m, day] = shifted.slice(0, 10).split('-');
  return { date: `${day}/${m}/${y}`, time: shifted.slice(11, 16), sort: shifted };
}

/** Totals of the shared fund: collected, spent (group expenses) and what is left. */
export function fundSummary(state: SoccerState) {
  const totalIn = state.deposits.reduce((sum, d) => sum + d.amount, 0);
  const totalOut = state.expenses.reduce((sum, e) => sum + e.amount, 0);
  return { count: state.deposits.length, totalIn, totalOut, balance: totalIn - totalOut };
}

/** A personal balance under this is shown red: time to pay into the fund (the Zalo bot reminds the same people). */
export const LOW_BALANCE = 50000;

/** Has the member paid in this month ("YYYY-MM", default: this month)? */
export const paidInMonth = (state: SoccerState, memberId: string, month = monthKey()): boolean =>
  state.deposits.some((d) => d.memberId === memberId && d.month === month);

/** A member's fund account: every payment they made (newest first), the split cost of the matches they played, and what is left. */
export function memberLedger(state: SoccerState, memberId: string) {
  const deposits: Deposit[] = state.deposits
    .filter((d) => d.memberId === memberId)
    .sort((a, b) => depositWhen(b).sort.localeCompare(depositWhen(a).sort));
  const contributed = deposits.reduce((sum, d) => sum + d.amount, 0);
  const history: LedgerEntry[] = state.matches
    .filter((m) => participantsOf(m).includes(memberId))
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((match) => ({ match, share: matchShare(match) }));
  const spent = history.reduce((sum, e) => sum + e.share, 0);
  return { deposits, contributed, history, spent, balance: contributed - spent };
}

/** Shrinks a photo to fit within maxSide px (keeps the aspect ratio, no crop) and returns a JPEG data URL. */
export function resizeImage(file: File, maxSide = 720, quality = 0.8): Promise<string> {
  if (file.type === 'image/gif') return resizePhoto(file);
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Hãy chọn một file ảnh.'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      URL.revokeObjectURL(url);
      if (!ctx) { reject(new Error('Trình duyệt không xử lý được ảnh này.')); return; }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Không đọc được ảnh này. Thử ảnh JPG hoặc PNG khác.'));
    };
    img.src = url;
  });
}

export const MAX_MONEY = 1000000000;

/**
 * Next amount (VND) of a money field after the user edited its text.
 * Typing appends a digit in thousands (100 -> 100.000), backspace drops the last typed digit,
 * and a pasted/replaced full amount (4+ digits, e.g. 250000) is kept as it is.
 */
export function nextMoney(prev: number, text: string): number {
  const digits = text.replace(/\D/g, '');
  const before = prev ? String(prev) : '';
  if (!digits) return 0;
  let next: number;
  if (digits.length === before.length + 1 && digits.startsWith(before)) {
    // one digit typed at the end: it goes on the thousands
    next = (prev / 1000 * 10 + Number(digits[digits.length - 1])) * 1000;
    if (!Number.isInteger(prev / 1000)) next = Number(digits);
  } else if (prev && digits.length === before.length - 1 && before.startsWith(digits)) {
    // backspace: drop the last typed digit of the thousands
    next = Math.floor(prev / 10000) * 1000;
  } else {
    // select-all + typing a short number means thousands; a longer one is the exact amount
    next = digits.length <= 3 ? Number(digits) * 1000 : Number(digits);
  }
  return next > MAX_MONEY ? prev : next;
}

/** The 11-character video id of a YouTube link (watch, youtu.be, shorts, embed, live), or '' when it is not one. */
export function youtubeId(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return '';
  }
  if (url.protocol !== 'https:') return '';
  const host = url.hostname.replace(/^www\.|^m\./, '');
  let id = '';
  if (host === 'youtu.be') id = url.pathname.split('/')[1] || '';
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v') || '';
    else {
      const m = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/);
      id = m ? m[1] : '';
    }
  }
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
}

/** "xe tank cướp dò" -> "Xe Tank Cướp Dò" */
export const titleCase = (text: string) => text.replace(/(^|\s)\S/g, (c) => c.toUpperCase()).replace(/\bGprs\b/g, 'GPRS');

/** A member gets a fun title only once this many different people have voted for them (one vote each). */
export const TITLE_MIN_VOTES = 10;

type Titles = { titles?: { text: string; votes: string[] }[] };
/** How many people have voted for this member so far. */
export const votersOf = (member: Titles) => (member.titles || []).reduce((n, t) => n + t.votes.length, 0);

/** The member's current fun title: the one with the most votes (first listed wins a tie), once TITLE_MIN_VOTES people voted; else ''. */
export function topTitle(member: Titles): string {
  const best = votersOf(member) < TITLE_MIN_VOTES ? null : (member.titles || []).reduce<{ text: string; votes: string[] } | null>((a, t) => (t.votes.length > (a ? a.votes.length : 0) ? t : a), null);
  return best ? titleCase(best.text) : '';
}
