import { CharacterLook } from './types';

export const SKIN_TONES = ['#ffdbb4', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#5c3a1e'];
/** Hair palette. The first entries keep their old order (the default look picks from them). */
export const HAIR_PALETTE: Array<{ color: string; name: string }> = [
  { color: '#141414', name: 'Đen tự nhiên' }, { color: '#4a3022', name: 'Nâu đậm' }, { color: '#8b5a2b', name: 'Nâu hạt dẻ' }, { color: '#c9a227', name: 'Vàng tự nhiên' },
  { color: '#e8d08a', name: 'Vàng champagne' }, { color: '#b5451b', name: 'Đồng' }, { color: '#8f8f94', name: 'Bạc' }, { color: '#2b6cff', name: 'Xanh dương' },
  { color: '#0d1424', name: 'Đen xanh' }, { color: '#2e1b12', name: 'Nâu chocolate' }, { color: '#b9824a', name: 'Caramel' }, { color: '#f3ecd2', name: 'Bạch kim' },
  { color: '#f4f4f2', name: 'Trắng' }, { color: '#8a3ffc', name: 'Tím' }, { color: '#ff5fa2', name: 'Hồng' }, { color: '#22c55e', name: 'Xanh lá' },
];
export const HAIR_COLORS = HAIR_PALETTE.map((p) => p.color);

export type HairCat = 'all' | 'legend' | 'short' | 'medium' | 'long' | 'slick' | 'curly' | 'fade' | 'mohawk' | 'bun' | 'locks' | 'special' | 'bald';
export const HAIR_CATS: Array<{ id: HairCat; label: string }> = [
  { id: 'all', label: 'Tất cả' }, { id: 'legend', label: 'Cầu thủ nổi tiếng' }, { id: 'short', label: 'Tóc ngắn' }, { id: 'medium', label: 'Trung bình' }, { id: 'long', label: 'Dài' },
  { id: 'slick', label: 'Vuốt' }, { id: 'curly', label: 'Xoăn' }, { id: 'fade', label: 'Fade & Undercut' }, { id: 'mohawk', label: 'Mohican' }, { id: 'bun', label: 'Búi & đuôi ngựa' },
  { id: 'locks', label: 'Dreadlocks & tết' }, { id: 'special', label: 'Đặc biệt' }, { id: 'bald', label: 'Hói & trọc' },
];
/** Every hairstyle. Ids 0-16 are the original styles (kept); 17+ are footballer-inspired. */
export interface HairDef { id: number; name: string; cats: HairCat[]; player?: string }
export const HAIR_CATALOG: HairDef[] = [
  { id: 0, name: 'Ngắn', cats: ['short'] }, { id: 1, name: 'Cua', cats: ['short', 'fade'] }, { id: 2, name: 'Vuốt', cats: ['slick'] }, { id: 3, name: 'Xoăn', cats: ['curly'] },
  { id: 4, name: 'Dài', cats: ['long'] }, { id: 5, name: 'Mohican', cats: ['mohawk'] }, { id: 6, name: 'Afro', cats: ['curly'] }, { id: 7, name: 'Trọc', cats: ['bald'] },
  { id: 8, name: 'Búi', cats: ['bun'] }, { id: 9, name: 'Đuôi ngựa', cats: ['bun'] }, { id: 10, name: 'Mái bằng', cats: ['short'] }, { id: 11, name: 'Undercut', cats: ['fade', 'slick'] },
  { id: 12, name: 'Dựng gai', cats: ['short', 'special'] }, { id: 13, name: 'Hói trán', cats: ['bald'] }, { id: 14, name: 'Rẽ ngôi', cats: ['medium', 'slick'] }, { id: 15, name: 'Chải ngược', cats: ['slick'] },
  { id: 16, name: 'Rối', cats: ['medium', 'special'] },
  { id: 17, name: 'Spiky Classic', cats: ['legend', 'fade', 'short'], player: 'Cristiano Ronaldo' }, { id: 18, name: 'Side Part Undercut', cats: ['legend', 'fade', 'slick'], player: 'Cristiano Ronaldo' },
  { id: 19, name: 'Slick Back', cats: ['legend', 'slick'], player: 'Cristiano Ronaldo' }, { id: 20, name: 'Textured Crop', cats: ['legend', 'short'], player: 'Lionel Messi' },
  { id: 21, name: 'Side Swept', cats: ['legend', 'medium'], player: 'Lionel Messi' }, { id: 22, name: 'Classic Mohawk', cats: ['legend', 'mohawk'], player: 'Neymar' },
  { id: 23, name: 'Curly Fade', cats: ['legend', 'curly', 'fade'], player: 'Neymar' }, { id: 24, name: 'Long Slick Back', cats: ['legend', 'long', 'slick'], player: 'Erling Haaland' },
  { id: 25, name: 'Ponytail', cats: ['legend', 'bun'], player: 'Erling Haaland' }, { id: 26, name: 'Man Bun', cats: ['legend', 'bun'], player: 'Erling Haaland' },
  { id: 27, name: 'Pompadour', cats: ['legend', 'slick', 'fade'], player: 'David Beckham' }, { id: 28, name: 'Classic Side Part', cats: ['legend', 'medium', 'slick'], player: 'David Beckham' },
  { id: 29, name: 'Buzz Cut Fade', cats: ['legend', 'fade', 'short'], player: 'Kylian Mbappé' }, { id: 30, name: 'Curly Afro', cats: ['legend', 'curly'], player: 'Mohamed Salah' },
  { id: 31, name: 'Side Part', cats: ['legend', 'medium'], player: 'Son Heung-min' }, { id: 32, name: 'Short Spiky', cats: ['legend', 'short'], player: 'Kevin De Bruyne' },
  { id: 33, name: 'Medium Wavy', cats: ['legend', 'medium'], player: 'Luka Modrić' }, { id: 34, name: 'Wavy Headband', cats: ['legend', 'long', 'special'], player: 'Antoine Griezmann' },
  { id: 35, name: 'Curly Ponytail', cats: ['legend', 'curly', 'bun', 'special'], player: 'Ronaldinho' }, { id: 36, name: 'High Top Fade', cats: ['legend', 'fade', 'special'], player: 'Paul Pogba' },
  { id: 37, name: 'Textured Curl', cats: ['legend', 'curly'], player: 'Jude Bellingham' }, { id: 38, name: 'Crop Fade', cats: ['legend', 'fade', 'short'], player: 'Phil Foden' },
  { id: 39, name: 'Short Dreadlocks', cats: ['legend', 'locks'], player: 'Edgar Davids' }, { id: 40, name: 'Long Dreadlocks', cats: ['legend', 'locks'], player: 'Ruud Gullit' },
  { id: 41, name: 'Tuft 2002', cats: ['legend', 'bald', 'special'], player: 'Ronaldo Nazário' }, { id: 42, name: 'Receding', cats: ['legend', 'bald'], player: 'Zinedine Zidane' },
];
export const HAIR_STYLES = HAIR_CATALOG.map((h) => h.name);
export const EYE_COLORS = ['#5a3416', '#2b1a10', '#2f7fd1', '#3a8f5c', '#7a8794', '#b4781f', '#111111'];
export const GLASSES = ['Không', 'Tròn', 'Chữ nhật', 'Kính râm'];
export const FACES = ['Cười', 'Nghiêm', 'Toe toét', 'Tự tin', 'Ngạc nhiên', 'Ria', 'Nhếch mép', 'Buồn', 'Nháy mắt', 'Râu quai nón', 'Ngượng', 'Cau có', 'Quyết tâm', 'Ăn mừng'];

/** Animations of the 3D player (key = id used by character3d.js). */
export const POSES = [
  { id: 'idle', label: 'Đứng yên', time: 0 },
  { id: 'ready', label: 'Sẵn sàng', time: 0 },
  { id: 'ballControl', label: 'Chân đạp bóng', time: 0 },
  { id: 'hips', label: 'Chống nạnh', time: 0 },
  { id: 'crossed', label: 'Khoanh tay', time: 0 },
  { id: 'run', label: 'Chạy', time: 0.12 },
  { id: 'dribble', label: 'Rê bóng', time: 0.1 },
  { id: 'shoot', label: 'Sút bóng', time: 1.2 },
  { id: 'celebrate', label: 'Ăn mừng', time: 0.35 },
  { id: 'captain', label: 'Đội trưởng', time: 0 },
  { id: 'keeper', label: 'Thủ môn', time: 0.2 },
];
/** Poses used on the podium (not offered in the studio). */
export const PODIUM_POSES = ['idle', 'idle', 'idle'] as const;
export const JERSEY_STYLES = ['Trơn', 'Sọc dọc', 'Sọc ngang', 'Sọc chéo', 'Chuyển màu', 'Họa tiết', 'Nửa áo', 'Cổ điển', 'Hiện đại'];
export const COLLARS = ['Cổ V', 'Cổ tròn', 'Cổ polo'];
export const SLEEVE_TRIMS = ['Không viền', 'Viền tay', 'Viền đôi'];
export const KIT_COLORS = ['#ffffff', '#111111', '#da291c', '#1c3f8f', '#2f7fd1', '#1f7a4a', '#f5c542', '#7a2fd0', '#ff7ab6', '#f08a24'];
export const BOOT_COLORS = ['#16181d', '#f2f2f2', '#da291c', '#2f7fd1', '#f5c542', '#7bd02f', '#f08a24', '#d9b24c'];
export const ARMBANDS = ['Không', 'Vàng', 'Đỏ', 'Xanh'];
export const ARMBAND_COLORS = ['', '#f5c542', '#da291c', '#2f7fd1'];
export const WRIST_COLORS = ['#ffffff', '#111111', '#da291c', '#2f7fd1', '#f5c542'];
export const GLOVES = ['Không', 'Thủ môn', 'Bóng đá'];
export const TATTOOS = ['Không', 'Vòng tay', 'Kín tay', 'Chân', 'Cổ', 'Mặt'];

/** "#a1B2c3" or "a1b2c3" -> "#a1b2c3"; null when it is not a full 6-digit RGB code. */
export const normalizeHex = (v: string): string | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec(v.trim());
  return m ? `#${m[1].toLowerCase()}` : null;
};

