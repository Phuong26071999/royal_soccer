import { CharacterLook } from './types';

export const SKIN_TONES = ['#ffdbb4', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#5c3a1e'];
export const HAIR_COLORS = ['#141414', '#4a3022', '#8b5a2b', '#c9a227', '#e8d08a', '#b5451b', '#8f8f94', '#2b6cff'];
export const HAIR_STYLES = ['Ngắn', 'Cua', 'Vuốt', 'Xoăn', 'Dài', 'Mohican', 'Afro', 'Trọc', 'Búi', 'Đuôi ngựa', 'Mái bằng', 'Undercut', 'Dựng gai', 'Hói trán'];
export const EYE_COLORS = ['#5a3416', '#2b1a10', '#2f7fd1', '#3a8f5c', '#7a8794', '#b4781f', '#111111'];
export const GLASSES = ['Không', 'Tròn', 'Chữ nhật', 'Kính râm'];
export const FACES = ['Cười', 'Nghiêm', 'Toe toét', 'Tự tin', 'Ngạc nhiên', 'Ria', 'Nhếch mép', 'Buồn', 'Nháy mắt', 'Râu quai nón', 'Ngượng', 'Cau có'];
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
  };
}

/** The saved look (older saves lack eye colour and glasses), or the automatic one. */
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