/** The look used until someone customises it: derived from the member id so each player differs but stays the same. */
export function defaultLook(id: string): CharacterLook {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return {
    skin: SKIN_TONES[h % 3],
    hair: (h >>> 3) % 7,
    hairColor: HAIR_COLORS[(h >>> 6) % 3],
    face: (h >>> 9) % 4,
    eyeColor: EYE_COLORS[(h >>> 12) % 3],
    glasses: 0,
    tattoo: 0,
    jersey: 8,
    collar: 0,
    sleeve: 1,
    primary: '',
    secondary: '',
    accent: '',
    shorts: '',
    socks: '',
    boots: '',
    armband: 0,
    wristband: '',
    gloves: 0,
  };
}

/** The saved look (older saves lack eye colour and glasses), or the automatic one. */
export const PLATFORMS = ['led', 'grass', 'plain'] as const;
export const ENVS = ['stadium', 'studio', 'pitch', 'night', 'locker', 'none'] as const;
/** The base and background of a player (each member keeps their own). */
export const stageOf = (look: { platform?: string; env?: string; pose?: string }): { platform: (typeof PLATFORMS)[number]; env: (typeof ENVS)[number]; pose: string } => ({
  pose: POSES.some((p) => p.id === look.pose) ? (look.pose as string) : 'ballControl',
  platform: (PLATFORMS as readonly string[]).includes(look.platform || '') ? (look.platform as (typeof PLATFORMS)[number]) : 'led',
  env: (ENVS as readonly string[]).includes(look.env || '') ? (look.env as (typeof ENVS)[number]) : 'stadium',
});

export const lookOf = (m: { id: string; character?: CharacterLook }): CharacterLook => {
  const auto = defaultLook(m.id);
  return m.character ? { ...auto, ...m.character, eyeColor: m.character.eyeColor || EYE_COLORS[0], glasses: m.character.glasses || 0 } : auto;
};

const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));

/** Mixes a #rrggbb colour with black (amount < 0) or white (amount > 0), 0..1. */
export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const target = amount < 0 ? 0 : 255;
  const k = Math.abs(amount);
  const mix = (c: number) => clamp(c + (target - c) * k);
  const r = mix((n >> 16) & 255), g = mix((n >> 8) & 255), b = mix(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}
